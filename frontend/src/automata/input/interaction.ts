// Aiming and interacting (Stage 3 Task 3, #113): what the crosshair points
// at within reach (a generated object, a deposit or a building), and what
// the keys do with it. E picks up a loose stone or branch and opens the
// team's workbench; the held left button fells, mines and gathers: it sends
// Gather start for the target under the crosshair, start again when the
// aim moves to another target (the server drops the progress), and stop
// when the aim leaves every target or the button is released. The shapes
// are core's (rules/reach.ts), so what the client aims at within reach is
// what the server reaches. Terrain does not hide a target yet: the reach is
// short, and rock between the eyes and a target is rare. Task 4 adds E on a
// dismantle crate, which takes its items, and the remove key (X), which
// removes the building under the crosshair; the server decides whether the
// player may (protection, #24). On a belt (Task 5, #238) a tap removes the
// metre under the crosshair and holding the key the whole stretch. Task 6
// adds E on chests, which opens them, and on ground piles, which takes
// their items as from a crate; a planted tree is felled like any other.

import {
  type Deposit,
  type Entity,
  type EntitySet,
  type GatherOp,
  INTERACT_REACH,
  MAX_FOOTPRINT,
  ONE,
  REGION_SIZE,
  type ReachBox,
  type ReachCylinder,
  UNIT,
  type WorldObject,
  containerType,
  depositTarget,
  entityBox,
  entityColliders,
  isGrownTree,
  isPickUpKind,
  isRunKind,
  objectTarget,
  plantedId,
  regionKey,
  regionWithin,
  regionsWithin,
  runMetreAt,
  runShape,
} from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import type { RegionData } from "../workers/messages";

export type Vec3 = readonly [number, number, number];

export type AimTarget =
  | { kind: "object"; object: WorldObject; distance: number }
  | { kind: "deposit"; deposit: Deposit; distance: number }
  // metre: of a belt, counted along its flow
  | {
      kind: "entity";
      entity: Entity;
      metre?: number | null;
      distance: number;
    };

// metres
export const REACH = INTERACT_REACH / UNIT;
// how long the remove key is held for a belt's whole stretch
export const REMOVE_HOLD_MS = 400;

