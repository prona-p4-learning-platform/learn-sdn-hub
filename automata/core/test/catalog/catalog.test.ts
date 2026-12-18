import {
  BUILDING_COSTS,
  RUN_COSTS,
  buildingCost,
} from "../../src/catalog/buildings";
import {
  ITEMS,
  ITEM_IDS,
  type ItemId,
  isItemId,
  isSuit,
  stackSize,
} from "../../src/catalog/items";
import { RECIPES, RECIPE_IDS, isRecipeId } from "../../src/catalog/recipes";
import { BUILDING_IDS, BUILDING_SHAPES } from "../../src/catalog/shapes";
import {
  ORE_TIERS,
  PICKAXE_LEVELS,
  levelMines,
  pickaxeMines,
} from "../../src/catalog/tiers";

// the tier 0-1 subset of the catalogue in code (Stage 3 plan, global
// constraints): items, hand and workbench recipes, building costs and the
// harvest tiers of #17. Stage 4 Task 1 completes it (#131).

describe("items", () => {
  it("has a spec for every id and nothing else", () => {
    expect(Object.keys(ITEMS).sort()).toEqual([...ITEM_IDS].sort());
    expect(new Set(ITEM_IDS).size).toBe(ITEM_IDS.length);
  });

  it("uses the catalogue's stack sizes (#112)", () => {
    const expected: Partial<Record<ItemId, number>> = {
      wood: 100,
      resin: 100,
      sapling: 50,
      stone: 100,
      copperOre: 100,
      coal: 100,
      salve: 50,
      stoneAxe: 1,
      stonePickaxe: 1,
      scanner: 1,
      copperIngot: 100,
      stoneBrick: 100,
      charcoal: 100,
      copperWire: 100,
      copperSheet: 100,
      woodenBeam: 100,
      wiredFrame: 10,
      brickHousing: 10,
      heatSuit: 1,
      coldSuit: 1,
      ironOre: 100,
      limestone: 100,
      thrumite: 100,
      sulfur: 100,
      pyrelithOre: 100,
      sand: 100,
      rimeglass: 100,
      ice: 100,
    };
    for (const id of ITEM_IDS) {
      expect([id, stackSize(id)]).toEqual([id, expected[id]]);
    }
  });

  // the raw resources of later tiers, so every solid deposit and wall
  // formation yields an item (Task 3)
  const laterResources: Partial<Record<ItemId, number>> = {
    ironOre: 2,
    limestone: 2,
    thrumite: 3,
    sulfur: 3,
    pyrelithOre: 4,
    sand: 4,
    rimeglass: 5,
    ice: 5,
  };

  it("keeps to tiers 0 and 1, except the suits of the suit slot (#145) and raw resources", () => {
    for (const id of ITEM_IDS) {
      if (isSuit(id)) {
        expect(ITEMS[id].tier).toBeGreaterThanOrEqual(4);
      } else if (laterResources[id] !== undefined) {
        expect([id, ITEMS[id].tier, ITEMS[id].kind]).toEqual([
          id,
          laterResources[id],
          "resource",
        ]);
      } else {
        expect([id, ITEMS[id].tier <= 1]).toEqual([id, true]);
      }
    }
    expect(ITEM_IDS.filter(isSuit)).toEqual(["heatSuit", "coldSuit"]);
  });

  it("takes only its own ids, nothing from Object.prototype", () => {
    expect(isItemId("wood")).toBe(true);
    expect(isItemId("constructor")).toBe(false);
    expect(isItemId("toString")).toBe(false);
    expect(isItemId("ironOre")).toBe(true);
    expect(isItemId("ironPlate")).toBe(false);
    expect(isItemId(3)).toBe(false);
  });
});

describe("recipes", () => {
  it("has a spec for every id and nothing else", () => {
    expect(Object.keys(RECIPES).sort()).toEqual([...RECIPE_IDS].sort());
    expect(isRecipeId("constructor")).toBe(false);
    expect(isRecipeId("stoneAxe")).toBe(true);
  });

  it("uses only items that exist, in whole positive amounts", () => {
    for (const id of RECIPE_IDS) {
      const recipe = RECIPES[id];
      for (const { item, count } of [...recipe.inputs, recipe.output]) {
        expect([id, item, isItemId(item)]).toEqual([id, item, true]);
        expect(Number.isInteger(count) && count > 0).toBe(true);
      }
      expect(recipe.inputs.length).toBeGreaterThan(0);
    }
  });

  it("makes stone tools by hand and the rest at the workbench (catalogue sections 3, 4)", () => {
    expect(RECIPES.stoneAxe).toEqual({
      station: "hand",
      tier: 0,
      inputs: [
        { item: "wood", count: 4 },
        { item: "stone", count: 2 },
      ],
      output: { item: "stoneAxe", count: 1 },
    });
    expect(RECIPES.stonePickaxe.inputs).toEqual([
      { item: "wood", count: 4 },
      { item: "stone", count: 3 },
    ]);
    expect(RECIPES.copperWire).toEqual({
      station: "workbench",
      tier: 1,
      inputs: [{ item: "copperIngot", count: 1 }],
      output: { item: "copperWire", count: 2 },
    });
    expect(RECIPES.brickHousing.inputs).toEqual([
      { item: "stoneBrick", count: 3 },
      { item: "copperSheet", count: 2 },
    ]);
    const byStation = (station: string) =>
      RECIPE_IDS.filter((id) => RECIPES[id].station === station).sort();
    expect(byStation("hand")).toEqual(["stoneAxe", "stonePickaxe"]);
    expect(byStation("workbench")).toEqual(
      [
        "brickHousing",
        "copperSheet",
        "copperWire",
        "salve",
        "scanner",
        "wiredFrame",
        "woodenBeam",
      ].sort(),
    );
  });

  it("gives each recipe the tier of its output", () => {
    for (const id of RECIPE_IDS) {
      expect([id, RECIPES[id].tier]).toEqual([
        id,
        ITEMS[RECIPES[id].output.item].tier,
      ]);
    }
  });
});

