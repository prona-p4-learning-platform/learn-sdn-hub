// A player's inventory (#112, #145, spec section 11): 40 slots, of which
// slots 0-7 are the hotbar, and the suit slot beside them. The server owns
// it and changes it with these functions; the client shows what the server
// sends (InventoryView). Every change keeps the items: moves only move,
// adding returns what does not fit, taking is all or nothing.
//
// On the wire and in requests, slots 0-39 are the inventory and slot 40 is
// the suit slot.

import type { ReasonCode } from "../protocol/codes";
import { type ItemId, isSuit, stackSize } from "../catalog/items";

export const INVENTORY_SLOTS = 40;
export const HOTBAR_SLOTS = 8;
export const SUIT_SLOT = 40; // not one of the 40 (#145)

export interface Stack {
  item: ItemId;
  count: number; // 1 to the item's stack size
}

export interface Inventory {
  slots: (Stack | null)[]; // INVENTORY_SLOTS entries
  suit: Stack | null; // a suit, or nothing
}

export type MoveCode = Extract<
  ReasonCode,
  | "ok"
  | "inventory.empty"
  | "inventory.count"
  | "inventory.occupied"
  | "inventory.suitOnly"
>;

export function emptyInventory(): Inventory {
  return {
    slots: Array.from({ length: INVENTORY_SLOTS }, () => null),
    suit: null,
  };
}

export function cloneInventory(inventory: Inventory): Inventory {
  return {
    slots: inventory.slots.map((stack) => (stack ? { ...stack } : null)),
    suit: inventory.suit ? { ...inventory.suit } : null,
  };
}

// 0-39 and the suit slot
export function isSlot(slot: number): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot <= SUIT_SLOT;
}

export function stackAt(inventory: Inventory, slot: number): Stack | null {
  return slot === SUIT_SLOT ? inventory.suit : (inventory.slots[slot] ?? null);
}

function setStack(
  inventory: Inventory,
  slot: number,
  stack: Stack | null,
): void {
  if (slot === SUIT_SLOT) inventory.suit = stack;
  else inventory.slots[slot] = stack;
}

// adds count items: onto stacks of the item first, then into empty slots,
// both in slot order, so the hotbar fills first; never into the suit slot.
// Returns how many did not fit.
export function addItems(
  inventory: Inventory,
  item: ItemId,
  count: number,
): number {
  return addToSlots(inventory.slots, item, count);
}

// the same for any row of slots (containers, rules/containers.ts)
export function addToSlots(
  slots: (Stack | null)[],
  item: ItemId,
  count: number,
): number {
  const max = stackSize(item);
  let rest = count;
  for (const stack of slots) {
    if (rest === 0) break;
    if (stack === null || stack.item !== item || stack.count >= max) continue;
    const moved = Math.min(rest, max - stack.count);
    stack.count += moved;
    rest -= moved;
  }
  for (let slot = 0; slot < slots.length && rest > 0; slot++) {
    if (slots[slot] !== null) continue;
    const moved = Math.min(rest, max);
    slots[slot] = { item, count: moved };
    rest -= moved;
  }
  return rest;
}

// how many of the item the 40 slots hold; a worn suit is not counted
export function countOf(inventory: Inventory, item: ItemId): number {
  let count = 0;
  for (const stack of inventory.slots) {
    if (stack?.item === item) count += stack.count;
  }
  return count;
}

// takes count items from the 40 slots, the last ones first so the hotbar
// keeps its stacks longest; nothing if they hold fewer. A worn suit stays.
export function takeItems(
  inventory: Inventory,
  item: ItemId,
  count: number,
): boolean {
  if (countOf(inventory, item) < count) return false;
  let rest = count;
  for (let slot = INVENTORY_SLOTS - 1; slot >= 0 && rest > 0; slot--) {
    const stack = inventory.slots[slot];
    if (stack?.item !== item) continue;
    const taken = Math.min(rest, stack.count);
    stack.count -= taken;
    rest -= taken;
    if (stack.count === 0) inventory.slots[slot] = null;
  }
  return true;
}

// every item held, the worn suit included, once each in slot order: what
// counts as obtained for the team (#74)
export function heldItems(inventory: Inventory): ItemId[] {
  const items = new Set<ItemId>();
  for (const stack of [...inventory.slots, inventory.suit]) {
    if (stack) items.add(stack.item);
  }
  return [...items];
}

// Moves items between two slots (0-39 or SUIT_SLOT), which the caller has
// checked with isSlot.
// - Without a count, the whole stack: into an empty slot, onto the same
//   item as far as it fits (the rest stays), or swapped with another item.
// - With a count (a split), that many: into an empty slot or onto the same
//   item as far as it fits; inventory.occupied if nothing fits.
// Only suits go into the suit slot, also in a swap. The inventory is
// unchanged unless the answer is ok.
export function moveItems(
  inventory: Inventory,
  from: number,
  to: number,
  count?: number,
): MoveCode {
  const source = stackAt(inventory, from);
  if (source === null) return "inventory.empty";
  const moving = count ?? source.count;
  if (!Number.isInteger(moving) || moving < 1 || moving > source.count) {
    return "inventory.count";
  }
  if (from === to) return "ok";
  if (to === SUIT_SLOT && !isSuit(source.item)) return "inventory.suitOnly";

  const target = stackAt(inventory, to);
  if (target === null) {
    setStack(inventory, to, { item: source.item, count: moving });
    if (moving === source.count) setStack(inventory, from, null);
    else source.count -= moving;
    return "ok";
  }

  if (target.item === source.item) {
    const moved = Math.min(moving, stackSize(target.item) - target.count);
    if (moved === 0) return count === undefined ? "ok" : "inventory.occupied";
    target.count += moved;
    if (moved === source.count) setStack(inventory, from, null);
    else source.count -= moved;
    return "ok";
  }

  // another item: only a whole stack swaps
  if (count !== undefined) return "inventory.occupied";
  if (from === SUIT_SLOT && !isSuit(target.item)) return "inventory.suitOnly";
  setStack(inventory, to, source);
  setStack(inventory, from, target);
  return "ok";
}
