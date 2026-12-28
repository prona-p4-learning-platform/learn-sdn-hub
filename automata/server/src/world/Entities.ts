import {
  type BuildingId,
  type Entity,
  type EntityConfig,
  EntitySet,
  type GridCell,
  type PhysicsWorld,
  type RegionSnapshot,
  type Rotation,
  type Slots,
  BUILDING_SHAPES,
  containerType,
  entityProblem,
  entityRegion,
  hasGrown,
  isBuildingId,
  isGrownTree,
  isPlanted,
  parseObjectId,
  regionCoords,
  regionKey,
  splitRegionSnapshot,
} from "@learn-sdn-hub/automata-core";

import type { EntityRecord, WorldObjectRecord } from "../store/Store";
import {
  type Contents,
  contentsFromRecord,
  contentsToRecord,
  newContents,
} from "./Containers";

// A loaded world's entities on the server (Stage 3 Task 2): every placed
// entity with who built it and when (#36), the generated objects that were
// harvested (#20, #205), their occupancy and colliders (core's EntitySet,
// attached to the world's physics, so the movement check sees them), and
// the records the store keeps of them. A world's entities load with the
// world, not region by region: Stage 4's simulation ticks every machine of
// a loaded world whether a player is near or not (spec section 13), so a
// region could never unload while its world runs; regions are what
// clients subscribe to and the store indexes (2026-12-18 Task 2 entry).
// Ground piles, crates and planted saplings are entities as well (Task 6),
// so they take cells, count towards the limits and reach the clients like
// buildings. What a container holds is kept beside its entity, and a
// sapling's planting time is when it was placed.

export interface PlaceInput {
  kind: BuildingId;
  cell: GridCell;
  rotation: Rotation;
  height?: number; // the shape's own if left out
  teamId: number;
  builder: string; // platform user id (#36)
  config?: EntityConfig;
  slots?: Slots; // a container's; empty if left out
}

interface Placed {
  builder: string;
  placedAt: Date;
}

// a stored record as an entity, or null if this catalogue cannot read it
function fromRecord(record: EntityRecord): Entity | null {
  if (!isBuildingId(record.kind)) return null;
  const entity: Entity = {
    entityId: record.entityId,
    kind: record.kind,
    cell: { x: record.x, y: record.y, z: record.z },
    rotation: record.rotation as Rotation,
    height: record.height,
    teamId: record.teamId,
    config: record.config,
  };
  return entityProblem(entity) === null ? entity : null;
}

export class Entities {
  readonly set = new EntitySet();
  private readonly placed = new Map<number, Placed>();
  private readonly harvestedAt = new Map<string, Date>();
  // formations mined in part (Task 3): the items taken, and when
  private readonly mined = new Map<string, { count: number; at: Date }>();
  private nextId = 1;
  // entities per builder and per team, for the building limits (Task 4,
  // #87): every entity counts, dismantle crates too
  private readonly byBuilder = new Map<string, number>();
  private readonly byTeam = new Map<number, number>();
  private readonly contents = new Map<number, Contents>(); // Task 6
  // saplings that have not grown yet and when they were planted, oldest
  // first, since all take the same time (#41)
  private readonly growing = new Map<number, number>();
  // stacks in containers that this catalogue cannot read, left out
  readonly droppedStacks: number;

  // loads the stored records; unreadable or overlapping ones are left out
  // (and left in the store, for a later catalogue), counted in skipped
  readonly skipped: number;

