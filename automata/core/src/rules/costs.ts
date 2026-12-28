// Costs (Stage 3 Task 4; #1, #4, #56, #89, #94, #99, #230): a building's
// cost is paid from the inventory when it is placed, all or nothing, and
// removing it gives the whole cost back. What does not fit goes into a
// dismantle crate (rules/crates.ts); loose stones and branches under a new
// building go into the inventory, and what does not fit is lost (#99).

import { RUN_COSTS, type RunId, buildingCost } from "../catalog/buildings";
import type { ItemAmount } from "../catalog/items";
import { BUILDING_SHAPES, type BuildingId } from "../catalog/shapes";
import type { Entity } from "../grid/entities";
import { isRunKind, runMetres } from "../grid/runs";
import {
  type Inventory,
  addItems,
  cloneInventory,
  countOf,
  takeItems,
} from "../items/inventory";
import { isGrownTree, isPlanted } from "./saplings";

// what players do not place yet, though it has a cost: the engine link
// waits for Stage 4 (#64, #230)
const NOT_PLACEABLE: ReadonlySet<BuildingId> = new Set(["engineLink"]);

// may players place it with Build{place}? Runs are dragged instead.
export function buildingPlaceable(kind: BuildingId): boolean {
  return buildingCost(kind) !== null && !NOT_PLACEABLE.has(kind);
}

// the buildings a player may place, in catalogue order (the build menu)
export function placeableBuildings(kinds: readonly BuildingId[]): BuildingId[] {
  return kinds.filter(buildingPlaceable);
}

// the building's tier, or null for one without a cost
export function buildingTier(kind: BuildingId): number | null {
  if (isRunKind(kind)) return RUN_COSTS[kind].tier;
  return buildingCost(kind)?.tier ?? null;
}

// what placing it costs: per piece, or per metre of its height for pieces
// that are paid by the metre; nothing for a building without a cost
export function placeCost(kind: BuildingId, height?: number): ItemAmount[] {
  const cost = buildingCost(kind);
  if (cost === null) return [];
  const times =
    cost.per === "metre" ? (height ?? BUILDING_SHAPES[kind].size[2]) : 1;
  return cost.cost.map(({ item, count }) => ({ item, count: count * times }));
}

// what this many metres of a run cost
export function runCost(kind: RunId, metres: number): ItemAmount[] {
  return RUN_COSTS[kind].cost.map(({ item, count }) => ({
    item,
    count: count * metres,
  }));
}

// the cost of a piece that stands or is planned: a run's by the metres
// that are there
export function pieceCost(
  piece: Pick<Entity, "kind" | "cell" | "rotation" | "height" | "config">,
): ItemAmount[] {
  return isRunKind(piece.kind)
    ? runCost(piece.kind, runMetres(piece))
    : placeCost(piece.kind, piece.height);
}

// a whole drag, automatic supports included (#61)
export function dragCost(
  pieces: readonly Parameters<typeof pieceCost>[0][],
): ItemAmount[] {
  return mergeAmounts(pieces.flatMap(pieceCost));
}

// what removing it gives back: its whole cost (#4), or a sapling dug up
export function refundOf(entity: Entity): ItemAmount[] {
  if (isPlanted(entity)) {
    return isGrownTree(entity) ? [] : [{ item: "sapling", count: 1 }];
  }
  return pieceCost(entity);
}

// does the inventory hold every item of the cost?
export function canPay(
  inventory: Inventory,
  cost: readonly ItemAmount[],
): boolean {
  return mergeAmounts(cost).every(
    ({ item, count }) => countOf(inventory, item) >= count,
  );
}

// takes the cost, or changes nothing if the inventory cannot pay it
export function pay(
  inventory: Inventory,
  cost: readonly ItemAmount[],
): boolean {
  if (!canPay(inventory, cost)) return false;
  const next = cloneInventory(inventory);
  for (const { item, count } of cost) takeItems(next, item, count);
  inventory.slots = next.slots;
  return true;
}

// adds the items as far as they fit; returns what did not, merged
export function addAll(
  inventory: Inventory,
  items: readonly ItemAmount[],
): ItemAmount[] {
  const rest: ItemAmount[] = [];
  for (const { item, count } of mergeAmounts(items)) {
    const left = addItems(inventory, item, count);
    if (left > 0) rest.push({ item, count: left });
  }
  return rest;
}

// the same items, each once, in order of first appearance; counts of 0
// left out
export function mergeAmounts(items: readonly ItemAmount[]): ItemAmount[] {
  const merged = new Map<ItemAmount["item"], number>();
  for (const { item, count } of items) {
    if (count > 0) merged.set(item, (merged.get(item) ?? 0) + count);
  }
  return [...merged].map(([item, count]) => ({ item, count }));
}
