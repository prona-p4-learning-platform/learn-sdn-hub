// Containers (Stage 3 Task 6; #24, #28, #31, #32, #72, #133, #140-#142):
// chests, ground piles, dismantle and death crates, each a row of slots. A chest
// is open to its team, private to one player, or public; a pile is open to
// everyone; a crate is its team's and only gives. The entity's
// configuration goes to every client, so it carries only what everyone may
// see (the access setting, some of a pile's items); the slots stay on the
// server, which sends them to whoever has the container open
// (ContainerView).
//
// Both sides judge with containerRights. Every move keeps the items, as in
// the inventory (items/inventory.ts).

import {
  type ItemAmount,
  type ItemId,
  isBound,
  isSuit,
  stackSize,
} from "../catalog/items";
import type { BuildingId } from "../catalog/shapes";
import type { Entity, EntityConfig } from "../grid/entities";
import {
  type Inventory,
  SUIT_SLOT,
  type Stack,
  addToSlots,
  stackAt,
} from "../items/inventory";
import type { ReasonCode } from "../protocol/codes";
import { CRATE_KIND, isDeathCrate } from "./crates";

export type Slots = (Stack | null)[];

export const PILE_KIND: BuildingId = "groundPile";
export const PILE_SLOTS = 40; // stacks (catalogue section 6)
export const PILE_SHOWN_ITEMS = 6; // kinds of item a pile shows

// the chests' slots (#142); the larger ones come with their tiers
const CHESTS: ReadonlyMap<BuildingId, number> = new Map([["woodenChest", 16]]);

export type ContainerType = "chest" | "pile" | "crate";

type ContainerEntity = Pick<Entity, "kind" | "teamId" | "config">;

// what kind of container a building is, or null for none
export function containerType(kind: BuildingId): ContainerType | null {
  if (kind === PILE_KIND) return "pile";
  if (kind === CRATE_KIND || isDeathCrate({ kind })) return "crate";
  return CHESTS.has(kind) ? "chest" : null;
}

export function isPile(entity: Pick<Entity, "kind">): boolean {
  return entity.kind === PILE_KIND;
}

// a new container's slots; a crate has as many as it is given
export function emptySlots(kind: BuildingId): Slots {
  const size = kind === PILE_KIND ? PILE_SLOTS : (CHESTS.get(kind) ?? 0);
  return Array.from({ length: size }, () => null);
}

export function cloneSlots(slots: Slots): Slots {
  return slots.map((stack) => (stack ? { ...stack } : null));
}

export function isEmptySlots(slots: Slots): boolean {
  return slots.every((stack) => stack === null);
}

// the items as stacks of at most their size, in order
export function stacksOf(items: readonly ItemAmount[]): Stack[] {
  const stacks: Stack[] = [];
  for (const { item, count } of items) {
    for (let rest = count; rest > 0; rest -= stackSize(item)) {
      stacks.push({ item, count: Math.min(rest, stackSize(item)) });
    }
  }
  return stacks;
}

// what the slots hold, one amount per stack
export function slotItems(slots: Slots): ItemAmount[] {
  return slots.flatMap((stack) => (stack ? [{ ...stack }] : []));
}

// --- access ------------------------------------------------------------------

// a chest's setting (#28, #133); the order is the wire's (ContainerView)
export const CONTAINER_ACCESS = ["team", "private", "public"] as const;

export type ContainerAccess = (typeof CONTAINER_ACCESS)[number];

export function isContainerAccess(value: unknown): value is ContainerAccess {
  return (CONTAINER_ACCESS as readonly unknown[]).includes(value);
}

export function containerAccess(
  entity: Pick<Entity, "kind" | "config">,
): ContainerAccess {
  if (isPile(entity)) return "public";
  const { access } = entity.config;
  return containerType(entity.kind) === "chest" && isContainerAccess(access)
    ? access
    : "team";
}

// the configuration with this setting; a new chest is the team's
export function accessConfig(
  config: EntityConfig,
  access: ContainerAccess,
): EntityConfig {
  const next: EntityConfig = { ...config, access };
  if (access === "team") delete next.access;
  return next;
}

export interface ContainerActor {
  teamId: number;
  worldOwner: boolean;
  platformAdmin: boolean;
  // the player this private container belongs to, or whose death crate it is
  owner: boolean;
}

export interface ContainerRights {
  open: boolean;
  take: boolean;
  put: boolean;
  configure: boolean; // change the access setting
}

