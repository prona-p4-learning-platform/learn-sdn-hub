// Reach (Stage 3 Task 3): how far a player picks up, mines, fells and opens
// (5 m, a starting value of the 2026-12-10 refinement entry), measured from
// the eyes to the nearest point of the target. Generated objects and
// deposits are reached as upright cylinders, entities as the box around
// their colliders. The server checks reach with these functions and the
// client aims at the same shapes, so both agree on what is in reach.
// Positions and sizes are integers in 1/256 m.

import type { Deposit } from "../gen/deposits";
import { ObjectKind, type WorldObject } from "../gen/objects";
import { type Entity, entityColliders } from "../grid/entities";
import { ONE, floorDiv, isqrt } from "../math/fixed";
import { CROUCH_HEIGHT, HEIGHT } from "../physics/movement";
import { UNIT } from "../physics/world";

const { abs, max, min } = Math;

export const INTERACT_REACH = 5 * UNIT;
export const EYE_BELOW_TOP = 51; // 0.2 m below the top of the body

// a point in 1/256 m
export interface Point {
  x: number;
  y: number;
  z: number;
}

// an upright cylinder, 1/256 m
export interface ReachCylinder {
  x: number;
  z: number;
  minY: number;
  maxY: number;
  radius: number;
}

// a box, 1/256 m
export interface ReachBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

// where a body standing (or crouching) at its feet looks from
export function eyeOf(
  x: number,
  y: number,
  z: number,
  crouched: boolean,
): Point {
  return { x, y: y + (crouched ? CROUCH_HEIGHT : HEIGHT) - EYE_BELOW_TOP, z };
}

// sizes in 1/256 m, as the placeholder models (frontend placeholders.ts)
// and the colliders (gen/colliders.ts) have them
const TRUNK_RADIUS = 102; // 0.4 m, the trunk's collider
const TRUNK_HEIGHT = 4 * UNIT;
const STONE_RADIUS = 90; // 0.35 m
const STONE_HEIGHT = 90;
const BRANCH_RADIUS = 166; // 0.65 m: a branch is 1.2 m long
const BRANCH_HEIGHT = 51;
const LYING_BELOW = 38; // 0.15 m: lying objects sink into the ground
const ROCK_RADIUS = 2 * UNIT;
const ROCK_HEIGHT = 717; // 2.8 m, the model's top
const WALL_RADIUS = UNIT; // the wall formation's collider
const DEPOSIT_RADIUS = 384; // 1.5 m
const DEPOSIT_BELOW = 51;
const DEPOSIT_HEIGHT = 333; // 1.3 m, the crystal's top

// Q16.16 metres to 1/256 m
function fromQ(q: number): number {
  return floorDiv(q, ONE / UNIT);
}

// a size in 1/256 m at an object's scale (Q16.16, about ONE)
function scaled(size: number, scale: number): number {
  return floorDiv(size * scale, ONE);
}

// what a player aims at and reaches for: the trunk of a tree, the body of
// a formation, a lying stone or branch
export function objectTarget(o: WorldObject): ReachCylinder {
  const x = o.x * UNIT;
  const z = o.z * UNIT;
  const ground = fromQ(o.groundQ);
  const s = o.scale;
  switch (o.kind) {
    case ObjectKind.tree:
      return {
        x,
        z,
        minY: ground,
        maxY: ground + scaled(TRUNK_HEIGHT, s),
        radius: TRUNK_RADIUS,
      };
    case ObjectKind.stone:
      return {
        x,
        z,
        minY: ground - LYING_BELOW,
        maxY: ground + scaled(STONE_HEIGHT, s),
        radius: scaled(STONE_RADIUS, s),
      };
    case ObjectKind.branch:
      return {
        x,
        z,
        minY: ground - LYING_BELOW,
        maxY: ground + scaled(BRANCH_HEIGHT, s),
        radius: scaled(BRANCH_RADIUS, s),
      };
    case ObjectKind.rock:
      return {
        x,
        z,
        minY: ground,
        maxY: ground + scaled(ROCK_HEIGHT, s),
        radius: scaled(ROCK_RADIUS, s),
      };
    default:
      // a wall formation: groundQ is its height in the cave wall
      return {
        x,
        z,
        minY: ground - WALL_RADIUS,
        maxY: ground + WALL_RADIUS,
        radius: WALL_RADIUS,
      };
  }
}

export function depositTarget(d: Deposit): ReachCylinder {
  const ground = fromQ(d.groundQ);
  return {
    x: d.x * UNIT,
    z: d.z * UNIT,
    minY: ground - DEPOSIT_BELOW,
    maxY: ground + DEPOSIT_HEIGHT,
    radius: DEPOSIT_RADIUS,
  };
}

// the box around every collider of an entity
export function entityBox(entity: Entity): ReachBox {
  const box: ReachBox = {
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  };
  for (const c of entityColliders(entity)) {
    box.minX = min(box.minX, fromQ(c.minX));
    box.minY = min(box.minY, fromQ(c.minY));
    box.minZ = min(box.minZ, fromQ(c.minZ));
    box.maxX = max(box.maxX, fromQ(c.maxX));
    box.maxY = max(box.maxY, fromQ(c.maxY));
    box.maxZ = max(box.maxZ, fromQ(c.maxZ));
  }
  return box;
}

// is the nearest point of the cylinder within reach of the eyes? Exact in
// integers: the horizontal distance is isqrt's floor, so a point on the
// edge counts as within.
export function withinReach(
  eye: Point,
  target: ReachCylinder,
  reach: number = INTERACT_REACH,
): boolean {
  const dx = eye.x - target.x;
  const dz = eye.z - target.z;
  // far apart: no squares that could lose precision
  if (abs(dx) > reach + target.radius || abs(dz) > reach + target.radius) {
    return false;
  }
  const flat = max(0, isqrt(dx * dx + dz * dz) - target.radius);
  const dy =
    eye.y < target.minY
      ? target.minY - eye.y
      : eye.y > target.maxY
        ? eye.y - target.maxY
        : 0;
  return flat * flat + dy * dy <= reach * reach;
}

// is the nearest point of the box within reach of the eyes?
export function boxWithinReach(
  eye: Point,
  box: ReachBox,
  reach: number = INTERACT_REACH,
): boolean {
  const gap = (v: number, low: number, high: number) =>
    v < low ? low - v : v > high ? v - high : 0;
  const dx = gap(eye.x, box.minX, box.maxX);
  const dy = gap(eye.y, box.minY, box.maxY);
  const dz = gap(eye.z, box.minZ, box.maxZ);
  if (dx > reach || dy > reach || dz > reach) return false;
  return dx * dx + dy * dy + dz * dz <= reach * reach;
}
