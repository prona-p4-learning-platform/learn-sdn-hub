// World settings (#23, #45, review B5). The generation settings are chosen at
// creation, stored with the generatorVersion and never changed, so a world
// always generates the same terrain. Each option is a bounded integer: an
// index into its option list (GDD section 4), and the seed a u32. The
// changeable settings (#87, #139, #146) have their defaults here; the world
// server caps them.

import type { BuildingLimits, ItemsOnDeath } from "../protocol/control";
import { isInteger, isRecord, isText } from "../protocol/fields";
import { encodeUtf8 } from "../util/utf8";

// bumped whenever generation code changes what a stored world generates (B5)
export const GENERATOR_VERSION = 1;

// option lists in stored order: a stored index must keep its meaning, so
// options are never reordered
export const WORLD_SIZE_OPTIONS = ["small", "medium", "large"] as const;
export const RELIEF_OPTIONS = ["gentle", "normal", "rugged"] as const;
export const BIOME_SIZE_OPTIONS = ["small", "normal", "large"] as const;
// deposits and surface resources (trees, stones, branches, rock formations)
export const AMOUNT_OPTIONS = ["sparse", "normal", "rich"] as const;

// world radius in metres per world size (#91, #95)
export const WORLD_RADII: readonly number[] = [4096, 8192, 16_384];

export const MAX_SEED = 0xffff_ffff; // seeds are u32
export const MAX_SEED_TEXT_LENGTH = 64; // code points

export interface WorldSettings {
  seed: number;
  worldSize: number; // WORLD_SIZE_OPTIONS
  relief: number; // RELIEF_OPTIONS
  biomeSize: number; // BIOME_SIZE_OPTIONS
  deposits: number; // AMOUNT_OPTIONS
  surfaceResources: number; // AMOUNT_OPTIONS
}

export type OptionSetting = Exclude<keyof WorldSettings, "seed">;

export const SETTING_OPTIONS: {
  readonly [K in OptionSetting]: readonly string[];
} = {
  worldSize: WORLD_SIZE_OPTIONS,
  relief: RELIEF_OPTIONS,
  biomeSize: BIOME_SIZE_OPTIONS,
  deposits: AMOUNT_OPTIONS,
  surfaceResources: AMOUNT_OPTIONS,
};

const OPTION_SETTINGS = Object.keys(SETTING_OPTIONS) as OptionSetting[];

// medium world, everything else normal (GDD section 4)
export const DEFAULT_SETTINGS: { readonly [K in OptionSetting]: number } = {
  worldSize: 1,
  relief: 1,
  biomeSize: 1,
  deposits: 1,
  surfaceResources: 1,
};

// changeable settings at creation; the world server lowers them to its caps
export const DEFAULT_MAX_PLAYERS = 32; // #139
export const DEFAULT_BUILDING_LIMITS: Readonly<Required<BuildingLimits>> = {
  perPlayer: 2_000,
  perTeam: 6_000,
  perWorld: 20_000,
}; // #139
export const DEFAULT_ITEMS_ON_DEATH: ItemsOnDeath = "deathCrate"; // #146

// what CreateWorld carries. A missing setting takes its default. The seed is
// a number (used as is), a text (hashed with hashSeedText) or missing (the
// server picks a random one); the client sends a typed decimal number in
// range as a number and anything else as text.
export interface WorldSettingsInput {
  seed?: number | string;
  worldSize?: number;
  relief?: number;
  biomeSize?: number;
  deposits?: number;
  surfaceResources?: number;
}

function isOption(setting: OptionSetting, value: unknown): value is number {
  return isInteger(value, 0, SETTING_OPTIONS[setting].length - 1);
}

function isSeed(value: unknown): value is number {
  return isInteger(value, 0, MAX_SEED);
}

// the guard of CreateWorld.settings: known settings within their bounds, no
// other keys; returns a fresh object or null
export function settingsInput(value: unknown): WorldSettingsInput | null {
  if (!isRecord(value)) return null;
  const input: WorldSettingsInput = {};
  for (const [key, setting] of Object.entries(value)) {
    if (key === "seed") {
      if (!isSeed(setting) && !isText(setting, MAX_SEED_TEXT_LENGTH)) {
        return null;
      }
      input.seed = setting;
    } else if ((OPTION_SETTINGS as string[]).includes(key)) {
      if (!isOption(key as OptionSetting, setting)) return null;
      input[key as OptionSetting] = setting;
    } else {
      return null;
    }
  }
  return input;
}

// stored settings, as GetWorld returns them
export function isWorldSettings(value: unknown): value is WorldSettings {
  return (
    isRecord(value) &&
    Object.keys(value).length === OPTION_SETTINGS.length + 1 &&
    isSeed(value.seed) &&
    OPTION_SETTINGS.every((setting) => isOption(setting, value[setting]))
  );
}

// FNV-1a (32 bit) over the UTF-8 bytes: a text seed gives the same world in
// every browser and on the server
export function hashSeedText(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of encodeUtf8(text)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return hash >>> 0;
}

// the settings a world is created with; randomSeed gives a u32 for a missing
// seed (the server's CSPRNG: core has no random source of its own)
export function resolveSettings(
  input: WorldSettingsInput,
  randomSeed: () => number,
): WorldSettings {
  let seed: number;
  if (typeof input.seed === "number") seed = input.seed;
  else if (typeof input.seed === "string") seed = hashSeedText(input.seed);
  else seed = randomSeed() >>> 0;

  const settings: WorldSettings = { seed, ...DEFAULT_SETTINGS };
  for (const setting of OPTION_SETTINGS) {
    const value = input[setting];
    if (value !== undefined) settings[setting] = value;
  }
  return settings;
}

export function worldRadius(
  settings: Pick<WorldSettings, "worldSize">,
): number {
  return WORLD_RADII[settings.worldSize];
}
