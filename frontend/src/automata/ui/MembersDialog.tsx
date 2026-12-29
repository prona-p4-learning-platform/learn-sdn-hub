// A world's members and banned users (ListMembers, 100 per page, #191) with
// what the caller may do to each: mute (#107, #250), kick, ban and unban by
// rank (#82, #185), roles and ownership transfer for the owner (#44, #46). What a banned
// player built for their solo team can be removed, offered right after the
// ban and in the list (#82, #245). Members are addressed by member id
// (#177); usernames appear only where the server sends them (#108).

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  Stack,
  Typography,
} from "@mui/material";
import type { MemberEntry } from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import type { Answer, LobbyClient } from "../net/lobby";
import { codeText, dateText, t } from "../i18n/t";
import ConfirmDialog from "./ConfirmDialog";
import { type Viewer, isOwner, mayActAgainst } from "./roles";

interface MembersDialogProps {
  open: boolean;
  lobby: LobbyClient;
  world: { worldId: string; name: string };
  isPlatformAdmin: boolean;
  onClose: () => void;
}

type Action =
  | "makeAdmin"
  | "makePlayer"
  | "transfer"
  | "mute"
  | "unmute"
  | "kick"
  | "ban"
  | "unban"
  | "clear";

const ACTION_LABELS = {
  makeAdmin: "members.makeAdmin",
  makePlayer: "members.makePlayer",
  transfer: "members.transfer",
  mute: "members.mute",
  unmute: "members.unmute",
  kick: "members.kick",
  ban: "members.ban",
  unban: "members.unban",
  clear: "members.clear",
} as const;

// the ones that ask first
const CONFIRMS = {
  transfer: "members.transferConfirm",
  kick: "members.kickConfirm",
  ban: "members.banConfirm",
  clear: "members.clearConfirm",
} as const;

function nameOf(entry: MemberEntry): string {
  return entry.displayName ?? t("members.noDisplayName");
}

// what the viewer may do to one entry, in display order
function actionsFor(viewer: Viewer, entry: MemberEntry): Action[] {
  if (entry.banned) {
    if (!mayActAgainst(viewer, entry)) return [];
    return entry.cleared ? ["unban"] : ["unban", "clear"];
  }
  const actions: Action[] = [];
  const self = entry.memberId === viewer.memberId;
  if (isOwner(viewer) && !self) {
    if (entry.role === "admin") actions.push("makePlayer", "transfer");
    if (entry.role === "player") actions.push("makeAdmin");
  }
  if (mayActAgainst(viewer, entry)) {
    actions.push(entry.muted ? "unmute" : "mute", "kick", "ban");
  }
  return actions;
}

