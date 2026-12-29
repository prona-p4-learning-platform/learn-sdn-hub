// A world's details (GetWorld): the generation settings fixed at creation
// (#45, B5) and the settings the owner may change (#87, #139, #146), and
// deletion with the typed world name (#44). Only the owner edits; members
// and platform admins see the same dialog read-only (#185).

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  type BuildingLimits,
  type ItemsOnDeath,
  type OptionSetting,
  SETTING_OPTIONS,
  U16_MAX,
  U32_MAX,
  type Visibility,
  WORLD_RADII,
  type WorldDetails,
  type WorldSettingsChanges,
  isValidName,
} from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import type { LobbyClient } from "../net/lobby";
import { type StringKey, codeText, optionText, presetText, t } from "../i18n/t";
import { isOwner } from "./roles";

interface WorldSettingsDialogProps {
  open: boolean;
  lobby: LobbyClient;
  worldId: string;
  onClose: () => void;
  onChanged: () => void;
}

type LimitKey = keyof Required<BuildingLimits>;

interface Form {
  name: string;
  visibility: Visibility;
  maxPlayers: string;
  perPlayer: string;
  perTeam: string;
  perWorld: string;
  itemsOnDeath: ItemsOnDeath;
  worldChat: boolean;
}

const LIMIT_KEYS: readonly LimitKey[] = ["perPlayer", "perTeam", "perWorld"];

// the bounds of core's guard (control.ts); the server lowers to its caps
const BOUNDS: { readonly [K in "maxPlayers" | LimitKey]: [number, number] } = {
  maxPlayers: [1, U16_MAX],
  perPlayer: [0, U32_MAX],
  perTeam: [0, U32_MAX],
  perWorld: [0, U32_MAX],
};

const FIELD_LABELS: { readonly [K in "maxPlayers" | LimitKey]: StringKey } = {
  maxPlayers: "settings.maxPlayers",
  perPlayer: "settings.perPlayer",
  perTeam: "settings.perTeam",
  perWorld: "settings.perWorld",
};

const OPTION_LABELS: { readonly [K in OptionSetting]: StringKey } = {
  worldSize: "setting.worldSize",
  relief: "setting.relief",
  biomeSize: "setting.biomeSize",
  deposits: "setting.deposits",
  surfaceResources: "setting.surfaceResources",
};

function formOf(details: WorldDetails): Form {
  return {
    name: details.name,
    visibility: details.visibility,
    maxPlayers: String(details.maxPlayers),
    perPlayer: String(details.buildingLimits.perPlayer),
    perTeam: String(details.buildingLimits.perTeam),
    perWorld: String(details.buildingLimits.perWorld),
    itemsOnDeath: details.itemsOnDeath,
    worldChat: details.worldChat,
  };
}

function wholeNumber(
  text: string,
  [min, max]: [number, number],
): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return value >= min && value <= max ? value : null;
}

