// Entities (spec section 12, #36, #167): every placed building, with its
// kind, cell, rotation, team and configuration; a belt run is one entity
// as well (grid/runs.ts), pipes and wires will be. The world server keeps who built each one (#36); clients never learn it (#108).
// EntitySet holds the entities one side knows, their occupancy and the
// generated objects that were harvested, and gives the physics what blocks
// beyond the generated world (#104, #205): buildings collide, harvested
// objects do not. Positions in colliders are Q16.16 metres, as generated
// colliders are.

import {
  BUILDING_IDS,
  BUILDING_SHAPES,
  type BuildingId,
  type ModelPoint,
  isBuildingId,
} from "../catalog/shapes";
import type { BoxCollider, Collider } from "../gen/colliders";
import { parseObjectId } from "../gen/objects";
import { regionKey } from "../gen/regions";
import { ONE } from "../math/fixed";
import type { PhysicsWorld, WorldOverlay } from "../physics/world";
import type { JsonValue } from "../protocol/control";
import { isPile } from "../rules/containers";
import { isDeathCrate } from "../rules/crates";
import { isGrownTree, isPlanted } from "../rules/saplings";
import type { Box } from "../terrain/caves";
import {
  GRID_MAX_Y,
  GRID_MIN_Y,
  type GridCell,
  REGION_SIZE,
  type Rotation,
  footprint,
  footprintCells,
  isRotation,
  isValidHeight,
  modelOrigin,
  regionOfCell,
  regionOfMetre,
  turnXZ,
} from "./cells";
import { Occupancy } from "./occupancy";
import {
  MAX_RUN_CELLS,
  RUN_TOP,
  isRunKind,
  runBoxes,
  runCells,
  runFootprint,
  runShape,
} from "./runs";

export type EntityConfig = { [key: string]: JsonValue };

// how far above its cell's bottom a ground pile, a death crate, a planted
// tree, a lantern or a railing (#258) stands, 1/256 m: they stand on the
// ground, not on the grid; under a sapling it may vary by 1 m (Stage 3
// Task 6)
export const MAX_RISE = 511;

// buildings raised to natural ground instead of sinking into it (#258);
// they occupy the cells they would have sunk to
const RAISED: ReadonlySet<BuildingId> = new Set(["lantern", "railing"]);

export function isRaised(kind: BuildingId): boolean {
  return RAISED.has(kind);
}

// the configuration of a building raised by this much, 1/256 m
export function riseConfig(rise: number): EntityConfig {
  return rise === 0 ? {} : { rise };
}

export interface Entity {
  entityId: number; // u32 per world, from 1
  kind: BuildingId;
  cell: GridCell; // the footprint's lowest corner after rotation
  rotation: Rotation;
  height: number; // cells: the shape's own, or as chosen (#60)
  teamId: number; // the team it was built for (#86)
  config: EntityConfig; // per kind: an extractor's deposit, a run's geometry
}

const UNITS_PER_METRE = 256; // as the wire's (physics/world.ts UNIT)

// the farthest a cell may lie from the world's centre: far beyond any
// world's radius, and inside regionKey's range
export const MAX_GRID_COORDINATE = 1 << 20;

// the widest footprint along x or z, any rotation, runs included
export const MAX_FOOTPRINT = Math.max(
  MAX_RUN_CELLS,
  ...BUILDING_IDS.map((id) =>
    Math.max(BUILDING_SHAPES[id].size[0], BUILDING_SHAPES[id].size[1]),
  ),
);

