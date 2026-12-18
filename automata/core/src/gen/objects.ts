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

// an object's id from its kind, generation region and index among the
// region's objects of that kind (generation.ts names them so)
export function objectId(
  kind: number,
  rx: number,
  rz: number,
  index: number,
): string {
  return `${OBJECT_KINDS[kind]}:${rx}:${rz}:${index}`;
}

export interface ObjectIdParts {
  kind: number; // ObjectKind
  rx: number;
  rz: number;
  index: number;
}

const OBJECT_ID = /^([a-z]+):(-?\d+):(-?\d+):(\d+)$/;

// an object id's parts, or null for anything that is no object id (a
// deposit's or a ruin's, or a string from outside)
export function parseObjectId(id: string): ObjectIdParts | null {
  const match = OBJECT_ID.exec(id);
  if (match === null) return null;
  const kind = (OBJECT_KINDS as readonly string[]).indexOf(match[1]);
  if (kind < 0) return null;
  const [rx, rz, index] = [match[2], match[3], match[4]].map(Number);
  if (
    !Number.isSafeInteger(rx) ||
    !Number.isSafeInteger(rz) ||
    !Number.isSafeInteger(index)
  ) {
    return null;
  }
  // the canonical spelling only, so one object has one id
  if (objectId(kind, rx, rz, index) !== id) return null;
  return { kind, rx, rz, index };
}
