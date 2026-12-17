// Hand and workbench recipes of tiers 0 and 1 (catalogue sections 3 and 4).
// Both are instant (#77); stone tools are made by hand, everything else of
// these tiers at the workbench (#153). Machine recipes (the furnace's
// smelting, constructor and assembler times) come with Stage 4 Task 1, when
// machines work. A recipe unlocks once the team has obtained its inputs
// (#18, #74); tiers 0 and 1 need no phase (#64).

import type { ItemAmount, ItemId } from "./items";

export const RECIPE_IDS = [
  "stoneAxe",
  "stonePickaxe",
  "salve",
  "scanner",
  "copperWire",
  "copperSheet",
  "woodenBeam",
  "wiredFrame",
  "brickHousing",
] as const;

export type RecipeId = (typeof RECIPE_IDS)[number];

export type CraftStation = "hand" | "workbench";

export interface RecipeSpec {
  readonly station: CraftStation;
  readonly tier: number; // the output's tier
  readonly inputs: readonly ItemAmount[];
  readonly output: ItemAmount;
}

function recipe(
  station: CraftStation,
  tier: number,
  inputs: [ItemId, number][],
  output: [ItemId, number],
): RecipeSpec {
  return {
    station,
    tier,
    inputs: inputs.map(([item, count]) => ({ item, count })),
    output: { item: output[0], count: output[1] },
  };
}

export const RECIPES: Readonly<Record<RecipeId, RecipeSpec>> = Object.freeze({
  stoneAxe: recipe(
    "hand",
    0,
    [
      ["wood", 4],
      ["stone", 2],
    ],
    ["stoneAxe", 1],
  ),
  stonePickaxe: recipe(
    "hand",
    0,
    [
      ["wood", 4],
      ["stone", 3],
    ],
    ["stonePickaxe", 1],
  ),
  salve: recipe("workbench", 0, [["resin", 2]], ["salve", 1]),
  scanner: recipe(
    "workbench",
    1,
    [
      ["copperWire", 4],
      ["copperSheet", 2],
      ["woodenBeam", 1],
    ],
    ["scanner", 1],
  ),
  copperWire: recipe("workbench", 1, [["copperIngot", 1]], ["copperWire", 2]),
  copperSheet: recipe("workbench", 1, [["copperIngot", 2]], ["copperSheet", 1]),
  woodenBeam: recipe("workbench", 1, [["wood", 2]], ["woodenBeam", 1]),
  wiredFrame: recipe(
    "workbench",
    1,
    [
      ["woodenBeam", 1],
      ["copperWire", 4],
    ],
    ["wiredFrame", 1],
  ),
  brickHousing: recipe(
    "workbench",
    1,
    [
      ["stoneBrick", 3],
      ["copperSheet", 2],
    ],
    ["brickHousing", 1],
  ),
});

const IDS: readonly unknown[] = RECIPE_IDS;

export function isRecipeId(value: unknown): value is RecipeId {
  return IDS.includes(value);
}
