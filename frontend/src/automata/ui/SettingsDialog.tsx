// The player's settings menu (Task 7b, #138, #211), opened from the main
// menu and from the in-world menu. Synced settings: key bindings, hold or
// toggle for sprint and crouch, mouse sensitivity, field of view, always day,
// the minimap and its corner. Per device: view distance and graphics quality, which
// apply the next time a world is entered.
//
// Rebinding: "Change" waits for the next key; Esc cancels, and a key that
// another action uses is refused with a note. The fly key shows for
// platform admins only (#212).

import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  FormControlLabel,
  Slider,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import {
  DEFAULT_USER_SETTINGS,
  FIELD_OF_VIEW_RANGE,
  KEY_ACTIONS,
  type KeyAction,
  MINIMAP_CORNERS,
  type MinimapCorner,
  MOUSE_SENSITIVITY_RANGE,
  type UserSettings,
  sameKey,
} from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import { codeText, t } from "../i18n/t";
import {
  DEFAULT_DEVICE_SETTINGS,
  type DeviceSettings,
  QUALITIES,
  type Quality,
  VIEW_DISTANCES,
  type ViewDistance,
  keyName,
} from "../settings/settings";

interface SettingsDialogProps {
  open: boolean;
  settings: UserSettings;
  device: DeviceSettings;
  isPlatformAdmin: boolean;
  // resolves with the server's answer to SaveSettings
  onSave: (
    settings: UserSettings,
    device: DeviceSettings,
  ) => Promise<AnswerCode>;
  onClose: () => void;
}

function copy(settings: UserSettings): UserSettings {
  return { ...settings, keys: { ...settings.keys } };
}

function clamp(value: number, range: { min: number; max: number }): number {
  return Math.min(range.max, Math.max(range.min, Math.round(value)));
}

