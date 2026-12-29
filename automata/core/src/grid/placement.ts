// Placement (Stage 3 Task 4): may a building stand at a cell, and where
// exactly? One verdict, used by the client's ghost and by the server, so
// both agree. The checks, in order; the first that fails decides:
//
// 1. build.notPlaceable: players place only costed buildings (rules/costs).
// 2. build.deposit: an extractor snaps its centre to a solid surface
//    deposit under its footprint (#72, #230).
// 3. build.bounds: the footprint within the world's radius (#132).
// 4. The ground (#57-#59), from the surface's height at every corner of
//    the footprint's cells:
//    - foundations and ramps stand where asked, need nothing underneath
//      and may sink into the terrain, but not completely (build.buried);
//    - other pieces stand on top of buildings when every cell under the
//      footprint is taken, by anything but belts, piles and trees;
//    - otherwise on the ground: it may vary by at most 1 m under the
//      footprint (build.slope), and the piece snaps to the grid level of
//      its lowest point and sinks into the higher side. Under shallow
//      water as on land (#132). Lanterns and railings, 1 m high, are
//      raised from there to the ground (#258), unless something is built
//      right above.
// 5. build.bounds: from bedrock to the build ceiling.
// 6. build.reach: the footprint within 24 m of the eyes (#52).
// 7. build.depositTaken: one extractor per deposit (#72).
// 8. build.blocked: no standing tree or formation in the footprint (#39);
//    loose stones and branches there are collected (#99).
// 9. build.occupied: no other entity's cell.
// 10. build.player: nobody stands in the footprint (#104).
//
// Caves: the ground here is the surface's; building on cave floors waits
// for a later stage. Positions of eyes and bodies are 1/256 m, as in
// physics; heights are Q16.16 metres, as generation's.

import { BUILDING_SHAPES, type BuildingId } from "../catalog/shapes";
import { DEPOSIT_KINDS, type Deposit } from "../gen/deposits";
import { ObjectKind, type WorldObject } from "../gen/objects";
import { regionKey } from "../gen/regions";
import { ONE, floorDiv, isqrt } from "../math/fixed";
import { CROUCH_HEIGHT, HEIGHT, RADIUS } from "../physics/movement";
import { UNIT } from "../physics/world";
import type { ReasonCode } from "../protocol/codes";
import { isPile } from "../rules/containers";
import { buildingPlaceable } from "../rules/costs";
import { isDeathCrate } from "../rules/crates";
import { DEPOSIT_ITEMS } from "../rules/gathering";
import { isPlanted } from "../rules/saplings";
import {
  type Point,
  type ReachBox,
  boxWithinReach,
  objectTarget,
} from "../rules/reach";
import {
  GRID_MAX_Y,
  GRID_MIN_Y,
  type GridCell,
  REGION_SIZE,
  type Rotation,
  footprint,
  regionOfMetre,
} from "./cells";
import {
  type Entity,
  type EntitySet,
  MAX_FOOTPRINT,
  MAX_RISE,
  isRaised,
  riseConfig,
  riseOf,
} from "./entities";
import { isRunKind } from "./runs";

export const BUILD_REACH = 24 * UNIT; // #52, _starting value_
export const GROUND_VARIATION = ONE; // 1 m (#58)

// pieces that need nothing underneath (#59)
const FREE_PIECES: ReadonlySet<BuildingId> = new Set(["foundation", "ramp"]);

// extractors that stand on a deposit (#72, #230)
const EXTRACTORS: ReadonlySet<BuildingId> = new Set(["burnerExtractor"]);

// how far beyond a footprint generated objects reach into it: a rock
// formation's radius at its largest scale, with room
const OBJECT_MARGIN = 4;

// the part of the world placement looks at; Terrain has it
export interface PlacementWorld {
  readonly radius: number; // metres from the centre
  surfaceHeightQ(x: number, z: number): number;
  depositsIn(rx: number, rz: number): readonly Deposit[];
  objectsIn(rx: number, rz: number): readonly WorldObject[];
}

// a player's body, its feet in 1/256 m
export interface PlacementBody {
  x: number;
  y: number;
  z: number;
  crouched: boolean;
}

export interface PlacementRequest {
  kind: BuildingId;
  cell: GridCell; // the footprint's lowest corner after rotation
  rotation: Rotation;
  height?: number; // pieces of adjustable height; the shape's own if left out
}

