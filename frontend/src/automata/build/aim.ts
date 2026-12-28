// Where the crosshair meets the world in the build mode (Stage 3 Tasks 4
// and 5): the ground, as the surface's height field, or a building, within
// the build reach. Caves are not met yet, as placement stands on the
// surface in Stage 3 (2026-12-18 Task 4 entry).

import {
  BUILD_REACH,
  type Entity,
  type EntitySet,
  MAX_FOOTPRINT,
  ONE,
  type PlacementWorld,
  UNIT,
  entityBox,
  regionKey,
  regionsWithin,
} from "@learn-sdn-hub/automata-core";

import { type Vec3, rayEntity } from "../input/interaction";

// metres
export const BUILD_RANGE = BUILD_REACH / UNIT;
const STEP = 0.25; // along the ray
const EDGE = 0.05; // a hit this near a building's top is on it

export interface AimHit {
  x: number;
  y: number;
  z: number;
  // the building met, with the metre of a belt and whether its top was hit
  building: { entity: Entity; metre: number | null; onTop: boolean } | null;
}

// one above the highest cell of a building
function topOf(entity: Entity): number {
  return entity.cell.y + entity.height;
}

// where the ray first meets the ground or a building within range, or null
export function aimHit(
  eye: Vec3,
  dir: Vec3,
  world: PlacementWorld,
  entities: EntitySet,
  range = BUILD_RANGE,
): AimHit | null {
  let ground: number | null = null;
  for (let d = 0; d <= range; d += STEP) {
    const x = eye[0] + dir[0] * d;
    const y = eye[1] + dir[1] * d;
    const z = eye[2] + dir[2] * d;
    if (y <= world.surfaceHeightQ(Math.floor(x), Math.floor(z)) / ONE) {
      ground = d;
      break;
    }
  }
  let hit: { d: number; entity: Entity; metre: number | null } | null = null;
  for (const [rx, rz] of regionsWithin(eye[0], eye[2], range + MAX_FOOTPRINT)) {
    for (const entity of entities.inRegion(regionKey(rx, rz))) {
      const met = rayEntity(eye, dir, entity);
      if (met === null || met.distance > range) continue;
      if (hit !== null && met.distance >= hit.d) continue;
      hit = { d: met.distance, entity, metre: met.metre };
    }
  }
  const at = (d: number) => ({
    x: eye[0] + dir[0] * d,
    y: eye[1] + dir[1] * d,
    z: eye[2] + dir[2] * d,
  });
  if (hit !== null && (ground === null || hit.d < ground)) {
    const { entity, metre } = hit;
    const point = at(hit.d);
    // the box's top: a support's lies half a metre below its cells' (#216)
    const onTop = point.y >= entityBox(entity).maxY / UNIT - EDGE;
    const met = { entity, metre, onTop };
    // beside it: a little back along the ray, so the point is not inside
    return onTop
      ? { ...point, building: met }
      : { ...at(Math.max(0, hit.d - EDGE)), y: point.y, building: met };
  }
  return ground === null ? null : { ...at(ground), building: null };
}

// the point for a building to stand at, with the level of the building it
// aims at: on its top, or beside it on its level; null on the ground
export function aimPoint(
  eye: Vec3,
  dir: Vec3,
  world: PlacementWorld,
  entities: EntitySet,
  range = BUILD_RANGE,
): { x: number; y: number; z: number; level: number | null } | null {
  const hit = aimHit(eye, dir, world, entities, range);
  if (hit === null) return null;
  const { x, y, z, building } = hit;
  if (building === null) return { x, y, z, level: null };
  const { entity, onTop } = building;
  return { x, y, z, level: onTop ? topOf(entity) : entity.cell.y };
}
