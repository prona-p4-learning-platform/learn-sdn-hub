// Dismantle crates (Stage 3 Tasks 4 and 6; #89, #94): removing a building
// puts its cost, and what it held (#75), back into the remover's
// inventory, and what does not fit into a crate at the building's cell,
// owned by the remover's team, so a removal is never refused for lack of
// room. A crate is an entity of the kind dismantleCrate (1 x 1 x 1 m) and a
// container that only gives (rules/containers.ts); it counts towards the
// limits, and an empty one is removed.
//
// A death crate (Task 8, #146) is one as well: it holds what a player who
// died had beyond the hotbar, belongs to their team at that time, and the
// player empties it whatever team they are in (#248). It is a kind of its
// own, since bodies pass through it and its player's map marks it.

import { type ItemAmount, isItemId } from "../catalog/items";
import type { BuildingId } from "../catalog/shapes";
import type { Entity, EntityConfig } from "../grid/entities";
import { mergeAmounts } from "./costs";

export const CRATE_KIND: BuildingId = "dismantleCrate";
export const DEATH_CRATE_KIND: BuildingId = "deathCrate";

export function isCrate(entity: Pick<Entity, "kind">): boolean {
  return entity.kind === CRATE_KIND;
}

export function isDeathCrate(entity: Pick<Entity, "kind">): boolean {
  return entity.kind === DEATH_CRATE_KIND;
}

// the items a crate stored by Task 4 has in its configuration, before
// containers had slots; nothing for a configuration it cannot read
export function storedCrateItems(config: EntityConfig): ItemAmount[] {
  const { items } = config;
  if (!Array.isArray(items)) return [];
  const out: ItemAmount[] = [];
  for (const entry of items) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return [];
    }
    const { item, count } = entry;
    if (
      !isItemId(item) ||
      typeof count !== "number" ||
      !Number.isInteger(count) ||
      count < 1
    ) {
      return [];
    }
    out.push({ item, count });
  }
  return mergeAmounts(out);
}