export function containerRights(
  actor: ContainerActor,
  entity: ContainerEntity,
): ContainerRights {
  const own = actor.teamId === entity.teamId;
  // the world owner has full rights on every building (#24), but for
  // private containers (#28)
  const may = own || actor.worldOwner;
  // platform admins look into any container, without taking (#31)
  const look = actor.platformAdmin;
  switch (containerType(entity.kind)) {
    case null:
      return { open: false, take: false, put: false, configure: false };
    case "pile":
      return { open: true, take: true, put: true, configure: false };
    case "crate": {
      // a player's own death crate, also after they changed teams (#248)
      const take = may || (isDeathCrate(entity) && actor.owner);
      return { open: take || look, take, put: false, configure: false };
    }
    case "chest":
      switch (containerAccess(entity)) {
        case "public":
          return { open: true, take: true, put: true, configure: may };
        case "team":
          return { open: may || look, take: may, put: may, configure: may };
        case "private": {
          // after leaving the team its owner still empties it (#93)
          const { owner } = actor;
          const mine = owner && own;
          return {
            open: owner || look,
            take: owner,
            put: mine,
            configure: mine,
          };
        }
      }
  }
}

export type ContainerCode = Extract<
  ReasonCode,
  | "protected"
  | "container.private"
  | "container.readOnly"
  | "container.takeOnly"
  | "container.bound"
>;

// why a player who may not open or configure it is refused
function closedCode(entity: ContainerEntity): ContainerCode {
  return containerAccess(entity) === "private"
    ? "container.private"
    : "protected";
}

export function openRefusal(
  actor: ContainerActor,
  entity: ContainerEntity,
): ContainerCode | null {
  return containerRights(actor, entity).open ? null : closedCode(entity);
}

export function takeRefusal(
  actor: ContainerActor,
  entity: ContainerEntity,
): ContainerCode | null {
  const rights = containerRights(actor, entity);
  if (rights.take) return null;
  return rights.open ? "container.readOnly" : closedCode(entity);
}

export function putRefusal(
  actor: ContainerActor,
  entity: ContainerEntity,
): ContainerCode | null {
  const rights = containerRights(actor, entity);
  if (rights.put) return null;
  if (!rights.open) return closedCode(entity);
  return rights.take ? "container.takeOnly" : "container.readOnly";
}

// do engine parts and relics stay out of it (#141)?
export function refusesBound(entity: Pick<Entity, "kind" | "config">): boolean {
  return containerAccess(entity) === "public";
}

// may the actor change a chest's access setting? Private makes it theirs,
// so only a member of its team may; public needs the engine parts out.
export function accessRefusal(
  actor: ContainerActor,
  entity: ContainerEntity,
  access: ContainerAccess,
  slots: Slots,
): ContainerCode | "build.config" | null {
  if (containerType(entity.kind) !== "chest") return "build.config";
  if (!containerRights(actor, entity).configure) return closedCode(entity);
  if (access === "private" && actor.teamId !== entity.teamId) {
    return "protected";
  }
  if (access === "public" && slots.some((s) => s !== null && isBound(s.item))) {
    return "container.bound";
  }
  return null;
}

// Removing a private container (#32): its owner gets the items back, as
// from any building (#75); the world owner and the team's owner and admins
// may remove it too, which destroys what is in it.
export function removesPrivate(
  actor: ContainerActor & { teamAdmin: boolean },
  entity: ContainerEntity,
): { ok: true; destroys: boolean } | { ok: false; code: ContainerCode } {
  const own = actor.teamId === entity.teamId;
  if (!own && !actor.worldOwner) return { ok: false, code: "protected" };
  if (containerAccess(entity) !== "private" || actor.owner) {
    return { ok: true, destroys: false };
  }
  return actor.worldOwner || actor.teamAdmin
    ? { ok: true, destroys: true }
    : { ok: false, code: "container.private" };
}

// --- piles -------------------------------------------------------------------

// what everyone sees of a pile: its first few kinds of item, and how far
// above its cell's bottom it lies, in 1/256 m
export function pileConfig(slots: Slots, rise: number): EntityConfig {
  const items = new Set<ItemId>();
  for (const stack of slots) {
    if (stack !== null && items.size < PILE_SHOWN_ITEMS) items.add(stack.item);
  }
  return { rise, items: [...items] };
}

// --- moving items ------------------------------------------------------------

export type TransferCode = Extract<
  ReasonCode,
  | "ok"
  | "inventory.empty"
  | "inventory.count"
  | "inventory.occupied"
  | "inventory.suitOnly"
  | "inventory.full"
  | "container.full"
  | "container.takeOnly"
  | "container.bound"
