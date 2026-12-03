import { DEFAULT_SETTINGS, type WorldSettings } from "../../src/world/settings";
import { type Terrain, createTerrain } from "../../src/terrain/terrain";

// terrains for tests, cached per test file (generation caches inside)
const cache = new Map<string, Terrain>();

export function terrainFor(
  seed: number,
  settings: Partial<Omit<WorldSettings, "seed">> = {},
): Terrain {
  const full: WorldSettings = { seed, ...DEFAULT_SETTINGS, ...settings };
  const key = JSON.stringify(full);
  let terrain = cache.get(key);
  if (terrain === undefined) {
    terrain = createTerrain(full, 1);
    cache.set(key, terrain);
  }
  return terrain;
}

export const SEEDS = [1, 42, 7, 1234, 99_999, 0xdead_beef, 31_337, 2_024];

// every combination of world size and biome size (#71, #96)
export const SIZE_COMBINATIONS: { worldSize: number; biomeSize: number }[] = [
  0, 1, 2,
].flatMap((worldSize) =>
  [0, 1, 2].map((biomeSize) => ({ worldSize, biomeSize })),
);