export interface PlacementContext {
  world: PlacementWorld;
  entities: EntitySet;
  eye: Point; // the builder's eyes
  bodies: readonly PlacementBody[]; // every player near, the builder too
  // the server checks with room to spare, since the pose it holds lags
  // the client's; BUILD_REACH if left out
  reach?: number;
}

export type PlacementCode = Extract<
  ReasonCode,
  | "build.notPlaceable"
  | "build.deposit"
  | "build.bounds"
  | "build.buried"
  | "build.slope"
  | "build.reach"
  | "build.depositTaken"
  | "build.blocked"
  | "build.occupied"
  | "build.player"
>;

export type Placement =
  | {
      ok: true;
      cell: GridCell; // where it stands: snapped to the ground or deposit
      rise: number; // of a lantern or railing above its cell, 1/256 m (#258)
      collected: WorldObject[]; // loose stones and branches in the way
      deposit: Deposit | null; // an extractor's
    }
  | { ok: false; code: PlacementCode; cell: GridCell; rise: number };

// the footprint as a box of 1/256 m
export function footprintBox(
  kind: BuildingId,
  cell: GridCell,
  rotation: Rotation,
  height?: number,
): ReachBox {
  const size = footprint(BUILDING_SHAPES[kind], rotation, height);
  return {
    minX: cell.x * UNIT,
    minY: cell.y * UNIT,
    minZ: cell.z * UNIT,
    maxX: (cell.x + size.width) * UNIT,
    maxY: (cell.y + size.height) * UNIT,
    maxZ: (cell.z + size.depth) * UNIT,
  };
}