// the ray's entry into an upright cylinder (1/256 m), metres along the
// ray from the origin (metres), or null if it misses
export function rayCylinder(
  origin: Vec3,
  dir: Vec3,
  c: ReachCylinder,
): number | null {
  const cx = c.x / UNIT;
  const cz = c.z / UNIT;
  const r = c.radius / UNIT;
  let near = 0;
  let far = Infinity;
  // between the bottom and the top
  const y0 = c.minY / UNIT;
  const y1 = c.maxY / UNIT;
  if (Math.abs(dir[1]) < 1e-9) {
    if (origin[1] < y0 || origin[1] > y1) return null;
  } else {
    const a = (y0 - origin[1]) / dir[1];
    const b = (y1 - origin[1]) / dir[1];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  // inside the circle
  const ox = origin[0] - cx;
  const oz = origin[2] - cz;
  const qa = dir[0] * dir[0] + dir[2] * dir[2];
  const qb = 2 * (ox * dir[0] + oz * dir[2]);
  const qc = ox * ox + oz * oz - r * r;
  if (qa < 1e-12) {
    if (qc > 0) return null;
  } else {
    const disc = qb * qb - 4 * qa * qc;
    if (disc < 0) return null;
    const root = Math.sqrt(disc);
    near = Math.max(near, (-qb - root) / (2 * qa));
    far = Math.min(far, (-qb + root) / (2 * qa));
  }
  return near <= far ? near : null;
}

// the ray's entry into a box (1/256 m), metres, or null
export function rayBox(origin: Vec3, dir: Vec3, box: ReachBox): number | null {
  let near = 0;
  let far = Infinity;
  const axes: [number, number, number][] = [
    [box.minX, box.maxX, 0],
    [box.minY, box.maxY, 1],
    [box.minZ, box.maxZ, 2],
  ];
  for (const [min, max, axis] of axes) {
    const lo = min / UNIT;
    const hi = max / UNIT;
    if (Math.abs(dir[axis]) < 1e-9) {
      if (origin[axis] < lo || origin[axis] > hi) return null;
      continue;
    }
    const a = (lo - origin[axis]) / dir[axis];
    const b = (hi - origin[axis]) / dir[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return null;
  }
  return near;
}

// where the ray meets an entity: a building's box, or a belt itself, whose
// box around a slope is mostly empty, with the metre met
export function rayEntity(
  origin: Vec3,
  dir: Vec3,
  entity: Entity,
): { distance: number; metre: number | null } | null {
  const outer = rayBox(origin, dir, entityBox(entity));
  if (outer === null) return null;
  const shape = isRunKind(entity.kind) ? runShape(entity.config) : null;
  if (shape === null) return { distance: outer, metre: null };
  const q = ONE / UNIT;
  let near: number | null = null;
  for (const c of entityColliders(entity)) {
    const distance = rayBox(origin, dir, {
      minX: c.minX / q,
      minY: c.minY / q,
      minZ: c.minZ / q,
      maxX: c.maxX / q,
      maxY: c.maxY / q,
      maxZ: c.maxZ / q,
    });
    if (distance !== null && (near === null || distance < near)) {
      near = distance;
    }
  }
  if (near === null) return null;
  // a little inside, so a hit on an end face counts to its metre
  const inside = near + 0.01;
  const metre = runMetreAt(entity, {
    x: Math.floor(origin[0] + dir[0] * inside),
    z: Math.floor(origin[2] + dir[2] * inside),
  });
  return { distance: near, metre: metre ?? shape.from };
}

// the nearest object, deposit or building the ray from the eyes (metres,
// a unit direction) meets within reach; harvested objects are gone. A
// building the ray meets beats a deposit nearer along it: extractors and
// dismantle crates stand inside a deposit's reach cylinder (Task 4).
export function aimAt(
  eye: Vec3,
  dir: Vec3,
  regions: Iterable<RegionData>,
  entities: EntitySet,
  reach: number = REACH,
): AimTarget | null {
  let best: AimTarget | null = null;
  let building: AimTarget | null = null;
  const consider = (
    distance: number | null,
    make: (d: number) => AimTarget,
  ) => {
    if (distance === null || distance > reach) return;
    if (best === null || distance < best.distance) best = make(distance);
  };
  for (const region of regions) {
    // objects lie in their region, wall formations up to a region beyond
    if (
      !regionWithin(region.rx, region.rz, eye[0], eye[2], reach + REGION_SIZE)
    ) {
      continue;
    }
    for (const object of region.objects) {
      if (entities.isHarvested(object.id)) continue;
      consider(rayCylinder(eye, dir, objectTarget(object)), (distance) => ({
        kind: "object",
        object,
        distance,
      }));
    }
    for (const deposit of region.deposits) {
      consider(rayCylinder(eye, dir, depositTarget(deposit)), (distance) => ({
        kind: "deposit",
        deposit,
        distance,
      }));
    }
  }
  // buildings belong to the region of their lowest corner
  for (const [rx, rz] of regionsWithin(eye[0], eye[2], reach + MAX_FOOTPRINT)) {
    for (const entity of entities.inRegion(regionKey(rx, rz))) {
      const met = rayEntity(eye, dir, entity);
      if (met === null || met.distance > reach) continue;
      if (building === null || met.distance < building.distance) {
        building = { kind: "entity", entity, ...met };
      }
    }
  }
  // set in consider(), which the type checker does not follow
  const found = best as AimTarget | null;
  if (building === null) return found;
  if (found === null || found.kind === "deposit") return building;
  return building.distance < found.distance ? building : found;
}

// the id the held button gathers on: trees, planted ones too, formations
// and deposits
export function heldTargetId(aim: AimTarget | null): string | null {
  if (aim === null) return null;
  if (aim.kind === "deposit") return aim.deposit.id;
  if (aim.kind === "object" && !isPickUpKind(aim.object.kind)) {
    return aim.object.id;
  }
  if (aim.kind === "entity" && isGrownTree(aim.entity)) {
    return plantedId(aim.entity.entityId);
  }
  return null;
}

function aimId(aim: AimTarget | null): string | null {
  if (aim === null) return null;
  if (aim.kind === "entity") return `entity:${aim.entity.entityId}`;
  return aim.kind === "deposit" ? aim.deposit.id : aim.object.id;
}

// what E and the held button do with the aim; the server answers, a
// refusal goes to onRefused
export class Interaction {
  private current: AimTarget | null = null;
  private holding = false;
  private started: string | null = null; // the target the last start named
  // the belt's metre the remove key went down on, until it is held long
  // enough or comes up
  private cut: { entity: Entity; metre: number; timer: number } | null = null;
  // grows when the aim moves to another target, for React
  version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly send: (op: GatherOp) => Promise<AnswerCode>,
    private readonly onRefused: (code: AnswerCode) => void,
    // E on a workbench (the caller checks the team)
    private readonly onWorkbench: (entity: Entity) => void,
    // E on a crate, and the remove key on any building (Task 4); E on a
    // pile takes too, and on a chest opens it (Task 6)
    private readonly onEntity: {
      open: (entity: Entity) => void;
      take: (entity: Entity) => void;
      // with a metre, only that metre of a belt (Task 5)
      remove: (entity: Entity, metre?: number) => void;
    } = { open: () => {}, take: () => {}, remove: () => {} },
  ) {}

  get aim(): AimTarget | null {
    return this.current;
  }

  // the aim of this frame
  update(aim: AimTarget | null): void {
    // an entity that changed (a sapling grown, a pile's items) is a new one
    const changed =
      aimId(aim) !== aimId(this.current) ||
      (aim?.kind === "entity" ? aim.entity : null) !==
        (this.current?.kind === "entity" ? this.current.entity : null);
    this.current = aim;
    if (changed) {
      this.version++;
      for (const listener of this.listeners) listener();
    }
    if (this.holding) this.follow();
  }

  // E: pick up a stone or branch, open a workbench or a chest, take from a
  // pile or crate
  interact(): void {
    const aim = this.current;
    if (aim === null) return;
    if (aim.kind === "object" && isPickUpKind(aim.object.kind)) {
      this.request({ op: "pickUp", target: aim.object.id });
    } else if (aim.kind === "entity" && aim.entity.kind === "workbench") {
      this.onWorkbench(aim.entity);
    } else if (aim.kind === "entity") {
      const type = containerType(aim.entity.kind);
      if (type === "chest") this.onEntity.open(aim.entity);
      else if (type !== null) this.onEntity.take(aim.entity);
    }
  }

  // the remove key went down: the building under the crosshair, by default
  // within reach; the world view aims within the build reach (24 m)
  // instead. A belt waits for the key to come up or to be held (#238).
  remove(aim: AimTarget | null = this.current): void {
    if (aim?.kind !== "entity") return;
    const { entity, metre } = aim;
    if (!isRunKind(entity.kind) || typeof metre !== "number") {
      this.onEntity.remove(entity);
      return;
    }
    this.removeCancel();
    const timer = window.setTimeout(() => {
      this.cut = null;
      this.onEntity.remove(entity);
    }, REMOVE_HOLD_MS);
    this.cut = { entity, metre, timer };
  }

  // the remove key came up: a tap on a belt takes one metre
  removeUp(): void {
    const { cut } = this;
    if (cut === null) return;
    this.removeCancel();
    this.onEntity.remove(cut.entity, cut.metre);
  }

  // the mouse was freed while the key was down
  removeCancel(): void {
    if (this.cut === null) return;
    window.clearTimeout(this.cut.timer);
    this.cut = null;
  }

  // the gathering button went down
  press(): void {
    this.holding = true;
    this.follow();
  }

  // the button went up, or the mouse was freed
  release(): void {
    this.holding = false;
    if (this.started === null) return;
    this.started = null;
    this.request({ op: "stop" });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private follow(): void {
    const id = heldTargetId(this.current);
    if (id === this.started) return;
    if (id === null) {
      // the aim left the target while the button stays down
      this.started = null;
      this.request({ op: "stop" });
      return;
    }
    this.started = id;
    this.request({ op: "start", target: id });
  }

  private request(op: GatherOp): void {
    void this.send(op).then((code) => {
      if (code !== "ok") this.onRefused(code);
    });
  }
}
