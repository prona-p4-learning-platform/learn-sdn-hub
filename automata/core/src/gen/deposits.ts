// Deposits (catalogue section 2, #40, #70, #158): solid deposits, wells and
// vents, by biome and depth. Surface deposits come from per-region
// candidates at the catalogue's density, cave deposits from chamber
// floors, and the spawn's guaranteed deposits from the world plan.

import { Biome } from "../terrain/biomes";

// stored order: never reorder
export const DEPOSIT_KINDS = [
  "stone",
  "coal",
  "copperOre",
  "ironOre",
  "limestone",
  "sand",
  "ice",
  "thrumite",
  "sulfur",
  "pyrelithOre",
  "rimeglass",
  "waterWell",
  "crudeOil",
  "naturalGas",
  "geothermalVent",
] as const;

export type DepositKindName = (typeof DEPOSIT_KINDS)[number];

export const DepositKind = Object.freeze(
  Object.fromEntries(DEPOSIT_KINDS.map((name, index) => [name, index])),
) as { readonly [K in DepositKindName]: number };

export const PURITIES = ["impure", "normal", "pure"] as const;

export interface Deposit {
  id: string; // dep:<rx>:<rz>:<i>, rx and rz the region that generated it
  kind: number; // DepositKind
  purity: number; // index into PURITIES
  x: number; // metres, the footprint's centre
  z: number;
  groundQ: number; // the flat ground under it, Q16.16 metres
  cave: boolean;
  biome: Biome;
}

export interface SurfaceDepositRule {
  kind: number;
  biomes: readonly Biome[];
  common: boolean; // common: one per 200 x 200 m; rarer: per 400 x 400 m
}

const { grassland, forest, highlands, desert, tundra } = Biome;

// where surface deposits lie (catalogue section 2); cave kinds come from
// chamber floors. Geothermal vents bring a sulfur deposit next to them.
export const SURFACE_DEPOSITS: readonly SurfaceDepositRule[] = [
  {
    kind: DepositKind.stone,
    biomes: [grassland, forest, highlands, desert, tundra],
    common: true,
  },
  { kind: DepositKind.coal, biomes: [forest, highlands], common: true },
  { kind: DepositKind.copperOre, biomes: [grassland, forest], common: true },
  { kind: DepositKind.ironOre, biomes: [highlands], common: true },
  { kind: DepositKind.limestone, biomes: [grassland, desert], common: true },
  { kind: DepositKind.sand, biomes: [desert], common: true },
  { kind: DepositKind.ice, biomes: [tundra], common: true },
  { kind: DepositKind.waterWell, biomes: [grassland], common: false },
  { kind: DepositKind.crudeOil, biomes: [desert], common: false },
  { kind: DepositKind.naturalGas, biomes: [tundra, desert], common: false },
  { kind: DepositKind.geothermalVent, biomes: [highlands], common: false },
];

// the deposit on a cave chamber's floor, by biome and floor height, or
// null (catalogue section 2): thrumite in forest and highland caves below
// thrumiteDepth, coal or iron ore in shallower highland caves, pyrelith
// and rimeglass below the hazard depth in desert and tundra (#143)
export function caveDepositKind(
  biome: Biome,
  floorY: number,
  thrumiteDepth: number,
  hazardDepth: number,
  coin: number,
): number | null {
  if (biome === forest || biome === highlands) {
    if (floorY < thrumiteDepth) return DepositKind.thrumite;
    if (biome === highlands) {
      return coin === 0 ? DepositKind.coal : DepositKind.ironOre;
    }
    return null;
  }
  if (floorY >= hazardDepth) return null;
  if (biome === desert) return DepositKind.pyrelithOre;
  if (biome === tundra) return DepositKind.rimeglass;
  return null;
}

// the ore of a chamber's wall formations (#70), or null
export function wallFormationOre(
  biome: Biome,
  floorY: number,
  thrumiteDepth: number,
  hazardDepth: number,
): number | null {
  if ((biome === forest || biome === highlands) && floorY < thrumiteDepth) {
    return DepositKind.thrumite;
  }
  if (biome === tundra && floorY < hazardDepth) return DepositKind.rimeglass;
  return null;
}

// a deposit's id from the region that generated it and its index there
// (generation.ts names them so)
export function depositId(rx: number, rz: number, index: number): string {
  return `dep:${rx}:${rz}:${index}`;
}

const DEPOSIT_ID = /^dep:(-?\d+):(-?\d+):(\d+)$/;

// a deposit id's parts, or null for anything else; only the canonical
// spelling, so one deposit has one id
export function parseDepositId(
  id: string,
): { rx: number; rz: number; index: number } | null {
  const match = DEPOSIT_ID.exec(id);
  if (match === null) return null;
  const [rx, rz, index] = [match[1], match[2], match[3]].map(Number);
  if (
    !Number.isSafeInteger(rx) ||
    !Number.isSafeInteger(rz) ||
    !Number.isSafeInteger(index) ||
    depositId(rx, rz, index) !== id
  ) {
    return null;
  }
  return { rx, rz, index };
}

// purity from a hash: 30 % impure, 50 % normal, 20 % pure
export function purityOf(percent: number, shares: readonly number[]): number {
  if (percent < shares[0]) return 0;
  if (percent < shares[0] + shares[1]) return 1;
  return 2;
}
