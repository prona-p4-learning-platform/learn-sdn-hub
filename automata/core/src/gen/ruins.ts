// Ruins (catalogue section 10, #67, #73, #90, #157): wrecks on the surface,
// vaults and ancient seals in caves. Their state (doors, loot) comes with
// Stage 4; here they are places and shapes.

import { Biome } from "../terrain/biomes";

// stored order: never reorder
export const RUIN_KINDS = ["wreck", "vault", "seal"] as const;

export type RuinKindName = (typeof RUIN_KINDS)[number];

export const RuinKind = Object.freeze(
  Object.fromEntries(RUIN_KINDS.map((name, index) => [name, index])),
) as { readonly [K in RuinKindName]: number };

export const RELICS = ["humming", "ember", "frost", "concord"] as const;

export interface Ruin {
  id: string; // wreck:<cx>:<cz>, vault:<x>:<y>:<z>, seal:<x>:<y>:<z>
  kind: number; // RuinKind
  x: number; // metres, the centre of its footprint
  z: number;
  groundQ: number; // its floor, Q16.16 metres
  turns: number; // quarter turns, 0-3
  biome: Biome;
  planned: boolean; // a vault or seal of the world plan
  sealed: boolean; // a wreck that needs a pickaxe (#19)
  relic: number | null; // index into RELICS
}

// the relic of a vault in a biome (catalogue section 10); the seal's is
// the concord relic
export function vaultRelic(biome: Biome): number | null {
  switch (biome) {
    case Biome.forest:
    case Biome.highlands:
      return 0;
    case Biome.desert:
      return 1;
    case Biome.tundra:
      return 2;
    default:
      return null;
  }
}
