// Giving items (#227): platform admins give themselves items from the world
// menu, but only while the world server runs with AUTOMATA_DEV_COMMANDS=1,
// so tier 1 and later pieces can be checked before their machines work.
// The server refuses everyone else (permission.denied); WorldMenu shows the
// entry only when the server's Welcome allows it.

import { useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  ITEM_IDS,
  type ItemId,
  MAX_GIVE_COUNT,
} from "@learn-sdn-hub/automata-core";

import { codeText, itemName, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";

export type GiveHandler = (
  item: ItemId,
  count: number,
) => Promise<{ code: AnswerCode; added?: number }>;

interface GiveDialogProps {
  open: boolean;
  onClose: () => void;
  onGive: GiveHandler;
}

function countOf(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  const count = Number(text);
  return count >= 1 && count <= MAX_GIVE_COUNT ? count : null;
}

export default function GiveDialog({
  open,
  onClose,
  onGive,
}: GiveDialogProps): JSX.Element {
  const [item, setItem] = useState<ItemId>(ITEM_IDS[0]);
  const [countText, setCountText] = useState("1");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const count = countOf(countText);

  const give = async () => {
    if (count === null) return;
    setBusy(true);
    setNote(null);
    setError(null);
    const answer = await onGive(item, count);
    setBusy(false);
    if (answer.code === "ok") {
      setNote(
        t("world.give.added", {
          count: answer.added ?? count,
          item: itemName(item),
        }),
      );
    } else {
      setError(codeText(answer.code));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t("world.give.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {t("world.give.explain")}
          </Typography>
          <TextField
            select
            label={t("world.give.item")}
            value={item}
            onChange={(event) => setItem(event.target.value as ItemId)}
          >
            {ITEM_IDS.map((id) => (
              <MenuItem key={id} value={id}>
                {itemName(id)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label={t("world.give.count")}
            type="number"
            value={countText}
            error={count === null}
            helperText={
              count === null
                ? t("settings.wholeNumber", { min: 1, max: MAX_GIVE_COUNT })
                : undefined
            }
            inputProps={{ min: 1, max: MAX_GIVE_COUNT }}
            onChange={(event) => setCountText(event.target.value)}
          />
          {note !== null && <Typography role="status">{note}</Typography>}
          {error !== null && (
            <Typography role="alert" color="error">
              {error}
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.close")}</Button>
        <Button
          variant="contained"
          disabled={busy || count === null}
          onClick={() => void give()}
        >
          {t("world.give.submit")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
