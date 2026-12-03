// Creating a world (GDD section 4, #23, #45, #189). Options, defaults and
// presets come from core; the dialog checks what core's guard would refuse
// before sending. The server's caps are not known here: settings.limit and
// world.limit come back as answers.

import { useEffect, useState } from "react";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
  DEFAULT_SETTINGS,
  MAX_SEED,
  MAX_SEED_TEXT_LENGTH,
  type OptionSetting,
  PRESETS,
  type PresetName,
  SETTING_OPTIONS,
  type Visibility,
  WORLD_RADII,
  type WorldSettingsInput,
  isText,
  isValidName,
  presetOf,
  settingsInput,
} from "@learn-sdn-hub/automata-core";

import type { LobbyClient } from "../net/lobby";
import { type StringKey, codeText, optionText, presetText, t } from "../i18n/t";

interface CreateWorldDialogProps {
  open: boolean;
  lobby: LobbyClient;
  onClose: () => void;
  onCreated: (worldId: string) => void;
}

type OptionValues = { [K in OptionSetting]: number };

const PRESET_NAMES: readonly PresetName[] = ["standard", "scarce", "plentiful"];

const OPTION_LABELS: { readonly [K in OptionSetting]: StringKey } = {
  worldSize: "setting.worldSize",
  relief: "setting.relief",
  biomeSize: "setting.biomeSize",
  deposits: "setting.deposits",
  surfaceResources: "setting.surfaceResources",
};

// empty: random (no seed sent); a decimal number in u32 range: that number;
// anything else: a text the server hashes (2026-12-03 Task 6 entry).
// undefined means random, null a seed text that is too long.
function seedInput(typed: string): number | string | undefined | null {
  const seed = typed.trim();
  if (seed === "") return undefined;
  if (/^\d{1,10}$/.test(seed) && Number(seed) <= MAX_SEED) return Number(seed);
  return isText(seed, MAX_SEED_TEXT_LENGTH) ? seed : null;
}

export default function CreateWorldDialog({
  open,
  lobby,
  onClose,
  onCreated,
}: CreateWorldDialogProps): JSX.Element {
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [options, setOptions] = useState<OptionValues>({ ...DEFAULT_SETTINGS });
  const [seed, setSeed] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // a fresh form each time the dialog opens
  useEffect(() => {
    if (!open) return;
    setName("");
    setVisibility("private");
    setOptions({ ...DEFAULT_SETTINGS });
    setSeed("");
    setError(null);
    setBusy(false);
  }, [open]);

  const preset = presetOf(options);

  const create = async () => {
    const worldName = name.trim();
    if (!isValidName(worldName)) {
      setError(t("reason.name.invalid"));
      return;
    }
    const typedSeed = seedInput(seed);
    if (typedSeed === null) {
      setError(t("setting.seedTooLong", { max: MAX_SEED_TEXT_LENGTH }));
      return;
    }
    const settings: WorldSettingsInput = { ...options };
    if (typedSeed !== undefined) settings.seed = typedSeed;
    if (settingsInput(settings) === null) {
      setError(codeText("protocol.malformed"));
      return;
    }

    setBusy(true);
    setError(null);
    const answer = await lobby.createWorld(worldName, visibility, settings);
    setBusy(false);
    if (answer.code === "ok" && answer.data) onCreated(answer.data.worldId);
    else setError(codeText(answer.code));
  };

  const optionSelect = (setting: OptionSetting) => (
    <TextField
      key={setting}
      id={`create-world-${setting}`}
      select
      label={t(OPTION_LABELS[setting])}
      value={String(options[setting])}
      onChange={(event) =>
        setOptions({ ...options, [setting]: Number(event.target.value) })
      }
      helperText={
        setting === "surfaceResources"
          ? t("setting.surfaceResourcesHint")
          : undefined
      }
      slotProps={{ select: { native: true } }}
      fullWidth
    >
      {SETTING_OPTIONS[setting].map((_, index) => (
        <option key={index} value={index}>
          {setting === "worldSize"
            ? t("setting.worldSizeOption", {
                size: optionText(setting, index),
                radius: WORLD_RADII[index],
              })
            : optionText(setting, index)}
        </option>
      ))}
    </TextField>
  );

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t("create.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            id="create-world-name"
            label={t("create.name")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
            fullWidth
          />

          <FormControl>
            <FormLabel>{t("visibility.label")}</FormLabel>
            <RadioGroup
              value={visibility}
              onChange={(event) =>
                setVisibility(event.target.value as Visibility)
              }
            >
              <FormControlLabel
                value="private"
                control={<Radio />}
                label={t("visibility.private")}
              />
              <FormControlLabel
                value="public"
                control={<Radio />}
                label={t("visibility.public")}
              />
            </RadioGroup>
            <Typography variant="body2" color="text.secondary">
              {visibility === "public"
                ? t("visibility.publicHint")
                : t("visibility.privateHint")}
            </Typography>
          </FormControl>

          <FormControl>
            <FormLabel>{t("create.preset")}</FormLabel>
            <ToggleButtonGroup
              exclusive
              color="primary"
              value={preset === "custom" ? null : preset}
              onChange={(_, value: PresetName | null) => {
                if (value) setOptions({ ...options, ...PRESETS[value] });
              }}
            >
              {PRESET_NAMES.map((name) => (
                <ToggleButton key={name} value={name}>
                  {presetText(name)}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            <Typography variant="body2" color="text.secondary">
              {t(`presetHint.${preset}`)}
            </Typography>
          </FormControl>

          <Accordion disableGutters variant="outlined">
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              {t("create.advanced")}
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={2}>
                <TextField
                  id="create-world-seed"
                  label={t("setting.seed")}
                  value={seed}
                  onChange={(event) => setSeed(event.target.value)}
                  helperText={t("setting.seedHint")}
                  fullWidth
                />
                {(Object.keys(SETTING_OPTIONS) as OptionSetting[]).map(
                  optionSelect,
                )}
              </Stack>
            </AccordionDetails>
          </Accordion>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
        <Button
          variant="contained"
          disabled={busy}
          onClick={() => void create()}
        >
          {t("common.create")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
