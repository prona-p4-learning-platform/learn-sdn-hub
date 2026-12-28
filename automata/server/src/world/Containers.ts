import {
  type BuildingId,
  type ContainerActor,
  type ContainerRights,
  type ContainerView,
  type Entity,
  INTERACT_REACH,
  type Inventory,
  type Point,
  type ReasonCode,
  type Slots,
  UNIT,
  boxWithinReach,
  containerAccess,
  containerRights,
  containerType,
  emptySlots,
  entityBox,
  isItemId,
  putRefusal,
  putStack,
  stackSize,
  stacksOf,
  storedCrateItems,
  takeRefusal,
  takeStack,
} from "@learn-sdn-hub/automata-core";

import type { EntityRecord, StoredSlot } from "../store/Store";

// Containers on the server (Stage 3 Task 6): what chests, ground piles and
// dismantle crates hold, read from and written to their entity's record,
// and who has which container open. Core decides who may do what and moves
// the stacks (rules/containers.ts); WorldRuntime answers the requests and
// tells the viewers. An entity's configuration goes to every client near
// it, so the contents and a private container's owner stay here.

// the server checks reach with a metre to spare (Gathering.ts)
const REACH = INTERACT_REACH + UNIT;

// whose private container it is (#28); the name is what the removal's
// confirmation shows (#32), also while they are away
export interface ContainerOwner {
  userId: string; // platform user id (#179); never leaves the server
  name: string; // their display name when they made it private
}

export interface Contents {
  slots: Slots;
  owner: ContainerOwner | null; // set while the container is private
}

export function newContents(kind: BuildingId, slots?: Slots): Contents {
  return { slots: slots ?? emptySlots(kind), owner: null };
}

// what a record holds, without the stacks this catalogue cannot read
// (counted in dropped, as an inventory's are); a crate stored by Task 4 has
// its items in its configuration
export function contentsFromRecord(
  record: EntityRecord,
  kind: BuildingId,
): Contents & { dropped: number } {
  const owner = record.owner ? { ...record.owner } : null;
  const crate = containerType(kind) === "crate";
  if (record.slots === undefined) {
    const slots = crate
      ? stacksOf(storedCrateItems(record.config))
      : emptySlots(kind);
    return { slots, owner, dropped: 0 };
  }
  let dropped = 0;
  const slots = emptySlots(kind);
  for (const { slot, item, count } of record.slots) {
    const known =
      isItemId(item) &&
      Number.isInteger(count) &&
      count >= 1 &&
      count <= stackSize(item) &&
      Number.isInteger(slot) &&
      slot >= 0;
    if (!known) dropped++;
    // a crate's slots only number its stacks
    else if (crate) slots.push({ item, count });
    else if (slot < slots.length && slots[slot] === null) {
      slots[slot] = { item, count };
    } else dropped++;
  }
  return { slots, owner, dropped };
}

export function contentsToRecord({
  slots,
  owner,
}: Contents): Pick<EntityRecord, "slots" | "owner"> {
  return {
    slots: filledSlots(slots),
    ...(owner ? { owner: { ...owner } } : {}),
  };
}

function filledSlots<S extends StoredSlot>(slots: Slots): S[] {
  return slots.flatMap((stack, slot) =>
    stack ? [{ slot, item: stack.item, count: stack.count } as S] : [],
  );
}

// what the player with these rights sees of an open container
export function containerView(
  entity: Entity,
  { slots, owner }: Contents,
  { take, put, configure }: ContainerRights,
): ContainerView {
  const access = containerAccess(entity);
  return {
    type: "ContainerView",
    entityId: entity.entityId,
    open: true,
    take,
    put,
    configure,
    access,
    owner: access === "private" ? (owner?.name ?? null) : null,
    size: slots.length,
    slots: filledSlots(slots),
  };
}

// tells a viewer that the container is closed to them now
export function closedView(entityId: number): ContainerView {
  return {
    type: "ContainerView",
    entityId,
    open: false,
    take: false,
    put: false,
    configure: false,
    access: "team",
    owner: null,
    size: 0,
    slots: [],
  };
}

export function containerInReach(entity: Entity, eye: Point): boolean {
  return boxWithinReach(eye, entityBox(entity), REACH);
}

// a stack from or into the container, as the request asks
export function moveStack(
  request: {
    op: "take" | "put";
    from: number;
    to?: number;
    count?: number;
  },
  actor: ContainerActor,
  entity: Entity,
  slots: Slots,
  inventory: Inventory,
): ReasonCode {
  const { op, from, to = null, count } = request;
  if (op === "take") {
    const { put } = containerRights(actor, entity);
    return (
      takeRefusal(actor, entity) ??
      takeStack(slots, entity, from, inventory, to, count, put)
    );
  }
  return (
    putRefusal(actor, entity) ??
    putStack(inventory, from, slots, entity, to, count)
  );
}

// who has which container open, by session; one container each
export class Viewers {
  private readonly open = new Map<number, number>();

  get size(): number {
    return this.open.size;
  }

  add(sessionId: number, entityId: number): void {
    this.open.set(sessionId, entityId);
  }

  drop(sessionId: number): void {
    this.open.delete(sessionId);
  }

  of(entityId: number): number[] {
    return [...this.open]
      .filter(([, open]) => open === entityId)
      .map(([sessionId]) => sessionId);
  }

  entries(): [sessionId: number, entityId: number][] {
    return [...this.open];
  }
}
