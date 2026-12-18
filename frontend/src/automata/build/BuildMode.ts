// The build mode (Stage 3 Task 4, #113): the building chosen in the build
// menu, its rotation and the ghost, the see-through copy that shows where
// it would stand. Every other frame the ray from the eyes finds the ground
// or a building within reach (24 m): the footprint is centred on the point
// it meets, on top of the building or at the grid level of the ground under
// its lowest corner, and core's placementVerdict, the one the server runs,
// says whether it may stand there and why not. The team's tier and the
// inventory are checked too; limits only the server knows. The left button
// sends Build{place} for a valid ghost, R turns it, and the server answers;
// its refusal goes to onRefused. The ray meets the surface, not cave floors,
// as placement does in Stage 3 (2026-12-18 Task 4 entry).

import {
  type BuildingId,
  type EntitySet,
  type GridCell,
  type Inventory,
  type ItemAmount,
  MAX_FOOTPRINT,
  ONE,
  type PlaceFields,
  type PlacementBody,
  type PlacementCode,
  type PlacementWorld,
  type Rotation,
  UNIT,
  type WorldObject,
  BUILD_REACH,
  BUILDING_SHAPES,
  addAll,
  buildingTier,
  canPay,
  cloneInventory,
  entityBox,
  footprint,
  groundLevelUnder,
  pickUpYield,
  placeCost,
  placementVerdict,
  regionKey,
  regionsWithin,
  takeItems,
} from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import { type Vec3, rayBox } from "../input/interaction";

// metres
export const BUILD_RANGE = BUILD_REACH / UNIT;
const STEP = 0.25; // metres along the ray

export type GhostCode = PlacementCode | "build.locked" | "build.cost";

export interface Ghost {
  kind: BuildingId;
  rotation: Rotation;
  height: number;
  cell: GridCell; // where it would stand
  code: GhostCode | "ok";
  cost: ItemAmount[];
  lost: number; // stones and branches that would not fit (#99)
}

// what update() needs, all of it the client's own copy
export interface BuildInput {
  eye: Vec3; // metres
  dir: Vec3; // a unit vector
  world: PlacementWorld;
  entities: EntitySet;
  bodies: readonly PlacementBody[]; // 1/256 m, the player's own too
  inventory: Inventory;
  tier: number; // the team's
}

export type PlaceRequest = (fields: PlaceFields) => Promise<AnswerCode>;

// where the ray first meets the ground (the surface's height field) or a
// building within range: the point in metres and, for a building's top,
// the level to stand on; null if it meets nothing
export function aimPoint(
  eye: Vec3,
  dir: Vec3,
  world: PlacementWorld,
  entities: EntitySet,
  range = BUILD_RANGE,
): { x: number; y: number; z: number; level: number | null } | null {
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
  let hit: { d: number; top: number; level: number } | null = null;
  for (const [rx, rz] of regionsWithin(
    eye[0],
    eye[2],
    range + MAX_FOOTPRINT,
  )) {
    for (const entity of entities.inRegion(regionKey(rx, rz))) {
      const box = entityBox(entity);
      const d = rayBox(eye, dir, box);
      if (d === null || d > range || (hit !== null && d >= hit.d)) continue;
      hit = { d, top: box.maxY / UNIT, level: entity.cell.y };
    }
  }
  if (hit !== null && (ground === null || hit.d < ground)) {
    const y = eye[1] + dir[1] * hit.d;
    // on its top: stand on it; on a side: beside it, on its level
    const onTop = y >= hit.top - 0.05;
    const back = onTop ? hit.d : Math.max(0, hit.d - 0.05);
    return {
      x: eye[0] + dir[0] * back,
      y,
      z: eye[2] + dir[2] * back,
      level: onTop ? Math.round(hit.top) : hit.level,
    };
  }
  if (ground === null) return null;
  return {
    x: eye[0] + dir[0] * ground,
    y: eye[1] + dir[1] * ground,
    z: eye[2] + dir[2] * ground,
    level: null,
  };
}

