// Costs and tiers of the tier 0-1 buildings (catalogue sections 2, 5, 6 and
// 8; #230), paid from the inventory on placement and refunded on removal
// (spec section 12). Every building here has a shape in shapes.ts. The
// engine link has its cost here but is placed from Stage 4 on (#64). Belt
// runs are no building of their own (#167): RUN_COSTS gives their cost per
// metre, and a vertical belt costs twice its belt's.

import type { ItemAmount, ItemId } from "./items";
import type { BuildingId } from "./shapes";

export interface BuildingCost {
  readonly tier: number;
  // "metre": the cost of each metre of a run or of a piece's height
  readonly per: "piece" | "metre";
  readonly cost: readonly ItemAmount[];
}

function cost(
  tier: number,
  amounts: [ItemId, number][],
  per: "piece" | "metre" = "piece",
): BuildingCost {
  return {
    tier,
    per,
    cost: amounts.map(([item, count]) => ({ item, count })),
  };
}

// The constructor (tier 2) has no cost here, and an object without its own
// "constructor" finds Object.prototype's: look costs up with buildingCost.
type CostedId = Exclude<BuildingId, "constructor" | "beltT1">;

const costs: Partial<Record<CostedId, BuildingCost>> = {
  // tier 0
  workbench: cost(0, [["wood", 10]]),
  woodenChest: cost(0, [["wood", 8]]),
  woodenSupport: cost(0, [["wood", 2]]),
  furnace: cost(0, [["stone", 20]]),
  // tier 1: building pieces (section 8)
  engineLink: cost(1, [
    ["stoneBrick", 30],
    ["copperSheet", 20],
    ["copperWire", 20],
    ["woodenBeam", 10],
  ]),
  foundation: cost(1, [["stoneBrick", 4]]),
  ramp: cost(1, [["stoneBrick", 4]]),
  wall: cost(1, [["stoneBrick", 4]]),
  roof: cost(1, [
    ["woodenBeam", 2],
    ["copperSheet", 2],
  ]),
  stairs: cost(1, [["stoneBrick", 6]]),
  railing: cost(1, [["woodenBeam", 1]]),
  lantern: cost(1, [
    ["woodenBeam", 1],
    ["copperWire", 1],
  ]),
  // tier 1: logistics (section 6) and the burner extractor (section 2)
  verticalBelt: cost(1, [["copperSheet", 2]], "metre"),
  splitter: cost(1, [
    ["copperSheet", 2],
    ["copperWire", 2],
  ]),
  merger: cost(1, [
    ["copperSheet", 2],
    ["copperWire", 2],
  ]),
  itemSink: cost(1, [
    ["stoneBrick", 4],
    ["copperSheet", 2],
  ]),
  burnerExtractor: cost(1, [
    ["stoneBrick", 8],
    ["copperSheet", 4],
    ["copperWire", 4],
  ]),
};

export const BUILDING_COSTS: Readonly<Partial<Record<CostedId, BuildingCost>>> =
  Object.freeze(costs);

// the cost of a building, or null for one this stage cannot place
export function buildingCost(id: BuildingId): BuildingCost | null {
  return Object.prototype.hasOwnProperty.call(costs, id)
    ? (costs[id as CostedId] ?? null)
    : null;
}

export const RUN_IDS = ["beltT1"] as const;

export type RunId = (typeof RUN_IDS)[number];

export const RUN_COSTS: Readonly<Record<RunId, BuildingCost>> = Object.freeze({
  beltT1: cost(1, [["copperSheet", 1]], "metre"),
});