>;

// one side of a move
interface Side {
  at(slot: number): Stack | null;
  set(slot: number, stack: Stack | null): void;
  add(item: ItemId, count: number): number; // what did not fit
  // why the item may not go there (null: anywhere), or null
  refuses(item: ItemId, slot: number | null): TransferCode | null;
  full: TransferCode;
}

function inventorySide(inventory: Inventory): Side {
  return {
    at: (slot) => stackAt(inventory, slot),
    set: (slot, stack) => {
      if (slot === SUIT_SLOT) inventory.suit = stack;
      else inventory.slots[slot] = stack;
    },
    add: (item, count) => addToSlots(inventory.slots, item, count),
    refuses: (item, slot) =>
      slot === SUIT_SLOT && !isSuit(item) ? "inventory.suitOnly" : null,
    full: "inventory.full",
  };
}

function containerSide(
  slots: Slots,
  entity: Pick<Entity, "kind" | "config">,
  mayPut: boolean,
): Side {
  return {
    at: (slot) => slots[slot] ?? null,
    set: (slot, stack) => (slots[slot] = stack),
    add: (item, count) => addToSlots(slots, item, count),
    refuses: (item, slot) => {
      if (!mayPut || containerType(entity.kind) === "crate") {
        return "container.takeOnly";
      }
      if (refusesBound(entity) && isBound(item)) return "container.bound";
      return slot !== null && slot >= slots.length
        ? "inventory.occupied"
        : null;
    },
    full: "container.full",
  };
}

// Moves a stack, or count items of it, to a slot of the other side or, for
// null, wherever they fit, as far as they fit. A slot that holds the same
// item takes what fits; one that holds another swaps with a whole stack.
// Nothing changes unless the answer is ok.
function transfer(
  source: Side,
  from: number,
  target: Side,
  to: number | null,
  count?: number,
): TransferCode {
  const stack = source.at(from);
  if (stack === null) return "inventory.empty";
  const { item } = stack;
  const moving = count ?? stack.count;
  if (!Number.isInteger(moving) || moving < 1 || moving > stack.count) {
    return "inventory.count";
  }
  const refused = target.refuses(item, to);
  if (refused !== null) return refused;
  const take = (taken: number): TransferCode => {
    const left = stack.count - taken;
    source.set(from, left === 0 ? null : { item, count: left });
    return "ok";
  };

  if (to === null) {
    const rest = target.add(item, moving);
    return rest === moving ? target.full : take(moving - rest);
  }
  const there = target.at(to);
  if (there === null) {
    target.set(to, { item, count: moving });
    return take(moving);
  }
  if (there.item === item) {
    const moved = Math.min(moving, stackSize(item) - there.count);
    if (moved === 0) return "inventory.occupied";
    target.set(to, { item, count: there.count + moved });
    return take(moved);
  }
  if (count !== undefined) return "inventory.occupied";
  const back = source.refuses(there.item, from);
  if (back !== null) return back;
  target.set(to, stack);
  source.set(from, there);
  return "ok";
}

// from the container's slot into the inventory (0-39 or the suit slot);
// without the right to put, nothing swaps
export function takeStack(
  slots: Slots,
  entity: Pick<Entity, "kind" | "config">,
  from: number,
  inventory: Inventory,
  to: number | null,
  count?: number,
  mayPut = true,
): TransferCode {
  return transfer(
    containerSide(slots, entity, mayPut),
    from,
    inventorySide(inventory),
    to,
    count,
  );
}

// from the inventory into the container
export function putStack(
  inventory: Inventory,
  from: number,
  slots: Slots,
  entity: Pick<Entity, "kind" | "config">,
  to: number | null,
  count?: number,
): TransferCode {
  return transfer(
    inventorySide(inventory),
    from,
    containerSide(slots, entity, true),
    to,
    count,
  );
}

// everything that fits into the inventory; how many items moved, and how
// many stacks stay
export function takeAllStacks(
  slots: Slots,
  inventory: Inventory,
): { moved: number; left: number } {
  let moved = 0;
  slots.forEach((stack, slot) => {
    if (stack === null) return;
    const rest = addToSlots(inventory.slots, stack.item, stack.count);
    moved += stack.count - rest;
    slots[slot] = rest === 0 ? null : { item: stack.item, count: rest };
  });
  return { moved, left: slots.filter((stack) => stack !== null).length };
}