// what is wrong with an entity, or null: its kind, rotation, height (#60),
// cells within the grid, ids within u32; the configuration a plain object
export function entityProblem(entity: Entity): string | null {
  const { entityId, kind, cell, rotation, height, teamId, config } = entity;
  if (!Number.isInteger(entityId) || entityId < 1 || entityId > 0xffff_ffff) {
    return "entityId";
  }
  if (!isBuildingId(kind)) return "kind";
  if (!isRotation(rotation)) return "rotation";
  if (!isValidHeight(kind, height)) return "height";
  const inPlane = (v: number) =>
    Number.isInteger(v) && Math.abs(v) <= MAX_GRID_COORDINATE;
  if (!inPlane(cell.x) || !inPlane(cell.z)) return "cell";
  if (
    !Number.isInteger(cell.y) ||
    cell.y < GRID_MIN_Y ||
    cell.y + height > GRID_MAX_Y
  ) {
    return "cell";
  }
  if (!Number.isInteger(teamId) || teamId < 0 || teamId > 0xffff_ffff) {
    return "teamId";
  }
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    return "config";
  }
  if (isRunKind(kind)) {
    const run = runShape(config);
    if (run === null) return "config";
    if (cell.y + Math.abs(run.rise) + 1 > GRID_MAX_Y) return "cell";
  }
  return null;
}

// the region an entity belongs to: its cell's (regionKey)
export function entityRegion(entity: Entity): number {
  return regionOfCell(entity.cell);
}

export function entityCells(entity: Entity): GridCell[] {
  if (isRunKind(entity.kind)) return runCells(entity);
  return footprintCells(
    entity.kind,
    entity.cell,
    entity.rotation,
    entity.height,
  );
}

// a box in model space, metres (#51)
export interface ModelBox {
  min: ModelPoint;
  max: ModelPoint;
}

// steps of a ramp and of stairs, each exact in Q16.16 and low enough that
// a body walks up: its front edge, 0.3 m ahead, must not meet a step 0.5 m
// (STEP) above its feet, so a 45° staircase needs steps of 0.125 m
const RAMP_STEPS = 8; // 1 m over 4 m: 0.125 m high, 0.5 m deep
const STAIR_STEPS = 32; // 4 m over 4 m: 0.125 m high and deep

// slim pieces (Stage 3 Task 10, #254): they occupy their cells but block,
// and are aimed at, only where one sees them, in sixteenths of a metre,
// exact in Q16.16. Movement samples a body at points up to 0.21 m apart
// (physics/movement.ts bodyBlocked), so nothing upright here is thinner
// than 0.25 m: a thinner one could stand between two of them.
// a railing stands on the front edge of its strip (#255)
const RAILING_DEPTH = 0.25;
const LANTERN_HALF = 0.1875;
// a roof is a deck on beams along its four edges, its top level with its
// cells', so what stands on it does not float
const ROOF_DECK = 0.25;
const ROOF_BEAM = 0.25;

function roofBoxes(x1: number, height: number, z1: number): ModelBox[] {
  const under = height - ROOF_DECK;
  const inner = z1 - ROOF_BEAM;
  return [
    { min: [-x1, under, -z1], max: [x1, height, z1] },
    { min: [-x1, 0, -z1], max: [x1, under, -inner] },
    { min: [-x1, 0, inner], max: [x1, under, z1] },
    { min: [-x1, 0, -inner], max: [-x1 + ROOF_BEAM, under, inner] },
    { min: [x1 - ROOF_BEAM, 0, -inner], max: [x1, under, inner] },
  ];
}

// what a piece is made of, in model space: its footprint's box, or for
// ramps and stairs steps rising towards the front (+z), so bodies walk up
// them; a support ends where its belt runs, 0.5 m below its top (#216);
// railings, lanterns and roofs are slimmer than their cells (#254). What
// is drawn stays within these boxes (the frontend's render/entityModels.ts)
export function shapeBoxes(kind: BuildingId, height?: number): ModelBox[] {
  const shape = BUILDING_SHAPES[kind];
  const [width, depth] = shape.size;
  const h = height ?? shape.size[2];
  const [x0, x1] = [-width / 2, width / 2];
  const [z0, z1] = [-depth / 2, depth / 2];
  if (kind === "ramp" || kind === "stairs") {
    const steps = kind === "ramp" ? RAMP_STEPS : STAIR_STEPS;
    return Array.from({ length: steps }, (_, i) => ({
      min: [x0, 0, z0 + (depth * i) / steps] as ModelPoint,
      max: [x1, (h * (i + 1)) / steps, z0 + (depth * (i + 1)) / steps],
    }));
  }
  if (kind === "railing") {
    return [{ min: [x0, 0, z1 - RAILING_DEPTH], max: [x1, h, z1] }];
  }
  if (kind === "lantern") {
    const half = LANTERN_HALF;
    return [{ min: [-half, 0, -half], max: [half, h, half] }];
  }
  if (kind === "roof") return roofBoxes(x1, h, z1);
  const top = shape.carriesRun ? h - 1 + RUN_TOP : h;
  return [{ min: [x0, 0, z0], max: [x1, top, z1] }];
}

