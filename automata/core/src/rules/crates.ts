// Dismantle crates (Stage 3 Task 4; #89, #94): removing a building puts
// its cost back into the remover's inventory, and what does not fit into a
// crate at the building's cell, owned by the remover's team, so a removal
// is never refused for lack of room. A crate is an entity of the kind
// dismantleCrate (1 x 1 x 1 m) with its items in its configuration; it is
// stored, sent and drawn as every entity is, and counts towards the
// limits. Its team empties it with E (Container{takeAll}) as far as the
// inventory has room; an empty crate is removed. Task 6 brings the
// container window.

import { type ItemAmount, isItemId, stackSize } from "../catalog/items";
import type { BuildingId } from "../catalog/shapes";
import type { Entity, EntityConfig } from "../grid/entities";
import type { Inventory } from "../items/inventory";
import { addAll, mergeAmounts } from "./costs";

export const CRATE_KIND: BuildingId = "dismantleCrate";

// the most item kinds one crate holds: a refund has at most four
export const MAX_CRATE_ITEMS = 16;

export function isCrate(entity: Entity): boolean {
  return entity.kind === CRATE_KIND;
}

// a crate's configuration
export function crateConfig(items: readonly ItemAmount[]): EntityConfig {
  return {
    items: mergeAmounts(items).map(({ item, count }) => ({ item, count })),
  };
}

// the items in a crate; nothing for a configuration it cannot read
export function crateItems(entity: Entity): ItemAmount[] {
  const items = entity.config.items;
  if (!Array.isArray(items) || items.length > MAX_CRATE_ITEMS) return [];
  const out: ItemAmount[] = [];
  for (const entry of items) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return [];
    }
    const { item, count } = entry;
    if (
      typeof item !== "string" ||
      !isItemId(item) ||
      typeof count !== "number" ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > stackSize(item) * 40
    ) {
      return [];
    }
    out.push({ item, count });
  }
  return mergeAmounts(out);
}

// moves what fits from the crate into the inventory; returns what stays in
// the crate (nothing: remove it)
export function takeFromCrate(
  inventory: Inventory,
  crate: Entity,
): ItemAmount[] {
  return addAll(inventory, crateItems(crate));
}