// the lowest and highest surface under the footprint: the height at every
// corner of its cells, Q16.16
export function groundUnder(
  world: PlacementWorld,
  x: number,
  z: number,
  width: number,
  depth: number,
): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (let dz = 0; dz <= depth; dz++) {
    for (let dx = 0; dx <= width; dx++) {
      const h = world.surfaceHeightQ(x + dx, z + dz);
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  return { min, max };
}

// the grid level a piece on this ground stands at: its lowest point (#58)
export function groundLevel(lowestQ: number): number {
  return floorDiv(lowestQ, ONE);
}

// how far the ground lies above the grid level y, 1/256 m: its middle where
// it varies
export function groundRise(
  { min, max }: { min: number; max: number },
  y: number,
): number {
  const middle = floorDiv(min + max, 2);
  return Math.min(MAX_RISE, floorDiv(middle - y * ONE, ONE / UNIT));
}

// what nothing stands on: belts, piles, death crates, saplings and trees,
// and lanterns and railings whose top is off the grid (#258)
function carriesNothing(entity: Entity): boolean {
  return (
    isRunKind(entity.kind) ||
    (isRaised(entity.kind) && riseOf(entity.config) > 0) ||
    isPile(entity) ||
    isDeathCrate(entity) ||
    isPlanted(entity)
  );
}

// is the footprint's every column on top of a building, one cell below?
function onTop(
  entities: EntitySet,
  cell: GridCell,
  width: number,
  depth: number,
): boolean {
  for (let dz = 0; dz < depth; dz++) {
    for (let dx = 0; dx < width; dx++) {
      const below = entities.occupancy.at(cell.x + dx, cell.y - 1, cell.z + dz);
      const entity = below === null ? undefined : entities.get(below);
      if (entity === undefined || carriesNothing(entity)) return false;
    }
  }
  return true;
}

// does an entity occupy any cell of this box?
function taken(
  entities: EntitySet,
  { x, y, z }: GridCell,
  size: { width: number; depth: number; height: number },
): boolean {
  for (let dy = 0; dy < size.height; dy++) {
    for (let dz = 0; dz < size.depth; dz++) {
      for (let dx = 0; dx < size.width; dx++) {
        if (entities.occupancy.at(x + dx, y + dy, z + dz) !== null) return true;
      }
    }
  }
  return false;
}

// is every corner of the footprint within the world's radius?
export function withinRadius(
  radius: number,
  x: number,
  z: number,
  width: number,
  depth: number,
): boolean {
  const far = (a: number, b: number) => Math.max(Math.abs(a), Math.abs(b));
  const fx = far(x, x + width);
  const fz = far(z, z + depth);
  return fx * fx + fz * fz <= radius * radius;
}

// the regions (rx, rz) that hold generated things near a box of metres
function regionsNear(
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  margin: number,
): [number, number][] {
  const out: [number, number][] = [];
  for (
    let rx = regionOfMetre(minX - margin);
    rx <= regionOfMetre(maxX + margin);
    rx++
  ) {
    for (
      let rz = regionOfMetre(minZ - margin);
      rz <= regionOfMetre(maxZ + margin);
      rz++
    ) {
      out.push([rx, rz]);
    }
  }
  return out;
}

// is a solid deposit's item gathered by an extractor? (wells and vents
// need their own machines, #84, #93)
function solidDeposit(deposit: Deposit): boolean {
  return DEPOSIT_ITEMS[DEPOSIT_KINDS[deposit.kind]] !== null;
}

// the surface deposit under an extractor's footprint asked at this cell:
// the one nearest the footprint's centre whose centre lies within it
function depositUnder(
  world: PlacementWorld,
  cell: GridCell,
  width: number,
  depth: number,
): Deposit | null {
  // doubled, so the centre of an odd footprint stays whole
  const cx = 2 * cell.x + width;
  const cz = 2 * cell.z + depth;
  let best: Deposit | null = null;
  let bestDistance = Infinity;
  for (const [rx, rz] of regionsNear(
    cell.x,
    cell.z,
    cell.x + width,
    cell.z + depth,
    1,
  )) {
    for (const d of world.depositsIn(rx, rz)) {
      if (d.cave || !solidDeposit(d)) continue;
      if (
        d.x < cell.x ||
        d.x > cell.x + width ||
        d.z < cell.z ||
        d.z > cell.z + depth
      ) {
        continue;
      }
      const dx = 2 * d.x - cx;
      const dz = 2 * d.z - cz;
      const distance = dx * dx + dz * dz;
      if (distance < bestDistance) {
        best = d;
        bestDistance = distance;
      }
    }
  }
  return best;
}

// the extractor already standing on the deposit, if any
function extractorOn(entities: EntitySet, deposit: Deposit): Entity | null {
  const rx = regionOfMetre(Math.floor(deposit.x));
  const rz = regionOfMetre(Math.floor(deposit.z));
  // an entity belongs to the region of its lowest corner
  const span = Math.ceil(MAX_FOOTPRINT / REGION_SIZE);
  for (let x = rx - span; x <= rx; x++) {
    for (let z = rz - span; z <= rz; z++) {
      for (const entity of entities.inRegion(regionKey(x, z))) {
        if (
          EXTRACTORS.has(entity.kind) &&
          entity.config.deposit === deposit.id
        ) {
          return entity;
        }
      }
    }
  }
  return null;
}

// does a generated object stand in the box? Its target cylinder
// (rules/reach.ts) against the box, open at the edges
function objectInBox(o: WorldObject, box: ReachBox): boolean {
  const t = objectTarget(o);
  if (t.maxY <= box.minY || t.minY >= box.maxY) return false;
  const nx = Math.max(box.minX, Math.min(t.x, box.maxX));
  const nz = Math.max(box.minZ, Math.min(t.z, box.maxZ));
  const dx = t.x - nx;
  const dz = t.z - nz;
  // inside the box, or nearer its edge than the radius
  if (dx === 0 && dz === 0) return true;
  return isqrt(dx * dx + dz * dz) < t.radius;
}

// does a body stand in the box? (#104)
export function bodyInBox(body: PlacementBody, box: ReachBox): boolean {
  const top = body.y + (body.crouched ? CROUCH_HEIGHT : HEIGHT);
  if (top <= box.minY || body.y >= box.maxY) return false;
  const nx = Math.max(box.minX, Math.min(body.x, box.maxX));
  const nz = Math.max(box.minZ, Math.min(body.z, box.maxZ));
  const dx = body.x - nx;
  const dz = body.z - nz;
  return dx * dx + dz * dz < RADIUS * RADIUS;
}

// is the object a loose stone or branch, collected rather than in the way?
function collectable(o: WorldObject): boolean {
  return o.kind === ObjectKind.stone || o.kind === ObjectKind.branch;
}

// what stands in the boxes a piece takes: checks 8 to 10, for one building
// or for every metre of a run (grid/drag.ts)
export function boxObstacle(
  boxes: readonly ReachBox[],
  world: PlacementWorld,
  entities: EntitySet,
  bodies: readonly PlacementBody[],
  occupied: () => boolean,
):
  | { ok: true; collected: WorldObject[] }
  | { ok: false; code: "build.blocked" | "build.occupied" | "build.player" } {
  const metres = (values: number[], pick: (...v: number[]) => number) =>
    floorDiv(pick(...values), UNIT);
  // 8. generated objects
  const collected: WorldObject[] = [];
  for (const [rx, rz] of regionsNear(
    metres(
      boxes.map((b) => b.minX),
      Math.min,
    ),
    metres(
      boxes.map((b) => b.minZ),
      Math.min,
    ),
    metres(
      boxes.map((b) => b.maxX),
      Math.max,
    ),
    metres(
      boxes.map((b) => b.maxZ),
      Math.max,
    ),
    OBJECT_MARGIN,
  )) {
    for (const o of world.objectsIn(rx, rz)) {
      if (entities.isHarvested(o.id)) continue;
      if (!boxes.some((box) => objectInBox(o, box))) continue;
      if (!collectable(o)) return { ok: false, code: "build.blocked" };
      collected.push(o);
    }
  }
  // 9. other entities
  if (occupied()) return { ok: false, code: "build.occupied" };
  // 10. players
  if (bodies.some((body) => boxes.some((box) => bodyInBox(body, box)))) {
    return { ok: false, code: "build.player" };
  }
  return { ok: true, collected };
}

export function placementVerdict(
  request: PlacementRequest,
  context: PlacementContext,
): Placement {
  const { kind, rotation } = request;
  const { world, entities } = context;
  const shape = BUILDING_SHAPES[kind];
  const height = request.height ?? shape.size[2];
  const size = footprint(shape, rotation, height);
  let cell: GridCell = { ...request.cell };
  let rise = 0;
  const refuse = (code: PlacementCode): Placement => ({
    ok: false,
    code,
    cell,
    rise,
  });

  // 1. what players place
  if (!buildingPlaceable(kind)) return refuse("build.notPlaceable");

  // 2. an extractor's deposit
  let deposit: Deposit | null = null;
  if (EXTRACTORS.has(kind)) {
    deposit = depositUnder(world, cell, size.width, size.depth);
    if (deposit === null) return refuse("build.deposit");
    cell = {
      x: Math.round(deposit.x - size.width / 2),
      y: cell.y,
      z: Math.round(deposit.z - size.depth / 2),
    };
  }

  // 3. within the world's radius
  if (!withinRadius(world.radius, cell.x, cell.z, size.width, size.depth)) {
    return refuse("build.bounds");
  }

  // 4. the ground
  const ground = groundUnder(world, cell.x, cell.z, size.width, size.depth);
  if (FREE_PIECES.has(kind)) {
    if ((cell.y + height) * ONE <= ground.min) return refuse("build.buried");
  } else if (!onTop(entities, cell, size.width, size.depth)) {
    if (ground.max - ground.min > GROUND_VARIATION) {
      cell = { ...cell, y: groundLevel(ground.min) };
      return refuse("build.slope");
    }
    cell = { ...cell, y: groundLevel(ground.min) };
    if (isRaised(kind)) {
      rise = groundRise(ground, cell.y);
      const above = Math.ceil(rise / UNIT); // cells it would reach into
      const top = { ...cell, y: cell.y + height };
      if (above > 0 && taken(entities, top, { ...size, height: above })) {
        rise = 0;
      }
    }
  }

  // 5. bedrock to the build ceiling
  if (cell.y < GRID_MIN_Y || cell.y + height > GRID_MAX_Y) {
    return refuse("build.bounds");
  }

  // 6. reach
  const box = footprintBox(kind, cell, rotation, height);
  box.maxY += rise;
  if (!boxWithinReach(context.eye, box, context.reach ?? BUILD_REACH)) {
    return refuse("build.reach");
  }

  // 7. one extractor per deposit
  if (deposit !== null && extractorOn(entities, deposit) !== null) {
    return refuse("build.depositTaken");
  }

  // 8. to 10. what stands there
  const candidate: Entity = {
    entityId: 0,
    kind,
    cell,
    rotation,
    height,
    teamId: 0,
    config: riseConfig(rise),
  };
  const obstacle = boxObstacle(
    [box],
    world,
    entities,
    context.bodies,
    () => entities.blocking(candidate) !== null,
  );
  if (!obstacle.ok) return refuse(obstacle.code);

  return { ok: true, cell, rise, collected: obstacle.collected, deposit };
}

// the grid level a piece put on the ground here stands at (the ghost aims
// at the terrain with it)
export function groundLevelUnder(
  world: PlacementWorld,
  kind: BuildingId,
  x: number,
  z: number,
  rotation: Rotation,
  height?: number,
): number {
  const size = footprint(BUILDING_SHAPES[kind], rotation, height);
  return groundLevel(groundUnder(world, x, z, size.width, size.depth).min);
}
