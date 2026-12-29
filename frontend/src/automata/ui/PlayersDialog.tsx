// Who is in the world (Stage 3 Task 9), from the world menu. Platform admins
// go to a player from here, to help or to moderate (#228): the server puts
// them beside the player.

import { useState, useSyncExternalStore } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
} from "@mui/material";

import { codeText, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";
import type { Presence } from "../world/presence";

interface PlayersDialogProps {
  open: boolean;
  presence: Presence;
  you: string | null; // the player's own display name
  isPlatformAdmin: boolean;
  onGoTo: (playerId: number) => Promise<AnswerCode>;
  onClose: () => void;
}

export default function PlayersDialog({
  open,
  presence,
  you,
  isPlatformAdmin,
  onGoTo,
  onClose,
}: PlayersDialogProps): JSX.Element {
  useSyncExternalStore(
    (listener) => presence.subscribe(listener),
    () => presence.version,
  );
  const [error, setError] = useState<AnswerCode | null>(null);

  const goTo = async (playerId: number) => {
    const code = await onGoTo(playerId);
    setError(code === "ok" ? null : code);
    if (code === "ok") onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t("players.title")}</DialogTitle>
      <DialogContent>
        {error !== null && (
          <Alert severity="error" onClose={() => setError(null)}>
            {codeText(error)}
          </Alert>
        )}
        <List dense>
          {you !== null && (
            <ListItem divider>
              <ListItemText primary={you} secondary={t("members.you")} />
            </ListItem>
          )}
          {presence.names().map(({ playerId, displayName }) => (
            <ListItem
              key={playerId}
              divider
              secondaryAction={
                isPlatformAdmin && (
                  <Button
                    size="small"
                    aria-label={t("players.goToName", { name: displayName })}
                    onClick={() => void goTo(playerId)}
                  >
                    {t("players.goTo")}
                  </Button>
                )
              }
            >
              <ListItemText primary={displayName} />
            </ListItem>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.close")}</Button>
      </DialogActions>
    </Dialog>
  );
}