export default function MembersDialog({
  open,
  lobby,
  world,
  isPlatformAdmin,
  onClose,
}: MembersDialogProps): JSX.Element {
  const { worldId } = world;
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [entries, setEntries] = useState<MemberEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<AnswerCode | null>(null);
  const [confirm, setConfirm] = useState<{
    action: keyof typeof CONFIRMS;
    entry: MemberEntry;
  } | null>(null);

  const load = useCallback(async () => {
    const [details, page] = await Promise.all([
      lobby.getWorld(worldId),
      lobby.listMembers(worldId, 0),
    ]);
    setViewer({
      role: details.data?.role,
      memberId: details.data?.memberId,
      platformAdmin: isPlatformAdmin,
    });
    if (page.code === "ok" && page.data) {
      setEntries(page.data.members);
      setTotal(page.data.total);
    } else {
      setError(page.code);
    }
    setLoaded(true);
  }, [lobby, worldId, isPlatformAdmin]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const more = async () => {
    const page = await lobby.listMembers(worldId, entries.length);
    if (page.code === "ok" && page.data) {
      const next = page.data;
      setEntries((current) => [...current, ...next.members]);
      setTotal(next.total);
    } else {
      setError(page.code);
    }
  };

  const perform = async (action: Action, entry: MemberEntry) => {
    const { memberId } = entry;
    let answer: Answer;
    switch (action) {
      case "makeAdmin":
        answer = await lobby.setWorldRole(worldId, memberId, "admin");
        break;
      case "makePlayer":
        answer = await lobby.setWorldRole(worldId, memberId, "player");
        break;
      case "transfer":
        answer = await lobby.transferOwnership(worldId, memberId);
        break;
      case "mute":
        answer = await lobby.mute(worldId, memberId);
        break;
      case "unmute":
        answer = await lobby.unmute(worldId, memberId);
        break;
      case "kick":
        answer = await lobby.kick(worldId, memberId);
        break;
      case "ban":
        answer = await lobby.ban(worldId, memberId);
        break;
      case "unban":
        answer = await lobby.unban(worldId, memberId);
        break;
      case "clear":
        answer = await lobby.removeBuildings(worldId, memberId);
        break;
    }
    if (answer.code === "ok") {
      setError(null);
      await load();
      if (action === "ban") setConfirm({ action: "clear", entry });
    } else {
      setError(answer.code);
    }
  };

  const choose = (action: Action, entry: MemberEntry) => {
    if (action in CONFIRMS) {
      setConfirm({ action: action as keyof typeof CONFIRMS, entry });
    } else {
      void perform(action, entry);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{t("members.title", { name: world.name })}</DialogTitle>
      <DialogContent>
        {!loaded && (
          <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
            <CircularProgress aria-label={t("common.loading")} />
          </Box>
        )}
        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {codeText(error)}
          </Alert>
        )}
        {loaded && viewer && (
          <>
            <List>
              {entries.map((entry) => (
                <ListItem
                  key={entry.memberId}
                  aria-label={nameOf(entry)}
                  divider
                  secondaryAction={
                    <Stack direction="row" spacing={1}>
                      {actionsFor(viewer, entry).map((action) => (
                        <Button
                          key={action}
                          size="small"
                          color={
                            action === "kick" ||
                            action === "ban" ||
                            action === "clear"
                              ? "error"
                              : "primary"
                          }
                          onClick={() => choose(action, entry)}
                        >
                          {t(ACTION_LABELS[action])}
                        </Button>
                      ))}
                    </Stack>
                  }
                  sx={{ pr: 56 }}
                >
                  <ListItemText
                    primary={nameOf(entry)}
                    secondary={
                      <Stack
                        component="span"
                        direction="row"
                        spacing={1}
                        alignItems="center"
                        flexWrap="wrap"
                      >
                        <Chip
                          component="span"
                          size="small"
                          variant="outlined"
                          label={t(`role.${entry.role}`)}
                        />
                        {entry.banned && (
                          <Chip
                            component="span"
                            size="small"
                            color="error"
                            label={t("members.banned")}
                          />
                        )}
                        {entry.muted && (
                          <Chip
                            component="span"
                            size="small"
                            color="warning"
                            label={t("members.muted")}
                          />
                        )}
                        {entry.cleared && <span>{t("members.cleared")}</span>}
                        {entry.memberId === viewer.memberId && (
                          <span>{t("members.you")}</span>
                        )}
                        {entry.username && <span>{entry.username}</span>}
                        <span>
                          {t("members.since", { date: dateText(entry.since) })}
                        </span>
                      </Stack>
                    }
                    slotProps={{ secondary: { component: "div" } }}
                  />
                </ListItem>
              ))}
            </List>
            <Stack direction="row" spacing={2} alignItems="center">
              <Typography variant="body2" color="text.secondary">
                {t("members.count", { shown: entries.length, total })}
              </Typography>
              {entries.length < total && (
                <Button onClick={() => void more()}>{t("members.more")}</Button>
              )}
            </Stack>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.close")}</Button>
      </DialogActions>
      <ConfirmDialog
        open={confirm !== null}
        text={
          confirm
            ? t(CONFIRMS[confirm.action], { name: nameOf(confirm.entry) })
            : ""
        }
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) void perform(confirm.action, confirm.entry);
        }}
      />
    </Dialog>
  );
}
