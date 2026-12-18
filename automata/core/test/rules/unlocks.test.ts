import { RECIPES, RECIPE_IDS } from "../../src/catalog/recipes";
import {
  OPEN_TIER,
  pickaxeLevelAt,
  recipeLocks,
  recipeUnlocked,
  teamTier,
} from "../../src/rules/unlocks";

// unlocks (Stage 3 Task 3, #18, #64, #74, #141): per team; tiers 0 and 1
// are open from the start; hand recipes are available at once, the others
// once the team has obtained each input

const none = { tier: 1, obtained: new Set<string>() };

describe("unlocks", () => {
  it("open tiers 0 and 1 without a phase (#64)", () => {
    expect(OPEN_TIER).toBe(1);
    expect(teamTier()).toBe(1);
    expect(teamTier(2)).toBe(3);
  });

  it("have the hand recipes from the start", () => {
    for (const id of RECIPE_IDS) {
      expect([id, recipeUnlocked(id, none)]).toEqual([
        id,
        RECIPES[id].station === "hand",
      ]);
    }
  });

  it("unlock a workbench recipe once every input was obtained (#18, #74)", () => {
    expect(
      recipeUnlocked("salve", { tier: 1, obtained: new Set(["resin"]) }),
    ).toBe(true);
    const some = {
      tier: 1,
      obtained: new Set(["copperWire", "woodenBeam", "stone"]),
    };
    expect(recipeUnlocked("scanner", some)).toBe(false);
    expect(recipeLocks("scanner", some)).toEqual({
      tier: null,
      items: ["copperSheet"],
    });
    expect(recipeLocks("scanner", none)).toEqual({
      tier: null,
      items: ["copperWire", "copperSheet", "woodenBeam"],
    });
    expect(recipeLocks("stoneAxe", none)).toEqual({ tier: null, items: [] });
  });

  it("keep recipes above the team's tier locked (#64)", () => {
    const all = {
      tier: 0,
      obtained: new Set(["copperWire", "copperSheet", "woodenBeam"]),
    };
    expect(recipeUnlocked("scanner", all)).toBe(false);
    expect(recipeLocks("scanner", all)).toEqual({ tier: 1, items: [] });
    expect(
      recipeUnlocked("salve", { tier: 0, obtained: new Set(["resin"]) }),
    ).toBe(true);
  });

  it("let a pickaxe work at most at the team's tier (#141)", () => {
    expect(pickaxeLevelAt("stonePickaxe", 1)).toBe(0);
    expect(pickaxeLevelAt("stonePickaxe", 0)).toBe(0);
    expect(pickaxeLevelAt("stoneAxe", 1)).toBeUndefined();
    expect(pickaxeLevelAt("wood", 1)).toBeUndefined();
    expect(pickaxeLevelAt("stonePickaxe", -1)).toBeUndefined();
  });
});
