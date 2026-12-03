// The display name (#108, #190): asked for at the first start, with the
// username suggested, and changeable at any time. Other players only ever
// see this name. The client cannot read the stored name yet (that comes
// with the settings sync, #138), so it suggests the name saved in this
// session or the username.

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
import { isValidName } from "@learn-sdn-hub/automata-core";

import type { LobbyClient } from "../net/lobby";
import { codeText, t } from "../i18n/t";

interface DisplayNameDialogProps {
  open: boolean;
  lobby: LobbyClient;
  initialName: string;
  onClose: () => void;
  onSaved: (name: string) => void;
}

export default function DisplayNameDialog({
  open,
  lobby,
  initialName,
  onClose,
  onSaved,
}: DisplayNameDialogProps): JSX.Element {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setError(null);
    setBusy(false);
  }, [open, initialName]);

  const save = async () => {
    const displayName = name.trim();
    if (!isValidName(displayName)) {
      setError(t("reason.name.invalid"));
      return;
    }
    setBusy(true);
    setError(null);
    const answer = await lobby.setDisplayName(displayName);
    setBusy(false);
    if (answer.code === "ok") onSaved(displayName);
    else setError(codeText(answer.code));
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t("displayName.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            id="display-name"
            label={t("displayName.label")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void save();
            }}
            autoFocus
            fullWidth
          />
          <DialogContentText variant="body2">
            {t("displayName.explain")}
          </DialogContentText>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.later")}</Button>
        <Button variant="contained" disabled={busy} onClick={() => void save()}>
          {t("common.save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