  constructor(
    private readonly worldId: string,
    physics: PhysicsWorld,
    entities: readonly EntityRecord[] = [],
    objects: readonly WorldObjectRecord[] = [],
  ) {
    this.set.attach(physics);
    let skipped = 0;
    let dropped = 0;
    for (const record of [...entities].sort(
      (a, b) => a.entityId - b.entityId,
    )) {
      // ids are never given twice, also those of records left out
      this.nextId = Math.max(this.nextId, record.entityId + 1);
      const entity = fromRecord(record);
      if (entity === null || !this.set.add(entity)) {
        skipped++;
        continue;
      }
      this.placed.set(entity.entityId, {
        builder: record.builder,
        placedAt: record.placedAt,
      });
      this.count(record.builder, entity.teamId, 1);
      if (containerType(entity.kind) !== null) {
        const { dropped: unread, ...contents } = contentsFromRecord(
          record,
          entity.kind,
        );
        this.contents.set(entity.entityId, contents);
        dropped += unread;
      }
    }
    const saplings = [...this.set.values()]
      .filter((entity) => isPlanted(entity) && !isGrownTree(entity))
      .map(({ entityId }): [number, number] => [
        entityId,
        this.placed.get(entityId)?.placedAt.getTime() ?? 0,
      ])
      .sort((a, b) => a[1] - b[1]);
    for (const [entityId, plantedAt] of saplings) {
      this.growing.set(entityId, plantedAt);
    }
    for (const record of objects) {
      if (record.state === "harvested" && this.set.harvest(record.objectId)) {
        this.harvestedAt.set(record.objectId, record.changedAt);
        this.mined.delete(record.objectId);
      } else if (
        record.state === "mined" &&
        !this.set.isHarvested(record.objectId) &&
        parseObjectId(record.objectId) !== null &&
        Number.isInteger(record.mined) &&
        (record.mined ?? 0) > 0
      ) {
        this.mined.set(record.objectId, {
          count: record.mined ?? 0,
          at: record.changedAt,
        });
      }
    }
    this.skipped = skipped;
    this.droppedStacks = dropped;
  }

  get(entityId: number): Entity | undefined {
    return this.set.get(entityId);
  }

  get size(): number {
    return this.set.size;
  }

  // the entities a user built in this world
  builtBy(userId: string): number {
    return this.byBuilder.get(userId) ?? 0;
  }

  // the entities of a team
  ofTeam(teamId: number): number {
    return this.byTeam.get(teamId) ?? 0;
  }

  // the new entity, or null if a cell is taken or no id is left
  place(input: PlaceInput, now: Date): Entity | null {
    if (this.nextId > 0xffff_ffff) return null;
    const entity: Entity = {
      entityId: this.nextId,
      kind: input.kind,
      cell: { ...input.cell },
      rotation: input.rotation,
      height: input.height ?? BUILDING_SHAPES[input.kind].size[2],
      teamId: input.teamId,
      config: input.config ?? {},
    };
    if (entityProblem(entity) !== null || !this.set.add(entity)) return null;
    this.nextId++;
    this.placed.set(entity.entityId, { builder: input.builder, placedAt: now });
    this.count(input.builder, entity.teamId, 1);
    if (containerType(entity.kind) !== null) {
      this.contents.set(entity.entityId, newContents(entity.kind, input.slots));
    }
    if (isPlanted(entity) && !isGrownTree(entity)) {
      this.growing.set(entity.entityId, now.getTime());
    }
    return entity;
  }

  remove(entityId: number): Entity | null {
    const entity = this.set.remove(entityId);
    if (entity === null) return null;
    const builder = this.placed.get(entityId)?.builder;
    if (builder !== undefined) this.count(builder, entity.teamId, -1);
    this.placed.delete(entityId);
    this.contents.delete(entityId);
    this.growing.delete(entityId);
    return entity;
  }

  // what a container holds, to change in place; null for other entities
  contentsOf(entityId: number): Contents | null {
    return this.contents.get(entityId) ?? null;
  }

  // the saplings that are due to become trees, oldest first (#41)
  dueSaplings(now: number): Entity[] {
    const due: Entity[] = [];
    for (const [entityId, plantedAt] of this.growing) {
      if (!hasGrown(plantedAt, now)) break;
      const entity = this.set.get(entityId);
      if (entity !== undefined) due.push(entity);
    }
    return due;
  }

