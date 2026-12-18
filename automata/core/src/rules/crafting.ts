// Crafting (Stage 3 Task 3; #16, #77, #110, #153): instant, from a recipe
// list. Hand recipes work anywhere; workbench recipes need a workbench of
// the player's team within reach (#72: what a team builds, only that team
// uses). A craft takes every input and gives every output, or changes
// nothing.

import { RECIPES, type RecipeId } from "../catalog/recipes";
import { regionKey } from "../gen/regions";
import { REGION_SIZE } from "../grid/cells";
import { type EntitySet, MAX_FOOTPRINT } from "../grid/entities";
import {
  type Inventory,
  addItems,
  cloneInventory,
  countOf,
  takeItems,
} from "../items/inventory";
import type { ReasonCode } from "../protocol/codes";
import { UNIT } from "../physics/world";
import { INTERACT_REACH, type Point, boxWithinReach, entityBox } from "./reach";

// the most crafts one request asks for
export const MAX_CRAFT_COUNT = 100;

export type CraftCode = Extract<
  ReasonCode,
  "ok" | "craft.locked" | "craft.station" | "craft.inputs" | "inventory.full"
>;

export interface CraftContext {
  unlocked: boolean; // for the player's team (rules/unlocks.ts)
  atWorkbench: boolean; // a workbench of the team within reach
}

// how many times the inventory holds every input of the recipe
export function maxCraftable(inventory: Inventory, recipe: RecipeId): number {
  let times = Infinity;
  for (const { item, count } of RECIPES[recipe].inputs) {
    times = Math.min(times, Math.floor(countOf(inventory, item) / count));
  }
  return times;
}

// crafts the recipe count times, or changes nothing: locked, no workbench
// in reach for a workbench recipe, inputs missing, or no room for the
// output once the inputs are taken
export function craft(
  inventory: Inventory,
  recipe: RecipeId,
  count: number,
  context: CraftContext,
): CraftCode {
  const spec = RECIPES[recipe];
  if (!context.unlocked) return "craft.locked";
  if (spec.station === "workbench" && !context.atWorkbench) {
    return "craft.station";
  }
  if (maxCraftable(inventory, recipe) < count) return "craft.inputs";
  const next = cloneInventory(inventory);
  for (const input of spec.inputs) {
    takeItems(next, input.item, input.count * count);
  }
  if (addItems(next, spec.output.item, spec.output.count * count) > 0) {
    return "inventory.full";
  }
  inventory.slots = next.slots;
  return "ok";
}

// is a workbench of the team within reach of the eyes? (#110)
export function workbenchInReach(
  entities: EntitySet,
  teamId: number,
  eye: Point,
  reach: number = INTERACT_REACH,
): boolean {
  // entities belong to the region of their lowest corner
  const span = reach + MAX_FOOTPRINT * UNIT;
  const region = REGION_SIZE * UNIT;
  for (
    let rx = Math.floor((eye.x - span) / region);
    rx <= Math.floor((eye.x + reach) / region);
    rx++
  ) {
    for (
      let rz = Math.floor((eye.z - span) / region);
      rz <= Math.floor((eye.z + reach) / region);
      rz++
    ) {
      for (const entity of entities.inRegion(regionKey(rx, rz))) {
        if (
          entity.kind === "workbench" &&
          entity.teamId === teamId &&
          boxWithinReach(eye, entityBox(entity), reach)
        ) {
          return true;
        }
      }
    }
  }
  return false;
}