// the stones and branches in the way that would not fit after paying
export function lostItems(
  inventory: Inventory,
  cost: readonly ItemAmount[],
  collected: readonly WorldObject[],
): number {
  const after = cloneInventory(inventory);
  for (const { item, count } of cost) takeItems(after, item, count);
  const items = collected.flatMap((o) => {
    const amount = pickUpYield(o);
    return amount === null ? [] : [amount];
  });
  return addAll(after, items).reduce((sum, { count }) => sum + count, 0);
}

// the ghost for a kind and rotation, aimed with the input
export function ghostFor(
  kind: BuildingId,
  rotation: Rotation,
  input: BuildInput,
): Ghost | null {
  const point = aimPoint(input.eye, input.dir, input.world, input.entities);
  if (point === null) return null;
  const height = BUILDING_SHAPES[kind].size[2];
  const size = footprint(BUILDING_SHAPES[kind], rotation);
  const x = Math.round(point.x - size.width / 2);
  const z = Math.round(point.z - size.depth / 2);
  const y =
    point.level ?? groundLevelUnder(input.world, kind, x, z, rotation, height);
  const cost = placeCost(kind, height);
  const verdict = placementVerdict(
    { kind, cell: { x, y, z }, rotation, height },
    {
      world: input.world,
      entities: input.entities,
      eye: {
        x: Math.round(input.eye[0] * UNIT),
        y: Math.round(input.eye[1] * UNIT),
        z: Math.round(input.eye[2] * UNIT),
      },
      bodies: input.bodies,
    },
  );
  const tier = buildingTier(kind);
  const code: Ghost["code"] = !verdict.ok
    ? verdict.code
    : tier === null || tier > input.tier
      ? "build.locked"
      : !canPay(input.inventory, cost)
        ? "build.cost"
        : "ok";
  return {
    kind,
    rotation,
    height,
    cell: verdict.cell,
    code,
    cost,
    lost:
      verdict.ok && code === "ok"
        ? lostItems(input.inventory, cost, verdict.collected)
        : 0,
  };
}

function sameGhost(a: Ghost | null, b: Ghost | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.kind === b.kind &&
    a.rotation === b.rotation &&
    a.cell.x === b.cell.x &&
    a.cell.y === b.cell.y &&
    a.cell.z === b.cell.z &&
    a.code === b.code &&
    a.lost === b.lost
  );
}

export class BuildMode {
  private chosen: BuildingId | null = null;
  private turned: Rotation = 0;
  private current: Ghost | null = null;
  // grows when the choice or the ghost changes, for React and the layer
  version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly send: PlaceRequest,
    private readonly onRefused: (code: AnswerCode) => void,
  ) {}

  get kind(): BuildingId | null {
    return this.chosen;
  }

  get rotation(): Rotation {
    return this.turned;
  }

  get ghost(): Ghost | null {
    return this.current;
  }

  // a building from the menu, or null to stop building
  select(kind: BuildingId | null): void {
    if (kind === this.chosen) return;
    this.chosen = kind;
    this.current = null;
    this.emit();
  }

  // R: a quarter turn clockwise seen from above
  rotate(): void {
    if (this.chosen === null) return;
    this.turned = ((this.turned + 1) % 4) as Rotation;
    this.emit();
  }

  // the ghost of this frame
  update(input: BuildInput | null): void {
    const next =
      this.chosen === null || input === null
        ? null
        : ghostFor(this.chosen, this.turned, input);
    if (sameGhost(next, this.current)) return;
    this.current = next;
    this.emit();
  }

  // the left button: places a valid ghost; for an invalid one the hint
  // already shows the reason
  place(): void {
    const ghost = this.current;
    if (ghost === null || ghost.code !== "ok") return;
    void this.send({
      kind: ghost.kind,
      ...ghost.cell,
      rotation: ghost.rotation,
    }).then((code) => {
      if (code !== "ok") this.onRefused(code);
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