// the rise in a configuration, 1/256 m; 0 if it has none that counts
export function riseOf({ rise }: EntityConfig): number {
  return typeof rise === "number" &&
    Number.isInteger(rise) &&
    rise >= 0 &&
    rise <= MAX_RISE
    ? rise
    : 0;
}

// a pile lies on the ground; a sapling is what one aims at, a tree its
// trunk, to the top of its cells
const PILE_BOX = { half: 0.4, height: 0.4 };
const DEATH_CRATE_BOX = { half: 0.4, height: 0.7 }; // on the ground too (#146)
const SAPLING_BOX = { half: 0.25, height: 0.9 };
const TRUNK_HALF = 0.4; // as generated trees' (gen/colliders.ts)

// the same for an entity: the boxes of runs, piles and planted trees come
// from their configuration
export function entityBoxes(
  entity: Pick<Entity, "kind" | "height" | "config">,
): ModelBox[] {
  const { kind, height, config } = entity;
  if (isRunKind(kind)) {
    const run = runShape(config);
    return run === null ? [] : runBoxes(run);
  }
  const standing = (half: number, top: (rise: number) => number) => {
    const rise = riseOf(config) / UNITS_PER_METRE;
    const min: ModelPoint = [-half, rise, -half];
    return [{ min, max: [half, top(rise), half] as ModelPoint }];
  };
  if (isPile(entity)) {
    return standing(PILE_BOX.half, (rise) => rise + PILE_BOX.height);
  }
  if (isDeathCrate(entity)) {
    const { half, height: top } = DEATH_CRATE_BOX;
    return standing(half, (rise) => rise + top);
  }
  if (isPlanted(entity)) {
    return isGrownTree(entity)
      ? standing(TRUNK_HALF, () => height)
      : standing(SAPLING_BOX.half, (rise) => rise + SAPLING_BOX.height);
  }
  return shapeBoxes(kind, height);
}

// an entity's model origin in world metres: the bottom centre of its
// footprint, for a run of the whole run, for a lantern or railing on the
// ground it stands on (#258)
export function entityOrigin(
  entity: Pick<Entity, "kind" | "cell" | "rotation" | "config">,
): ModelPoint {
  const { kind, cell, rotation } = entity;
  if (!isRunKind(kind)) {
    const [x, y, z] = modelOrigin(kind, cell, rotation);
    const rise = isRaised(kind) ? riseOf(entity.config) : 0;
    return [x, y + rise / UNITS_PER_METRE, z];
  }
  const { width, depth } = runFootprint(entity);
  return [cell.x + width / 2, cell.y, cell.z + depth / 2];
}

// do bodies pass through it? Piles lie at players' feet, death crates
// where others may stand (Task 8), and a sapling does not block until it is
// a tree (Task 6)
export function isPassable(entity: Pick<Entity, "kind" | "config">): boolean {
  return (
    isPile(entity) ||
    isDeathCrate(entity) ||
    (isPlanted(entity) && !isGrownTree(entity))
  );
}

// the boxes that block bodies (#104): every Stage 3 piece but the passable
// ones; foundations, ramps, stairs, belts and machine tops are walked on
// like flat colliders. Wires (Stage 5) will have none.
export function entityColliders(entity: Entity): BoxCollider[] {
  return isPassable(entity) ? [] : entityBounds(entity);
}