describe("building costs", () => {
  // every tier 0-1 building of the catalogue (#230), the engine link
  // included, which Stage 4 places (#64)
  const tierZeroAndOne = [
    "workbench",
    "woodenChest",
    "woodenSupport",
    "furnace",
    "engineLink",
    "foundation",
    "ramp",
    "wall",
    "roof",
    "stairs",
    "railing",
    "lantern",
    "verticalBelt",
    "splitter",
    "merger",
    "itemSink",
    "burnerExtractor",
  ].sort();

  it("gives every tier 0-1 building a shape and a cost", () => {
    expect(Object.keys(BUILDING_COSTS).sort()).toEqual(tierZeroAndOne);
    for (const id of tierZeroAndOne) {
      expect(BUILDING_IDS).toContain(id);
      expect(BUILDING_SHAPES[id as keyof typeof BUILDING_SHAPES]).toBeDefined();
    }
  });

  it("uses the catalogue's costs (sections 2, 5, 6 and 8)", () => {
    expect(BUILDING_COSTS.workbench).toEqual({
      tier: 0,
      per: "piece",
      cost: [{ item: "wood", count: 10 }],
    });
    expect(BUILDING_COSTS.furnace?.cost).toEqual([
      { item: "stone", count: 20 },
    ]);
    expect(BUILDING_COSTS.woodenChest?.cost).toEqual([
      { item: "wood", count: 8 },
    ]);
    expect(BUILDING_COSTS.foundation?.cost).toEqual([
      { item: "stoneBrick", count: 4 },
    ]);
    expect(BUILDING_COSTS.burnerExtractor?.cost).toEqual([
      { item: "stoneBrick", count: 8 },
      { item: "copperSheet", count: 4 },
      { item: "copperWire", count: 4 },
    ]);
    // a vertical belt costs twice its belt per metre
    expect(BUILDING_COSTS.verticalBelt).toEqual({
      tier: 1,
      per: "metre",
      cost: [{ item: "copperSheet", count: 2 }],
    });
    expect(RUN_COSTS.beltT1).toEqual({
      tier: 1,
      per: "metre",
      cost: [{ item: "copperSheet", count: 1 }],
    });
  });

  it("looks costs up without reaching Object.prototype", () => {
    expect(buildingCost("workbench")).toEqual(BUILDING_COSTS.workbench);
    expect(buildingCost("constructor")).toBeNull();
    expect(buildingCost("refinery")).toBeNull();
  });

  it("costs only items of the building's tier or below", () => {
    for (const [id, spec] of [
      ...Object.entries(BUILDING_COSTS),
      ...Object.entries(RUN_COSTS),
    ]) {
      for (const { item, count } of spec.cost) {
        expect([id, item, ITEMS[item].tier <= spec.tier]).toEqual([
          id,
          item,
          true,
        ]);
        expect(Number.isInteger(count) && count > 0).toBe(true);
      }
    }
  });
});

describe("harvest tiers (#17)", () => {
  it("mines an ore of tier N with a pickaxe of level N - 1 or higher", () => {
    expect(levelMines(0, 0)).toBe(true);
    expect(levelMines(0, 1)).toBe(true);
    expect(levelMines(0, 2)).toBe(false);
    expect(levelMines(1, 2)).toBe(true);
  });

  it("knows the stone pickaxe and the tiered ores", () => {
    expect(PICKAXE_LEVELS).toEqual({ stonePickaxe: 0 });
    expect(ORE_TIERS).toEqual({
      copperOre: 1,
      ironOre: 2,
      thrumite: 3,
      pyrelithOre: 4,
      rimeglass: 5,
    });
    expect(pickaxeMines("stonePickaxe", "ironOre")).toBe(false);
    expect(pickaxeMines("stonePickaxe", "limestone")).toBe(true);
    expect(pickaxeMines("stonePickaxe", "copperOre")).toBe(true);
    // non-tiered deposits take any pickaxe
    expect(pickaxeMines("stonePickaxe", "stone")).toBe(true);
    expect(pickaxeMines("stonePickaxe", "coal")).toBe(true);
    // an axe is no pickaxe
    expect(pickaxeMines("stoneAxe", "stone")).toBe(false);
  });
});
