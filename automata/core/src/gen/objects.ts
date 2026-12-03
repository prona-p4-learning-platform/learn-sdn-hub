// World objects (#14, #19, #20, #70, #205): trees, loose stones, branches,
// rock formations on the surface and wall formations in caves. They are
// generated, never stored; Stage 3 stores which ones were harvested, by id.

import type { Biome } from "../terrain/biomes";

// stored order: never reorder
export const OBJECT_KINDS = [
  "tree",
  "stone",
  "branch",
  "rock",
  "wall",
] as const;

export type ObjectKindName = (typeof OBJECT_KINDS)[number];

export const ObjectKind = Object.freeze(
  Object.fromEntries(OBJECT_KINDS.map((name, index) => [name, index])),
) as { readonly [K in ObjectKindName]: number };

export interface WorldObject {
  id: string; // <kind>:<rx>:<rz>:<i>
  kind: number; // ObjectKind
  x: number; // metres
  z: number;
  groundQ: number; // the ground under it (a wall formation: its height)
  yaw: number; // wire units
  scale: number; // Q16.16, about ONE
  biome: Biome; // leaf colour (#14)
  ore: number | null; // a wall formation's DepositKind (#70)
}