// the boxes an entity fills, whether they block or not: what the crosshair
// meets and the reach is measured to (rules/reach.ts). The steps of a
// sloped belt may end between two units of Q16.16 and are rounded, the same
// on every machine.
export function entityBounds(entity: Entity): BoxCollider[] {
  const [ox, oy, oz] = entityOrigin(entity);
  const q = (metres: number) => Math.round(metres * ONE);
  return entityBoxes(entity).map(({ min, max }) => {
    const [ax, az] = turnXZ(min[0], min[2], entity.rotation);
    const [bx, bz] = turnXZ(max[0], max[2], entity.rotation);
    return {
      kind: "box",
      minX: q(ox + Math.min(ax, bx)),
      minY: q(oy + min[1]),
      minZ: q(oz + Math.min(az, bz)),
      maxX: q(ox + Math.max(ax, bx)),
      maxY: q(oy + max[1]),
      maxZ: q(oz + Math.max(az, bz)),
    };
  });
}

// the metres an entity covers on the ground: x and z, both ends included
function groundBox(entity: Entity): [number, number, number, number] {
  const size = isRunKind(entity.kind)
    ? runFootprint(entity)
    : footprint(BUILDING_SHAPES[entity.kind], entity.rotation, entity.height);
  const { x, z } = entity.cell;
  return [x, z, x + size.width, z + size.depth];
}

function byId(a: Entity, b: Entity): number {
  return a.entityId - b.entityId;
}

// the region of a harvested object: the generation region in its id
function objectRegion(objectId: string): number | null {
  const parts = parseObjectId(objectId);
  return parts === null ? null : regionKey(parts.rx, parts.rz);
}

// how far a generated object's colliders reach beyond its region: a rock
// formation's radius at the largest scale, with room to spare
const OBJECT_REACH = 8;

export class EntitySet implements WorldOverlay {
  readonly occupancy = new Occupancy();
  private readonly entities = new Map<number, Entity>();
  private readonly regions = new Map<number, Set<number>>();
  private readonly colliders = new Map<number, BoxCollider[]>();
  private readonly harvestedIds = new Set<string>();
  private readonly harvestedRegions = new Map<number, Set<string>>();
  private readonly worlds = new Set<PhysicsWorld>();

  // the physics this set adds buildings to and takes harvested objects
  // from; its collider cache follows every change
  attach(world: PhysicsWorld): void {
    world.setOverlay(this);
    this.worlds.add(world);
  }

  // the physics no longer sees this set
  detach(world: PhysicsWorld): void {
    if (!this.worlds.delete(world)) return;
    world.setOverlay(null);
  }

  get size(): number {
    return this.entities.size;
  }

  get(entityId: number): Entity | undefined {
    return this.entities.get(entityId);
  }

  values(): IterableIterator<Entity> {
    return this.entities.values();
  }

  // the entities of a region (entityRegion), by id
  inRegion(key: number): Entity[] {
    const ids = this.regions.get(key);
    if (ids === undefined) return [];
    return [...ids]
      .map((id) => this.entities.get(id))
      .filter((entity): entity is Entity => entity !== undefined)
      .sort(byId);
  }

  // the entity in the way of placing this one, or null; the entity itself
  // (same id) is not in its own way
  blocking(entity: Entity): number | null {
    for (const cell of entityCells(entity)) {
      const found = this.occupancy.at(cell.x, cell.y, cell.z);
      if (found !== null && found !== entity.entityId) return found;
    }
    return null;
  }

  // false, and nothing changed, if the id is taken or a cell occupied
  add(entity: Entity): boolean {
    if (this.entities.has(entity.entityId)) return false;
    if (!this.occupancy.add(entity.entityId, entityCells(entity))) return false;
    this.insert(entity);
    return true;
  }

  // the entity removed, or null if there was none
  remove(entityId: number): Entity | null {
    const entity = this.entities.get(entityId);
    if (entity === undefined) return null;
    this.occupancy.remove(entityId, entityCells(entity));
    this.entities.delete(entityId);
    this.colliders.delete(entityId);
    const key = entityRegion(entity);
    const ids = this.regions.get(key);
    ids?.delete(entityId);
    if (ids?.size === 0) this.regions.delete(key);
    this.changed(...groundBox(entity));
    return entity;
  }

