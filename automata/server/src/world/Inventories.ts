import {
  HOTBAR_SLOTS,
  INVENTORY_SLOTS,
  type Inventory,
  type InventoryRequest,
  type InventoryView,
  type ReasonCode,
  SUIT_SLOT,
  addItems,
  emptyInventory,
  isItemId,
  isSuit,
  moveItems,
  stackSize,
} from "@learn-sdn-hub/automata-core";

import type { PlayerRecord, StoredSlot, StoredStack } from "../store/Store";

// The inventory between the store, the wire and core's rules (Stage 3 Task
// 1): read from a player's record, sent as InventoryView, changed by
// Inventory requests. Core's functions keep the items (items/inventory.ts);
// this module only checks who may do what.

export interface HeldInventory {
  inventory: Inventory;
  selected: number; // the hotbar slot in hand
}

// what a record holds, without the stacks it cannot read: an unknown item
// (a catalogue that changed), a slot out of range or taken twice, more
// than a stack, or no suit in the suit slot. dropped counts those.
export function inventoryFromRecord(
  record: PlayerRecord | null,
): HeldInventory & { dropped: number } {
  const inventory = emptyInventory();
  let dropped = 0;
  for (const entry of record?.inventory ?? []) {
    const stack = readStack(entry);
    if (
      stack === null ||
      !Number.isInteger(entry.slot) ||
      entry.slot < 0 ||
      entry.slot >= INVENTORY_SLOTS ||
      inventory.slots[entry.slot] !== null
    ) {
      dropped++;
    } else {
      inventory.slots[entry.slot] = stack;
    }
  }
  if (record?.suit) {
    const suit = readStack(record.suit);
    if (suit !== null && isSuit(suit.item)) inventory.suit = suit;
    else dropped++;
  }
  const hotbar = record?.hotbar;
  const selected =
    hotbar !== undefined &&
    Number.isInteger(hotbar) &&
    hotbar >= 0 &&
    hotbar < HOTBAR_SLOTS
      ? hotbar
      : 0;
  return { inventory, selected, dropped };
}

function readStack(stored: StoredStack): Inventory["suit"] {
  if (!isItemId(stored.item)) return null;
  const { count } = stored;
  return Number.isInteger(count) &&
    count >= 1 &&
    count <= stackSize(stored.item)
    ? { item: stored.item, count }
    : null;
}

export function inventoryToRecord({
  inventory,
  selected,
}: HeldInventory): Pick<PlayerRecord, "inventory" | "suit" | "hotbar"> {
  const slots: StoredSlot[] = [];
  inventory.slots.forEach((stack, slot) => {
    if (stack) slots.push({ slot, item: stack.item, count: stack.count });
  });
  return {
    inventory: slots,
    suit: inventory.suit ? { ...inventory.suit } : null,
    hotbar: selected,
  };
}

export function inventoryView({
  inventory,
  selected,
}: HeldInventory): InventoryView {
  const slots: InventoryView["slots"] = [];
  inventory.slots.forEach((stack, slot) => {
    if (stack) slots.push({ slot, item: stack.item, count: stack.count });
  });
  if (inventory.suit) slots.push({ slot: SUIT_SLOT, ...inventory.suit });
  return { type: "InventoryView", selected, slots };
}

export interface InventoryOutcome {
  code: ReasonCode;
  changed: boolean; // the inventory changed: send a view, write the record
  added?: number; // give: how many fitted
}

// applies a request to the held inventory; may give only with the
// development flag, for platform admins (#227). Dropping needs the world
// around the player and is WorldRuntime's.
export function applyInventoryRequest(
  held: HeldInventory,
  request: Exclude<InventoryRequest, { op: "drop" }>,
  mayGive: boolean,
): InventoryOutcome {
  switch (request.op) {
    case "move":
    case "split": {
      const code = moveItems(
        held.inventory,
        request.from,
        request.to,
        request.op === "split" ? request.count : undefined,
      );
      return { code, changed: code === "ok" };
    }
    case "select":
      held.selected = request.slot;
      return { code: "ok", changed: false };
    case "give": {
      if (!mayGive) return { code: "permission.denied", changed: false };
      const added =
        request.count - addItems(held.inventory, request.item, request.count);
      return added === 0
        ? { code: "inventory.full", changed: false }
        : { code: "ok", changed: true, added };
    }
  }
}
