// World presets (#45, #189): Standard, Scarce and Plentiful set deposits and
// surface resources; world size, relief and biome size stay the creator's
// choice. A world's preset is derived from its stored settings, so the world
// lists (#42) show "custom" when the Advanced section mixed the two.

import type { WorldSettings } from "./settings";

type PresetSettings = Pick<WorldSettings, "deposits" | "surfaceResources">;

export const PRESETS: { readonly [name: string]: Readonly<PresetSettings> } = {
  standard: { deposits: 1, surfaceResources: 1 },
  scarce: { deposits: 0, surfaceResources: 0 }, // resource management first
  plentiful: { deposits: 2, surfaceResources: 2 }, // for many players
};

export const PRESET_LABELS = [
  "standard",
  "scarce",
  "plentiful",
  "custom",
] as const;

export type PresetLabel = (typeof PRESET_LABELS)[number];
export type PresetName = Exclude<PresetLabel, "custom">;

export function isPresetLabel(value: unknown): value is PresetLabel {
  return (
    typeof value === "string" &&
    (PRESET_LABELS as readonly string[]).includes(value)
  );
}

export function presetOf(settings: PresetSettings): PresetLabel {
  for (const name of PRESET_LABELS) {
    const preset = PRESETS[name] as PresetSettings | undefined;
    if (
      preset !== undefined &&
      preset.deposits === settings.deposits &&
      preset.surfaceResources === settings.surfaceResources
    ) {
      return name;
    }
  }
  return "custom";
}
