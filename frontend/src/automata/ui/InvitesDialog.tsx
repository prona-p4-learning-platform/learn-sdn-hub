// A world's active invite codes (#22, #26): create with an expiry, copy,
// revoke. Owners, world admins and platform admins (#46, #185); at most 50
// active codes per world (#191).

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import type { InviteEntry } from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import type { LobbyClient } from "../net/lobby";
import { codeText, dateText, t } from "../i18n/t";

interface InvitesDialogProps {
  open: boolean;
  lobby: LobbyClient;
  world: { worldId: string; name: string };
  onClose: () => void;
}

// hours a new code stays valid; 7 days unless chosen otherwise
const DURATIONS = [1, 24, 168, 720] as const;
const DEFAULT_DURATION = 168;

export default function InvitesDialog({
  open,
  lobby,
  world,
  onClose,
}: InvitesDialogProps): JSX.Element {
  const { worldId } = world;
  const [invites, setInvites] = useState<InviteEntry[] | null>(null);
  const [hours, setHours] = useState<number>(DEFAULT_DURATION);
  const [error, setError] = useState<AnswerCode | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const answer = await lobby.listInvites(worldId);
    if (answer.code === "ok" && answer.data) {
      setInvites(answer.data.invites);
    } else {
      setInvites([]);
      setError(answer.code);
    }
  }, [lobby, worldId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const run = async (action: Promise<{ code: AnswerCode }>) => {
    setBusy(true);
    const { code } = await action;
    setBusy(false);
    if (code === "ok") {
      setError(null);
      await load();
    } else {
      setError(code);
    }
  };

  const copy = (code: string) => {
    void navigator.clipboard.writeText(code).then(() => setCopied(code));
  };
  const canCopy = typeof navigator.clipboard?.writeText === "function";

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t("invites.title", { name: world.name })}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && (
            <Alert severity="error" onClose={() => setError(null)}>
              {codeText(error)}
            </Alert>
          )}
          <Stack direction="row" spacing={2} alignItems="center">
            <TextField
              id="invites-valid-for"
              select
              label={t("invites.validFor")}
              value={String(hours)}
              onChange={(event) => setHours(Number(event.target.value))}
              slotProps={{ select: { native: true } }}
              sx={{ minWidth: 160 }}
            >
              {DURATIONS.map((duration) => (
                <option key={duration} value={duration}>
                  {t(`invites.duration.${duration}`)}
                </option>
              ))}
            </TextField>
            <Button
              variant="contained"
              disabled={busy}
              onClick={() => void run(lobby.createInvite(worldId, hours))}
            >
              {t("invites.create")}
            </Button>
          </Stack>

          {invites === null && (
            <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
              <CircularProgress aria-label={t("common.loading")} />
            </Box>
          )}
          {invites?.length === 0 && (
            <Typography color="text.secondary">{t("invites.none")}</Typography>
          )}
          {invites && invites.length > 0 && (
            <List>
              {invites.map((invite) => (
                <ListItem
                  key={invite.code}
                  aria-label={invite.code}
                  divider
                  secondaryAction={
                    <Stack direction="row" spacing={1}>
                      {canCopy && (
                        <Button size="small" onClick={() => copy(invite.code)}>
                          {copied === invite.code
                            ? t("invites.copied")
                            : t("common.copy")}
                        </Button>
                      )}
                      <Button
                        size="small"
                        color="error"
                        disabled={busy}
                        onClick={() =>
                          void run(lobby.revokeInvite(worldId, invite.code))
                        }
                      >
                        {t("invites.revoke")}
                      </Button>
                    </Stack>
                  }
                  sx={{ pr: 24 }}
                >
                  <ListItemText
                    primary={invite.code}
                    secondary={t("invites.validUntil", {
                      date: dateText(invite.expiresAt),
                    })}
                    slotProps={{
                      primary: {
                        sx: { fontFamily: "monospace", fontSize: 18 },
                      },
                    }}
                  />
                </ListItem>
              ))}
            </List>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.close")}</Button>
      </DialogActions>
    </Dialog>
  );
}
