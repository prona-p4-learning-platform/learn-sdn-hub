// The entities around the player (Stage 3 Task 2): the client's copy of
// the regions it subscribed to, from RegionSnapshot, EntityAdded,
// EntityRemoved and EntityUpdated, kept in core's EntitySet, so the
// prediction collides with buildings and passes harvested objects exactly
// as the server's check does (#104, #205). follow() picks the regions from
// the player's position: those within the view distance, kept until they
// are a region further away, and sends SubscribeRegions whenever the set
// changes. A region left out is forgotten at once; changes in a region
// whose snapshot has not arrived are ignored, since the snapshot brings
// them. A harvested object (ObjectHarvested, Task 3) counts likewise: in a
// region whose snapshot arrived it is gone at once; elsewhere the snapshot
// brings it.

import {
  type Entity,
  type EntityAdded,
  type EntityRemoved,
  EntitySet,
  type EntityUpdated,
  type ObjectHarvested,
  REGION_SIZE,
  type RegionCoords,
  type RegionSnapshot,
  SUBSCRIPTION_DISTANCE,
  entityRegion,
  parseObjectId,
  regionCoords,
  regionKey,
  regionWithin,
  regionsWithin,
} from "@learn-sdn-hub/automata-core";

export type EntityMessage =
  | RegionSnapshot
  | EntityAdded
  | EntityRemoved
  | EntityUpdated
  | ObjectHarvested;

export class EntityState {
  readonly set = new EntitySet();
  private readonly subscribed = new Set<number>(); // as last sent
  private readonly loaded = new Set<number>(); // every part arrived
  private readonly parts = new Map<number, number>(); // parts so far
  // grow with every change of the entities and of the harvested objects,
  // for the layers that draw them
  version = 0;
  harvestedVersion = 0;

  constructor(private readonly send: (regions: RegionCoords[]) => void) {}

  // the regions subscribed to, and those whose snapshot arrived
  get subscribedCount(): number {
    return this.subscribed.size;
  }

  isLoaded(rx: number, rz: number): boolean {
    return this.loaded.has(regionKey(rx, rz));
  }

  // the regions around (x, z), metres, within distance (at most
  // SUBSCRIPTION_DISTANCE); sends SubscribeRegions if they changed
  follow(x: number, z: number, distance: number): void {
    const reach = Math.min(distance, SUBSCRIPTION_DISTANCE);
    const wanted = new Map<number, RegionCoords>();
    for (const [rx, rz] of regionsWithin(x, z, reach)) {
      wanted.set(regionKey(rx, rz), { rx, rz });
    }
    // regions already subscribed stay a region longer, so walking along a
    // border does not subscribe and drop them over and over
    for (const key of this.subscribed) {
      if (wanted.has(key)) continue;
      const [rx, rz] = regionCoords(key);
      if (regionWithin(rx, rz, x, z, reach + REGION_SIZE)) {
        wanted.set(key, { rx, rz });
      }
    }
    if (
      wanted.size === this.subscribed.size &&
      [...wanted.keys()].every((key) => this.subscribed.has(key))
    ) {
      return;
    }
    for (const key of [...this.subscribed]) {
      if (!wanted.has(key)) this.forget(key);
    }
    for (const key of wanted.keys()) this.subscribed.add(key);
    this.send([...wanted.values()]);
  }

  receive(message: EntityMessage): void {
    switch (message.type) {
      case "RegionSnapshot":
        this.snapshot(message);
        return;
      case "EntityAdded":
      case "EntityUpdated":
        this.put(message.entity);
        return;
      case "EntityRemoved":
        if (this.set.remove(message.entityId) !== null) this.version++;
        return;
      case "ObjectHarvested": {
        const parts = parseObjectId(message.objectId);
        if (parts === null || !this.loaded.has(regionKey(parts.rx, parts.rz))) {
          return;
        }
        if (this.set.harvest(message.objectId)) this.harvestedVersion++;
        return;
      }
    }
  }

  // every entity known, by id (development checks)
  entities(): Entity[] {
    return [...this.set.values()].sort((a, b) => a.entityId - b.entityId);
  }

  private snapshot(message: RegionSnapshot): void {
    const key = regionKey(message.rx, message.rz);
    if (!this.subscribed.has(key)) return; // left out since it was sent
    if (message.part === 0) {
      this.set.clearRegion(key);
      this.loaded.delete(key);
      this.parts.set(key, 0);
      this.harvestedVersion++;
    } else if (this.parts.get(key) !== message.part) {
      return; // a part without the ones before it
    }
    for (const entity of message.entities) {
      this.set.remove(entity.entityId);
      this.set.add(entity);
    }
    for (const id of message.harvested) this.set.harvest(id);
    if (message.harvested.length > 0) this.harvestedVersion++;
    this.version++;
    if (message.part + 1 === message.parts) {
      this.parts.delete(key);
      this.loaded.add(key);
    } else {
      this.parts.set(key, message.part + 1);
    }
  }

  // an entity added or changed: kept if its region is loaded, else
  // forgotten (it moved out of the regions known)
  private put(entity: Entity): void {
    const known = this.set.get(entity.entityId) !== undefined;
    if (!this.loaded.has(entityRegion(entity))) {
      if (known) {
        this.set.remove(entity.entityId);
        this.version++;
      }
      return;
    }
    if (known) this.set.replace(entity);
    else this.set.add(entity);
    this.version++;
  }

  private forget(key: number): void {
    this.subscribed.delete(key);
    this.loaded.delete(key);
    this.parts.delete(key);
    this.set.clearRegion(key);
    this.version++;
    this.harvestedVersion++;
  }
}
