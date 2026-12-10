// The main menu (GDD section 4): my worlds, public worlds, join with code,
// create world. Owners, world admins and platform admins reach a world's
// settings, members and invite codes from its row, by role (#46, #185).

import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import type {
  WorldListScope,
  WorldSummary,
} from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import type { LobbyClient } from "../net/lobby";
import { codeText, dateText, presetText, t } from "../i18n/t";
import ConfirmDialog from "./ConfirmDialog";
import CreateWorldDialog from "./CreateWorldDialog";
import InvitesDialog from "./InvitesDialog";
import JoinWithCodeDialog from "./JoinWithCodeDialog";
import MembersDialog from "./MembersDialog";
import WorldSettingsDialog from "./WorldSettingsDialog";
import { type Viewer, type WorldAction, isOwner, worldActions } from "./roles";

export interface MainMenuProps {
  lobby: LobbyClient;
  isPlatformAdmin: boolean;
  canEnter: boolean; // false without WebGPU (#193)
  onEnter: (worldId: string) => void;
  onOpenDisplayName: () => void;
  onOpenSettings: () => void; // the player's settings (Task 7b)
  notice?: AnswerCode | null; // e.g. why the session is back here (#187)
  onDismissNotice?: () => void;
}

type OpenDialog =
  | { kind: "create" }
  | { kind: "join" }
  | { kind: "settings" | "members" | "invites" | "quit"; world: WorldSummary }
  | null;

interface Lists {
  scope: WorldListScope;
  code: AnswerCode;
  worlds: WorldSummary[];
}

