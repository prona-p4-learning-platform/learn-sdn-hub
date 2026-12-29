// The menu inside a world, shown while the mouse is free (after Esc): leave
// the world, return to the spawn after 10 s of standing still (#210), and
// by role the same settings, members and invite code dialogs as the main
// menu (#195), so owners and admins moderate without leaving. It also
// opens the map, shows or hides the minimap (Task 7a; a synced setting since
// Task 7b), opens the player's settings (Task 7b) and the lab sheet, which
// has no button of its own inside a world, so none shows while playing.
// The world server answers lobby requests during a stay; a kick, ban or
// deletion from here sends the affected sessions to the menu (#187).
// The player's team (Stage 3 Task 7, TeamDialog) and who is in the world
// (Task 9, PlayersDialog) are here for everyone.
// Platform admins on a server with AUTOMATA_DEV_COMMANDS give themselves
// items from here (#227, GiveDialog).

import { useCallback, useEffect, useState } from "react";
import {
  Button,
  FormControlLabel,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import type { WorldDetails } from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import type { LobbyClient } from "../net/lobby";
import type { Presence } from "../world/presence";
import type { TeamState } from "../world/team";
import { codeText, t } from "../i18n/t";
import GiveDialog, { type GiveHandler } from "./GiveDialog";
import InvitesDialog from "./InvitesDialog";
import MembersDialog from "./MembersDialog";
import PlayersDialog from "./PlayersDialog";
import TeamDialog from "./TeamDialog";
import type { TeamHandler } from "./TeamInvite";
import WorldSettingsDialog from "./WorldSettingsDialog";
import { useTeam } from "./useTeam";
import { type WorldAction, worldActions } from "./roles";

interface WorldMenuProps {
  lobby: LobbyClient;
  worldId: string;
  isPlatformAdmin: boolean;
  // whether the menu shows, i.e. the mouse is free
  shown: boolean;
  onLeave: () => void;
  // ReturnToSpawn; resolves with the server's answer (ok after 10 s still)
  onReturnToSpawn: () => Promise<AnswerCode>;
  onOpenMap: () => void;
  mapKey: string; // the bound key's name, for the button
  minimapShown: boolean;
  onMinimapShown: (shown: boolean) => void;
  onOpenSettings: () => void;
  onOpenLabSheet: () => void;
  // Welcome's flag: the server lets this player give items (#227)
  devCommands: boolean;
  onGive: GiveHandler;
  team: TeamState;
  presence: Presence; // who is in the world
  onTeam: TeamHandler;
  onGoTo: (playerId: number) => Promise<AnswerCode>; // platform admins (#228)
}

export const RETURN_WAIT_MS = 10_000; // the server's (#210)

type InWorldAction = Exclude<WorldAction, "quit">; // quitting is the menu's

export default function WorldMenu({
  lobby,
  worldId,
  isPlatformAdmin,
  shown,
  onLeave,
  onReturnToSpawn,
  onOpenMap,
  mapKey,
  minimapShown,
  onMinimapShown,
  onOpenSettings,
  onOpenLabSheet,
  devCommands,
  onGive,
  team,
  presence,
  onTeam,
  onGoTo,
}: WorldMenuProps): JSX.Element {
  useTeam(team);
  const [details, setDetails] = useState<WorldDetails | null>(null);
  const [giveOpen, setGiveOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  const [open, setOpen] = useState<InWorldAction | null>(null);
  // the countdown while waiting to return: when it ends, and now
  const [returnAt, setReturnAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [returnNote, setReturnNote] = useState<AnswerCode | null>(null);

  useEffect(() => {
    if (returnAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [returnAt]);

  const startReturn = () => {
    const start = Date.now();
    setReturnNote(null);
    setNow(start);
    setReturnAt(start + RETURN_WAIT_MS);
    void onReturnToSpawn().then((code) => {
      setReturnAt(null);
      if (code !== "ok") setReturnNote(code);
    });
  };
  const secondsLeft =
    returnAt === null ? 0 : Math.max(0, Math.ceil((returnAt - now) / 1000));

  // the caller's role and the world's name: each time the menu shows, since
  // a moderator may have changed the role during the stay (#201), and after
  // each dialog, since a transfer changes the role
  const load = useCallback(async () => {
    const answer = await lobby.getWorld(worldId);
    if (answer.code === "ok" && answer.data) setDetails(answer.data);
  }, [lobby, worldId]);

  useEffect(() => {
    if (shown) void load();
  }, [shown, load]);

  const actions = details
    ? worldActions({
        role: details.role,
        platformAdmin: isPlatformAdmin,
      }).filter((action): action is InWorldAction => action !== "quit")
    : [];
  const label = (action: InWorldAction): string => {
    switch (action) {
      case "settings":
        return details?.role === "owner"
          ? t("menu.settings")
          : t("menu.details");
      case "members":
        return t("menu.members");
      case "invites":
        return t("menu.invites");
    }
  };
  const close = () => {
    setOpen(null);
    void load();
  };
  const world = { worldId, name: details?.name ?? "" };

  return (
    <>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Button variant="contained" onClick={onLeave}>
          {t("world.leave")}
        </Button>
        <Button
          variant="contained"
          color="inherit"
          disabled={returnAt !== null}
          onClick={startReturn}
        >
          {t("world.returnToSpawn")}
        </Button>
        <Button variant="contained" color="inherit" onClick={onOpenMap}>
          {t("world.map.open", { key: mapKey })}
        </Button>
        <Button
          variant="contained"
          color="inherit"
          onClick={() => setTeamOpen(true)}
        >
          {t("team.open")}
        </Button>
        <Button
          variant="contained"
          color="inherit"
          onClick={() => setPlayersOpen(true)}
        >
          {t("players.open")}
        </Button>
        <Button variant="contained" color="inherit" onClick={onOpenSettings}>
          {t("world.settings")}
        </Button>
        <Button variant="contained" color="inherit" onClick={onOpenLabSheet}>
          {t("menu.labSheet")}
        </Button>
        {devCommands && isPlatformAdmin && (
          <Button
            variant="contained"
            color="inherit"
            onClick={() => setGiveOpen(true)}
          >
            {t("world.give.open")}
          </Button>
        )}
        {actions.map((action) => (
          <Button
            key={action}
            variant="contained"
            color="inherit"
            onClick={() => setOpen(action)}
          >
            {label(action)}
          </Button>
        ))}
      </Stack>
      <FormControlLabel
        sx={{
          mt: 1,
          mx: 0,
          px: 1,
          bgcolor: "background.paper",
          borderRadius: 1,
        }}
        control={
          <Switch
            size="small"
            checked={minimapShown}
            onChange={(event) => onMinimapShown(event.target.checked)}
          />
        }
        label={t("world.minimap.show")}
      />
      {(returnAt !== null || returnNote !== null) && (
        <Typography
          role="status"
          sx={{
            mt: 1,
            px: 1,
            display: "inline-block",
            bgcolor: "background.paper",
            borderRadius: 1,
          }}
        >
          {returnAt !== null
            ? t("world.returning", { seconds: secondsLeft })
            : codeText(returnNote as AnswerCode)}
        </Typography>
      )}

      {open === "settings" && (
        <WorldSettingsDialog
          open
          lobby={lobby}
          worldId={worldId}
          onClose={close}
          onChanged={() => void load()}
        />
      )}
      {open === "members" && (
        <MembersDialog
          open
          lobby={lobby}
          world={world}
          isPlatformAdmin={isPlatformAdmin}
          onClose={close}
        />
      )}
      {open === "invites" && (
        <InvitesDialog open lobby={lobby} world={world} onClose={close} />
      )}
      <TeamDialog
        open={teamOpen}
        team={team}
        presence={presence}
        onTeam={onTeam}
        onClose={() => setTeamOpen(false)}
      />
      <PlayersDialog
        open={playersOpen}
        presence={presence}
        you={team.you?.name ?? null}
        isPlatformAdmin={isPlatformAdmin}
        onGoTo={onGoTo}
        onClose={() => setPlayersOpen(false)}
      />
      {giveOpen && (
        <GiveDialog open onClose={() => setGiveOpen(false)} onGive={onGive} />
      )}
    </>
  );
}