export default function SettingsDialog({
  open,
  settings,
  device,
  isPlatformAdmin,
  onSave,
  onClose,
}: SettingsDialogProps): JSX.Element {
  const [draft, setDraft] = useState(() => copy(settings));
  const [draftDevice, setDraftDevice] = useState(device);
  const [capturing, setCapturing] = useState<KeyAction | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(copy(settings));
    setDraftDevice(device);
    setCapturing(null);
    setNote(null);
    setError(null);
    setBusy(false);
  }, [open, settings, device]);

  // the next key for the action being rebound, before anything else sees it
  useEffect(() => {
    if (capturing === null) return;
    const keyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "Escape" || event.code === "") {
        setCapturing(null);
        return;
      }
      const other = KEY_ACTIONS.find(
        (action) =>
          action !== capturing && sameKey(draft.keys[action], event.code),
      );
      if (other) {
        setNote(
          t("settings.keyInUse", {
            key: keyName(event.code),
            action: t(`settings.action.${other}`),
          }),
        );
      } else {
        setDraft({
          ...draft,
          keys: { ...draft.keys, [capturing]: event.code },
        });
        setNote(null);
      }
      setCapturing(null);
    };
    window.addEventListener("keydown", keyDown, true);
    return () => window.removeEventListener("keydown", keyDown, true);
  }, [capturing, draft]);

  const save = async () => {
    setBusy(true);
    setError(null);
    const code = await onSave(draft, draftDevice);
    setBusy(false);
    if (code === "ok") onClose();
    else setError(codeText(code));
  };

  const actions = KEY_ACTIONS.filter(
    (action) => action !== "fly" || isPlatformAdmin,
  );
  const toggle = (field: "sprint" | "crouch") => (
    <FormControlLabel
      control={
        <Switch
          checked={draft[field] === "toggle"}
          onChange={(event) =>
            setDraft({
              ...draft,
              [field]: event.target.checked ? "toggle" : "hold",
            })
          }
        />
      }
      label={t(`settings.toggle.${field}`)}
    />
  );
  const flag = (field: "alwaysDay" | "minimap") => (
    <FormControlLabel
      control={
        <Switch
          checked={draft[field]}
          onChange={(event) =>
            setDraft({ ...draft, [field]: event.target.checked })
          }
        />
      }
      label={t(`settings.${field}`)}
    />
  );
  const slider = (
    field: "mouseSensitivity" | "fieldOfView",
    range: { min: number; max: number },
  ) => (
    <Stack spacing={0.5}>
      <Typography id={`settings-${field}`} variant="body2">
        {t(`settings.${field}`)}: {draft[field]}
      </Typography>
      <Slider
        value={draft[field]}
        min={range.min}
        max={range.max}
        step={1}
        valueLabelDisplay="auto"
        aria-label={t(`settings.${field}`)}
        onChange={(_event, value) =>
          setDraft({
            ...draft,
            [field]: clamp(Array.isArray(value) ? value[0] : value, range),
          })
        }
      />
    </Stack>
  );

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t("settings.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}

          <Typography variant="subtitle2">{t("settings.keys")}</Typography>
          {note && <Alert severity="warning">{note}</Alert>}
          {capturing && <Alert severity="info">{t("settings.pressKey")}</Alert>}
          <Stack spacing={1}>
            {actions.map((action) => (
              <Stack
                key={action}
                direction="row"
                alignItems="center"
                justifyContent="space-between"
              >
                <Typography>{t(`settings.action.${action}`)}</Typography>
                <Button
                  variant={capturing === action ? "contained" : "outlined"}
                  aria-label={t("settings.rebind", {
                    action: t(`settings.action.${action}`),
                  })}
                  onClick={() => {
                    setNote(null);
                    setCapturing(action);
                  }}
                  sx={{ minWidth: 96 }}
                >
                  {capturing === action ? "…" : keyName(draft.keys[action])}
                </Button>
              </Stack>
            ))}
          </Stack>
          {toggle("sprint")}
          {toggle("crouch")}

          <Divider />
          {slider("mouseSensitivity", MOUSE_SENSITIVITY_RANGE)}
          {slider("fieldOfView", FIELD_OF_VIEW_RANGE)}
          {flag("alwaysDay")}
          {flag("minimap")}
          <TextField
            id="settings-minimap-corner"
            select
            label={t("settings.minimapCorner")}
            value={draft.minimapCorner}
            disabled={!draft.minimap}
            onChange={(event) =>
              setDraft({
                ...draft,
                minimapCorner: event.target.value as MinimapCorner,
              })
            }
            slotProps={{ select: { native: true } }}
          >
            {MINIMAP_CORNERS.map((corner) => (
              <option key={corner} value={corner}>
                {t(`settings.corner.${corner}`)}
              </option>
            ))}
          </TextField>

          <Divider />
          <Typography variant="subtitle2">{t("settings.device")}</Typography>
          <DialogContentText variant="body2">
            {t("settings.deviceNote")}
          </DialogContentText>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              id="settings-view-distance"
              select
              label={t("settings.viewDistance")}
              value={draftDevice.viewDistance}
              onChange={(event) =>
                setDraftDevice({
                  ...draftDevice,
                  viewDistance: Number(event.target.value) as ViewDistance,
                })
              }
              slotProps={{ select: { native: true } }}
              fullWidth
            >
              {VIEW_DISTANCES.map((metres) => (
                <option key={metres} value={metres}>
                  {t("settings.metres", { metres })}
                </option>
              ))}
            </TextField>
            <TextField
              id="settings-quality"
              select
              label={t("settings.quality")}
              value={draftDevice.quality}
              onChange={(event) =>
                setDraftDevice({
                  ...draftDevice,
                  quality: event.target.value as Quality,
                })
              }
              slotProps={{ select: { native: true } }}
              fullWidth
            >
              {QUALITIES.map((quality) => (
                <option key={quality} value={quality}>
                  {t(`settings.quality.${quality}`)}
                </option>
              ))}
            </TextField>
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          onClick={() => {
            setDraft(copy(DEFAULT_USER_SETTINGS));
            setDraftDevice({ ...DEFAULT_DEVICE_SETTINGS });
            setNote(null);
          }}
          sx={{ mr: "auto" }}
        >
          {t("settings.reset")}
        </Button>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="contained" disabled={busy} onClick={() => void save()}>
          {t("common.save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