  // replaces the entity of the same id (a new configuration, team, or
  // place); false, and nothing changed, if there is none or the new cells
  // are taken by another
  replace(entity: Entity): boolean {
    const old = this.entities.get(entity.entityId);
    if (old === undefined || this.blocking(entity) !== null) return false;
    this.remove(old.entityId);
    if (!this.add(entity)) {
      this.add(old); // cannot happen: the cells were checked
      return false;
    }
    return true;
  }

  // drops a region's entities and harvested objects (a client that stops
  // subscribing to it)
  clearRegion(key: number): void {
    for (const entity of this.inRegion(key)) this.remove(entity.entityId);
    const harvested = this.harvestedRegions.get(key);
    if (harvested === undefined) return;
    this.harvestedRegions.delete(key);
    for (const id of harvested) this.harvestedIds.delete(id);
    this.changedRegion(key);
  }

  // marks a generated object harvested (#20, #205); false if it already
  // was, or the id names no generated object
  harvest(objectId: string): boolean {
    const key = objectRegion(objectId);
    if (key === null || this.harvestedIds.has(objectId)) return false;
    this.harvestedIds.add(objectId);
    let ids = this.harvestedRegions.get(key);
    if (ids === undefined) {
      ids = new Set();
      this.harvestedRegions.set(key, ids);
    }
    ids.add(objectId);
    this.changedRegion(key);
    return true;
  }

  isHarvested(objectId: string): boolean {
    return this.harvestedIds.has(objectId);
  }

  // the harvested objects of a generation region, sorted
  harvestedIn(key: number): string[] {
    return [...(this.harvestedRegions.get(key) ?? [])].sort();
  }

  get harvestedCount(): number {
    return this.harvestedIds.size;
  }

  // --- WorldOverlay ----------------------------------------------------------

  harvested(objectId: string): boolean {
    return this.harvestedIds.has(objectId);
  }

  // the colliders of entities that overlap a box of metres
  collidersIn(box: Box): Collider[] {
    const out: Collider[] = [];
    const overlaps = (c: BoxCollider) =>
      c.minX <= (box.maxX + 1) * ONE &&
      c.maxX >= box.minX * ONE &&
      c.minY <= (box.maxY + 1) * ONE &&
      c.maxY >= box.minY * ONE &&
      c.minZ <= (box.maxZ + 1) * ONE &&
      c.maxZ >= box.minZ * ONE;
    // entities belong to the region of their lowest corner
    for (
      let rx = regionOfMetre(box.minX - MAX_FOOTPRINT);
      rx <= regionOfMetre(box.maxX);
      rx++
    ) {
      for (
        let rz = regionOfMetre(box.minZ - MAX_FOOTPRINT);
        rz <= regionOfMetre(box.maxZ);
        rz++
      ) {
        const ids = this.regions.get(regionKey(rx, rz));
        if (ids === undefined) continue;
        for (const id of ids) {
          for (const c of this.collidersOf(id)) if (overlaps(c)) out.push(c);
        }
      }
    }
    return out;
  }

  private collidersOf(entityId: number): BoxCollider[] {
    let found = this.colliders.get(entityId);
    if (found === undefined) {
      const entity = this.entities.get(entityId);
      found = entity === undefined ? [] : entityColliders(entity);
      this.colliders.set(entityId, found);
    }
    return found;
  }

  private insert(entity: Entity): void {
    this.entities.set(entity.entityId, entity);
    const key = entityRegion(entity);
    let ids = this.regions.get(key);
    if (ids === undefined) {
      ids = new Set();
      this.regions.set(key, ids);
    }
    ids.add(entity.entityId);
    this.changed(...groundBox(entity));
  }

  private changedRegion(key: number): void {
    const rx = Math.floor(key / 65_536) - 32_768;
    const rz = (key % 65_536) - 32_768;
    this.changed(
      rx * REGION_SIZE - OBJECT_REACH,
      rz * REGION_SIZE - OBJECT_REACH,
      (rx + 1) * REGION_SIZE + OBJECT_REACH,
      (rz + 1) * REGION_SIZE + OBJECT_REACH,
    );
  }

  private changed(
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
  ): void {
    for (const world of this.worlds) world.invalidate(minX, minZ, maxX, maxZ);
  }
}