  // the old entity, or null if there is none or the new one does not fit
  replace(entity: Entity): Entity | null {
    const old = this.set.get(entity.entityId);
    if (old === undefined || entityProblem(entity) !== null) return null;
    if (!this.set.replace(entity)) return null;
    if (isGrownTree(entity)) this.growing.delete(entity.entityId);
    if (old.teamId !== entity.teamId) {
      this.byTeam.set(old.teamId, (this.byTeam.get(old.teamId) ?? 1) - 1);
      this.byTeam.set(entity.teamId, (this.byTeam.get(entity.teamId) ?? 0) + 1);
    }
    return old;
  }

  private count(builder: string, teamId: number, delta: number): void {
    const built = (this.byBuilder.get(builder) ?? 0) + delta;
    if (built > 0) this.byBuilder.set(builder, built);
    else this.byBuilder.delete(builder);
    const team = (this.byTeam.get(teamId) ?? 0) + delta;
    if (team > 0) this.byTeam.set(teamId, team);
    else this.byTeam.delete(teamId);
  }

  // false if already harvested or no generated object
  harvest(objectId: string, now: Date): boolean {
    if (!this.set.harvest(objectId)) return false;
    this.harvestedAt.set(objectId, now);
    this.mined.delete(objectId);
    return true;
  }

  // the items a formation gave so far (Task 3)
  minedOf(objectId: string): number {
    return this.mined.get(objectId)?.count ?? 0;
  }

  // one more item mined of a formation holding total; true once that
  // emptied it, which harvests it
  mine(objectId: string, total: number, now: Date): boolean {
    const count = this.minedOf(objectId) + 1;
    if (count >= total) return this.harvest(objectId, now);
    this.mined.set(objectId, { count, at: now });
    return false;
  }

  // the region's snapshot, split under 64 KiB
  snapshot(key: number): RegionSnapshot[] {
    const [rx, rz] = regionCoords(key);
    return splitRegionSnapshot(
      rx,
      rz,
      this.set.inRegion(key),
      this.set.harvestedIn(key),
    );
  }

  // what the store keeps of an entity, or null once it is gone
  record(entityId: number): EntityRecord | null {
    const entity = this.set.get(entityId);
    const placed = this.placed.get(entityId);
    const contents = this.contents.get(entityId);
    if (entity === undefined || placed === undefined) return null;
    return {
      worldId: this.worldId,
      entityId,
      region: entityRegion(entity),
      kind: entity.kind,
      x: entity.cell.x,
      y: entity.cell.y,
      z: entity.cell.z,
      rotation: entity.rotation,
      height: entity.height,
      teamId: entity.teamId,
      builder: placed.builder,
      config: structuredClone(entity.config),
      placedAt: placed.placedAt,
      ...(contents === undefined ? {} : contentsToRecord(contents)),
    };
  }

  // who built an entity (#36), for the record and later the owner's view
  builderOf(entityId: number): string | null {
    return this.placed.get(entityId)?.builder ?? null;
  }

  // when an entity was placed
  placedAt(entityId: number): Date | null {
    return this.placed.get(entityId)?.placedAt ?? null;
  }

  // what the store keeps of a changed object: harvested, or mined in part
  objectRecord(objectId: string): WorldObjectRecord | null {
    const parts = parseObjectId(objectId);
    if (parts === null) return null;
    const base = {
      worldId: this.worldId,
      objectId,
      region: regionKey(parts.rx, parts.rz),
    };
    const harvestedAt = this.harvestedAt.get(objectId);
    if (harvestedAt !== undefined) {
      return { ...base, state: "harvested", changedAt: harvestedAt };
    }
    const mined = this.mined.get(objectId);
    if (mined === undefined) return null;
    return { ...base, state: "mined", mined: mined.count, changedAt: mined.at };
  }
}
