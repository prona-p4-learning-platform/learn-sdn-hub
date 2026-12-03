// The menu inside a world, shown while the mouse is free (after Esc): leave
// the world, and by role the same settings, members and invite code dialogs
// as the main menu (#195), so owners and admins moderate without leaving.
// The world server answers lobby requests during a stay; a kick, ban or
// deletion from here sends the affected sessions to the menu (#187).

import { useCallback, useEffect, useState } from "react";
import { Button, Stack } from "@mui/material";
import type { WorldDetails } from "@learn-sdn-hub/automata-core";

import type { LobbyClient } from "../net/lobby";
import { t } from "../i18n/t";
import InvitesDialog from "./InvitesDialog";
import MembersDialog from "./MembersDialog";
import WorldSettingsDialog from "./WorldSettingsDialog";
import { type WorldAction, worldActions } from "./roles";

interface WorldMenuProps {
  lobby: LobbyClient;
  worldId: string;
  isPlatformAdmin: boolean;
  // whether the menu shows, i.e. the mouse is free
  shown: boolean;
  onLeave: () => void;
}

type InWorldAction = Exclude<WorldAction, "quit">; // quitting is the menu's

export default function WorldMenu({
  lobby,
  worldId,
  isPlatformAdmin,
  shown,
  onLeave,
}: WorldMenuProps): JSX.Element {
  const [details, setDetails] = useState<WorldDetails | null>(null);
  const [open, setOpen] = useState<InWorldAction | null>(null);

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
    </>
  );
}