export default function WorldSettingsDialog({
  open,
  lobby,
  worldId,
  onClose,
  onChanged,
}: WorldSettingsDialogProps): JSX.Element {
  const [details, setDetails] = useState<WorldDetails | null>(null);
  const [loadError, setLoadError] = useState<AnswerCode | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmName, setConfirmName] = useState("");

  const load = useCallback(async () => {
    const answer = await lobby.getWorld(worldId);
    if (answer.code === "ok" && answer.data) {
      setDetails(answer.data);
      setForm(formOf(answer.data));
      setLoadError(null);
    } else {
      setLoadError(answer.code);
    }
  }, [lobby, worldId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const editable =
    details !== null && isOwner({ role: details.role, platformAdmin: false });

  const invalid = (key: "maxPlayers" | LimitKey): boolean =>
    form !== null && wholeNumber(form[key], BOUNDS[key]) === null;

  // only what differs from the stored settings
  const changesOf = (current: Form, stored: WorldDetails) => {
    const changes: WorldSettingsChanges = {};
    const name = current.name.trim();
    if (name !== stored.name) changes.name = name;
    if (current.visibility !== stored.visibility) {
      changes.visibility = current.visibility;
    }
    const maxPlayers = Number(current.maxPlayers.trim());
    if (maxPlayers !== stored.maxPlayers) changes.maxPlayers = maxPlayers;
    const limits: BuildingLimits = {};
    for (const key of LIMIT_KEYS) {
      const value = Number(current[key].trim());
      if (value !== stored.buildingLimits[key]) limits[key] = value;
    }
    if (Object.keys(limits).length > 0) changes.buildingLimits = limits;
    if (current.itemsOnDeath !== stored.itemsOnDeath) {
      changes.itemsOnDeath = current.itemsOnDeath;
    }
    if (current.worldChat !== stored.worldChat) {
      changes.worldChat = current.worldChat;
    }
    return changes;
  };

  const save = async () => {
    if (!form || !details) return;
    if (!isValidName(form.name.trim())) {
      setError(t("reason.name.invalid"));
      return;
    }
    if ((["maxPlayers", ...LIMIT_KEYS] as const).some(invalid)) {
      setError(null); // the fields say what is wrong
      return;
    }
    const changes = changesOf(form, details);
    if (Object.keys(changes).length === 0) return;

    setBusy(true);
    setError(null);
    const answer = await lobby.updateWorldSettings(worldId, changes);
    setBusy(false);
    if (answer.code === "ok") {
      setSaved(true);
      onChanged();
      void load();
    } else {
      setError(codeText(answer.code));
    }
  };

  const deleteWorld = async () => {
    if (!details) return;
    setBusy(true);
    const answer = await lobby.deleteWorld(worldId, confirmName);
    setBusy(false);
    if (answer.code === "ok") {
      onChanged();
      onClose();
    } else {
      setError(codeText(answer.code));
    }
  };

  const numberField = (key: "maxPlayers" | LimitKey) =>
    form && (
      <TextField
        key={key}
        id={`world-settings-${key}`}
        label={t(FIELD_LABELS[key])}
        type="number"
        value={form[key]}
        disabled={!editable}
        error={invalid(key)}
        helperText={
          invalid(key)
            ? t("settings.wholeNumber", {
                min: BOUNDS[key][0],
                max: BOUNDS[key][1],
              })
            : undefined
        }
        onChange={(event) => {
          setSaved(false);
          setForm({ ...form, [key]: event.target.value });
        }}
        fullWidth
      />
    );

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {editable ? t("menu.settings") : t("menu.details")}
        {details && ` — ${details.name}`}
      </DialogTitle>
      <DialogContent>
        {!details && !loadError && (
          <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
            <CircularProgress aria-label={t("common.loading")} />
          </Box>
        )}
        {loadError && <Alert severity="error">{codeText(loadError)}</Alert>}
        {details && form && (
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            {saved && <Alert severity="success">{t("settings.saved")}</Alert>}

            <Typography variant="subtitle2">{t("settings.fixed")}</Typography>
            <Box
              component="dl"
              sx={{
                display: "grid",
                gridTemplateColumns: "max-content 1fr",
                columnGap: 2,
                rowGap: 0.5,
                m: 0,
                "& dd": { m: 0 },
              }}
            >
              <Typography component="dt" color="text.secondary">
                {t("create.preset")}
              </Typography>
              <Typography component="dd">
                {presetText(details.preset)}
              </Typography>
              <Typography component="dt" color="text.secondary">
                {t("setting.seed")}
              </Typography>
              <Typography component="dd">{details.settings.seed}</Typography>
              {(Object.keys(SETTING_OPTIONS) as OptionSetting[]).map(
                (setting) => (
                  <Box key={setting} sx={{ display: "contents" }}>
                    <Typography component="dt" color="text.secondary">
                      {t(OPTION_LABELS[setting])}
                    </Typography>
                    <Typography component="dd">
                      {setting === "worldSize"
                        ? t("setting.worldSizeOption", {
                            size: optionText(
                              setting,
                              details.settings[setting],
                            ),
                            radius: WORLD_RADII[details.settings[setting]],
                          })
                        : optionText(setting, details.settings[setting])}
                    </Typography>
                  </Box>
                ),
              )}
              <Typography component="dt" color="text.secondary">
                {t("settings.generatorVersion")}
              </Typography>
              <Typography component="dd">{details.generatorVersion}</Typography>
            </Box>

            <Divider />
            <Typography variant="subtitle2">
              {t("settings.changeable")}
            </Typography>
            <TextField
              id="world-settings-name"
              label={t("settings.name")}
              value={form.name}
              disabled={!editable}
              onChange={(event) => {
                setSaved(false);
                setForm({ ...form, name: event.target.value });
              }}
              fullWidth
            />
            <TextField
              id="world-settings-visibility"
              select
              label={t("visibility.label")}
              value={form.visibility}
              disabled={!editable}
              onChange={(event) => {
                setSaved(false);
                setForm({
                  ...form,
                  visibility: event.target.value as Visibility,
                });
              }}
              slotProps={{ select: { native: true } }}
              fullWidth
            >
              <option value="private">{t("visibility.private")}</option>
              <option value="public">{t("visibility.public")}</option>
            </TextField>
            {numberField("maxPlayers")}
            {LIMIT_KEYS.map(numberField)}
            <TextField
              id="world-settings-items-on-death"
              select
              label={t("settings.itemsOnDeath")}
              value={form.itemsOnDeath}
              disabled={!editable}
              onChange={(event) => {
                setSaved(false);
                setForm({
                  ...form,
                  itemsOnDeath: event.target.value as ItemsOnDeath,
                });
              }}
              slotProps={{ select: { native: true } }}
              fullWidth
            >
              <option value="deathCrate">
                {t("settings.itemsOnDeath.deathCrate")}
              </option>
              <option value="keepEverything">
                {t("settings.itemsOnDeath.keepEverything")}
              </option>
            </TextField>
            <TextField
              id="world-settings-world-chat"
              select
              label={t("settings.worldChat")}
              value={form.worldChat ? "on" : "off"}
              disabled={!editable}
              onChange={(event) => {
                setSaved(false);
                setForm({ ...form, worldChat: event.target.value === "on" });
              }}
              slotProps={{ select: { native: true } }}
              fullWidth
            >
              <option value="on">{t("settings.worldChat.on")}</option>
              <option value="off">{t("settings.worldChat.off")}</option>
            </TextField>

            {editable && details.purgeAt === undefined && (
              <>
                <Divider />
                {!deleting ? (
                  <Box>
                    <Button color="error" onClick={() => setDeleting(true)}>
                      {t("settings.delete")}
                    </Button>
                  </Box>
                ) : (
                  <Stack spacing={1}>
                    <DialogContentText>
                      {t("settings.deleteExplain")}
                    </DialogContentText>
                    <TextField
                      id="world-settings-delete-name"
                      label={t("settings.deleteName")}
                      value={confirmName}
                      onChange={(event) => setConfirmName(event.target.value)}
                      fullWidth
                    />
                    <Stack direction="row" spacing={1}>
                      <Button onClick={() => setDeleting(false)}>
                        {t("common.cancel")}
                      </Button>
                      <Button
                        color="error"
                        variant="contained"
                        disabled={busy || confirmName !== details.name}
                        onClick={() => void deleteWorld()}
                      >
                        {t("common.confirm")}
                      </Button>
                    </Stack>
                  </Stack>
                )}
              </>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.close")}</Button>
        {editable && (
          <Button
            variant="contained"
            disabled={busy || !form || !details || deleting}
            onClick={() => void save()}
          >
            {t("common.save")}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
