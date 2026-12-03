// Joining with an invite code (#22, #26): the user becomes a member and the
// world appears under My worlds; entering is a separate step (2026-12-03
// Task 6 entry). The server accepts lower case, missing dashes and the
// look-alikes O, I and L, so the code goes as typed.

import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { isInviteCode } from "@learn-sdn-hub/automata-core";

import type { LobbyClient } from "../net/lobby";
import { codeText, t } from "../i18n/t";

interface JoinWithCodeDialogProps {
  open: boolean;
  lobby: LobbyClient;
  onClose: () => void;
  onJoined: (worldId: string) => void;
}

export default function JoinWithCodeDialog({
  open,
  lobby,
  onClose,
  onJoined,
}: JoinWithCodeDialogProps): JSX.Element {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCode("");
    setError(null);
    setBusy(false);
  }, [open]);

  const join = async () => {
    const typed = code.trim();
    if (!isInviteCode(typed)) {
      setError(t("reason.invite.invalid"));
      return;
    }
    setBusy(true);
    setError(null);
    const answer = await lobby.joinWithCode(typed);
    setBusy(false);
    if (answer.code === "ok" && answer.data) onJoined(answer.data.worldId);
    else setError(codeText(answer.code));
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t("join.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            id="join-with-code"
            label={t("join.code")}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void join();
            }}
            autoFocus
            fullWidth
            slotProps={{
              htmlInput: { autoComplete: "off", spellCheck: false },
            }}
          />
          <DialogContentText variant="body2">
            {t("join.usernameNote")}
          </DialogContentText>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={busy} onClick={() => void join()}>
          {t("common.join")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