export default function MainMenu({
  lobby,
  isPlatformAdmin,
  canEnter,
  onEnter,
  onOpenDisplayName,
  onOpenSettings,
  notice,
  onDismissNotice,
}: MainMenuProps): JSX.Element {
  const [scope, setScope] = useState<WorldListScope>("mine");
  const [reloads, setReloads] = useState(0);
  const [lists, setLists] = useState<Lists | null>(null);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<AnswerCode | null>(null);
  const [menu, setMenu] = useState<{
    anchor: HTMLElement;
    world: WorldSummary;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void lobby.listWorlds(scope).then((answer) => {
      if (active) setLists({ scope, ...answer });
    });
    return () => {
      active = false;
    };
  }, [lobby, scope, reloads]);

  const reload = () => setReloads((count) => count + 1);

  const showMine = (text: string | null) => {
    setDialog(null);
    setMessage(text);
    if (scope === "mine") reload();
    else setScope("mine");
  };

  const run = async (action: Promise<{ code: AnswerCode }>) => {
    const { code } = await action;
    if (code === "ok") {
      setActionError(null);
      reload();
    } else {
      setActionError(code);
    }
  };

  const viewerOf = (world: WorldSummary): Viewer => ({
    role: world.role,
    platformAdmin: isPlatformAdmin,
  });

  const shown = lists?.scope === scope ? lists : null;

  return (
    <Paper
      elevation={4}
      sx={{
        width: "min(880px, 100%)",
        maxHeight: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 1,
          px: 2,
          pt: 1,
        }}
      >
        <Tabs
          value={scope}
          onChange={(_, value: WorldListScope) => setScope(value)}
          sx={{ flexGrow: 1 }}
        >
          <Tab value="mine" label={t("menu.myWorlds")} />
          <Tab value="public" label={t("menu.publicWorlds")} />
        </Tabs>
        <Button onClick={onOpenDisplayName}>{t("menu.displayName")}</Button>
        <Button onClick={onOpenSettings}>{t("menu.userSettings")}</Button>
        <Button variant="outlined" onClick={() => setDialog({ kind: "join" })}>
          {t("menu.joinWithCode")}
        </Button>
        <Button
          variant="contained"
          onClick={() => setDialog({ kind: "create" })}
        >
          {t("menu.createWorld")}
        </Button>
      </Box>

      <Stack spacing={1} sx={{ px: 2, pt: 1 }}>
        {notice && (
          <Alert severity="warning" onClose={onDismissNotice}>
            {codeText(notice)}
          </Alert>
        )}
        {message && (
          <Alert severity="success" onClose={() => setMessage(null)}>
            {message}
          </Alert>
        )}
        {actionError && (
          <Alert severity="error" onClose={() => setActionError(null)}>
            {codeText(actionError)}
          </Alert>
        )}
        {shown && shown.code !== "ok" && (
          <Alert severity="error">{codeText(shown.code)}</Alert>
        )}
      </Stack>

      <Box sx={{ overflowY: "auto", px: 1, pb: 1 }}>
        {!shown && (
          <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
            <CircularProgress aria-label={t("common.loading")} />
          </Box>
        )}
        {shown?.code === "ok" && shown.worlds.length === 0 && (
          <Typography sx={{ p: 2 }} color="text.secondary">
            {scope === "mine"
              ? t("menu.noWorldsMine")
              : t("menu.noWorldsPublic")}
          </Typography>
        )}
        {shown && shown.worlds.length > 0 && (
          <List>
            {shown.worlds.map((world) => (
              <WorldRow
                key={world.worldId}
                world={world}
                viewer={viewerOf(world)}
                canEnter={canEnter}
                onEnter={() => onEnter(world.worldId)}
                onRestore={() => void run(lobby.restoreWorld(world.worldId))}
                onActions={(anchor) => setMenu({ anchor, world })}
              />
            ))}
          </List>
        )}
      </Box>

      <WorldActionsMenu
        menu={menu}
        isPlatformAdmin={isPlatformAdmin}
        onClose={() => setMenu(null)}
        onOpen={(kind, world) => {
          setMenu(null);
          setDialog({ kind, world });
        }}
      />

      <CreateWorldDialog
        open={dialog?.kind === "create"}
        lobby={lobby}
        onClose={() => setDialog(null)}
        onCreated={() => showMine(null)}
      />
      <JoinWithCodeDialog
        open={dialog?.kind === "join"}
        lobby={lobby}
        onClose={() => setDialog(null)}
        onJoined={() => showMine(t("menu.joined"))}
      />
      {dialog?.kind === "settings" && (
        <WorldSettingsDialog
          open
          lobby={lobby}
          worldId={dialog.world.worldId}
          onClose={() => setDialog(null)}
          onChanged={reload}
        />
      )}
      {dialog?.kind === "members" && (
        <MembersDialog
          open
          lobby={lobby}
          world={dialog.world}
          isPlatformAdmin={isPlatformAdmin}
          onClose={() => {
            setDialog(null);
            reload(); // a transfer changes the caller's role
          }}
        />
      )}
      {dialog?.kind === "invites" && (
        <InvitesDialog
          open
          lobby={lobby}
          world={dialog.world}
          onClose={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={dialog?.kind === "quit"}
        text={
          dialog?.kind === "quit"
            ? t("menu.quitConfirm", { name: dialog.world.name })
            : ""
        }
        onClose={() => setDialog(null)}
        onConfirm={() => {
          if (dialog?.kind === "quit") {
            void run(lobby.quitWorld(dialog.world.worldId));
          }
        }}
      />
    </Paper>
  );
}

interface WorldRowProps {
  world: WorldSummary;
  viewer: Viewer;
  canEnter: boolean;
  onEnter: () => void;
  onRestore: () => void;
  onActions: (anchor: HTMLElement) => void;
}

function WorldRow({
  world,
  viewer,
  canEnter,
  onEnter,
  onRestore,
  onActions,
}: WorldRowProps): JSX.Element {
  const deleted = world.purgeAt !== undefined;
  const hasActions = actionsFor(world, viewer.platformAdmin).length > 0;

  return (
    <ListItem
      aria-label={world.name}
      divider
      secondaryAction={
        <Stack direction="row" spacing={1} alignItems="center">
          {deleted && isOwner(viewer) && (
            <Button onClick={onRestore}>{t("menu.restore")}</Button>
          )}
          {!deleted && (
            <Button variant="contained" disabled={!canEnter} onClick={onEnter}>
              {t("menu.enter")}
            </Button>
          )}
          {hasActions && (
            <IconButton
              aria-label={t("menu.worldActions", { name: world.name })}
              onClick={(event) => onActions(event.currentTarget)}
            >
              <MoreVertIcon />
            </IconButton>
          )}
        </Stack>
      }
      sx={{ pr: 24 }}
    >
      <ListItemText
        primary={world.name}
        secondary={
          <Stack
            component="span"
            direction="row"
            spacing={1}
            alignItems="center"
            flexWrap="wrap"
          >
            <span>
              {deleted
                ? t("menu.deleted", { date: dateText(world.purgeAt ?? 0) })
                : t("menu.players", {
                    count: world.playerCount,
                    max: world.maxPlayers,
                  })}
            </span>
            <Chip
              component="span"
              size="small"
              label={presetText(world.preset)}
            />
            {world.role && (
              <Chip
                component="span"
                size="small"
                variant="outlined"
                label={t(`role.${world.role}`)}
              />
            )}
          </Stack>
        }
        slotProps={{ secondary: { component: "div" } }}
      />
    </ListItem>
  );
}

type ActionKind = WorldAction;

function actionsFor(world: WorldSummary, platformAdmin: boolean): ActionKind[] {
  return worldActions(
    { role: world.role, platformAdmin },
    world.purgeAt !== undefined,
  );
}

interface WorldActionsMenuProps {
  menu: { anchor: HTMLElement; world: WorldSummary } | null;
  isPlatformAdmin: boolean;
  onClose: () => void;
  onOpen: (kind: ActionKind, world: WorldSummary) => void;
}

function WorldActionsMenu({
  menu,
  isPlatformAdmin,
  onClose,
  onOpen,
}: WorldActionsMenuProps): JSX.Element {
  const world = menu?.world;
  const actions = world ? actionsFor(world, isPlatformAdmin) : [];
  const label = (kind: ActionKind): string => {
    switch (kind) {
      case "settings":
        return world?.role === "owner" ? t("menu.settings") : t("menu.details");
      case "members":
        return t("menu.members");
      case "invites":
        return t("menu.invites");
      case "quit":
        return t("menu.quit");
    }
  };

  return (
    <Menu anchorEl={menu?.anchor} open={menu !== null} onClose={onClose}>
      {world &&
        actions.map((kind) => (
          <MenuItem key={kind} onClick={() => onOpen(kind, world)}>
            {label(kind)}
          </MenuItem>
        ))}
    </Menu>
  );
}
