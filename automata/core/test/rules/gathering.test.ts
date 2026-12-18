import {
  DEPOSIT_KINDS,
  DepositKind,
  type Deposit,
} from "../../src/gen/deposits";
import { ObjectKind, type WorldObject } from "../../src/gen/objects";
import { ONE } from "../../src/math/fixed";
import {
  DEPOSIT_ITEMS,
  DEPOSIT_TARGET,
  FELL_MS,
  ROCK_YIELD,
  WALL_YIELD,
  gatherPlan,
  isPickUpKind,
  mineStepMs,
  parseTargetId,
  pickUpYield,
  targetId,
  treeYields,
} from "../../src/rules/gathering";

// gathering (Stage 3 Task 3): stones and branches picked up by hand (#13),
// trees felled with the axe (#103), rock and wall formations and solid
// deposits mined with a pickaxe of the right tier (#17, #84, #85)

function object(
  kind: number,
  id: string,
  ore: number | null = null,
): WorldObject {
  return {
    id,
    kind,
    x: 0,
    z: 0,
    groundQ: 0,
    yaw: 0,
    scale: ONE,
    biome: 0,
    ore,
  };
}

function deposit(kind: number): Deposit {
  return {
    id: "dep:1:-2:3",
    kind,
    purity: 1,
    x: 0,
    z: 0,
    groundQ: 0,
    cave: false,
    biome: 0,
  };
}

const tree = {
  kind: "object",
  object: object(ObjectKind.tree, "tree:0:0:7"),
} as const;
const rock = {
  kind: "object",
  object: object(ObjectKind.rock, "rock:0:0:1"),
} as const;
const thrumiteWall = {
  kind: "object",
  object: object(ObjectKind.wall, "wall:0:0:0", DepositKind.thrumite),
} as const;
const at = (kind: number) =>
  ({ kind: "deposit", deposit: deposit(kind) }) as const;

describe("targets", () => {
  it("are objects and deposits by id, in their canonical spelling", () => {
    expect(parseTargetId("stone:-3:4:12")).toEqual({
      kind: ObjectKind.stone,
      rx: -3,
      rz: 4,
      index: 12,
    });
    expect(parseTargetId("dep:5:-6:0")).toEqual({
      kind: DEPOSIT_TARGET,
      rx: 5,
      rz: -6,
      index: 0,
    });
    for (const id of [
      "dep:05:1:1",
      "dep:1:1",
      "ruin:0:0:0",
      "tree:0:0:-1",
      "",
    ]) {
      expect([id, parseTargetId(id)]).toEqual([id, null]);
    }
    expect(targetId({ kind: DEPOSIT_TARGET, rx: -1, rz: 2, index: 3 })).toBe(
      "dep:-1:2:3",
    );
    expect(targetId({ kind: ObjectKind.wall, rx: 0, rz: 0, index: 9 })).toBe(
      "wall:0:0:9",
    );
  });

  it("are picked up for stones and branches, held for the rest", () => {
    expect(isPickUpKind(ObjectKind.stone)).toBe(true);
    expect(isPickUpKind(ObjectKind.branch)).toBe(true);
    for (const kind of [
      ObjectKind.tree,
      ObjectKind.rock,
      ObjectKind.wall,
      DEPOSIT_TARGET,
    ]) {
      expect(isPickUpKind(kind)).toBe(false);
    }
  });
});

describe("picking up (#13)", () => {
  it("gives a stone for a loose stone and wood for a branch", () => {
    expect(pickUpYield(object(ObjectKind.stone, "stone:0:0:0"))).toEqual({
      item: "stone",
      count: 1,
    });
    expect(pickUpYield(object(ObjectKind.branch, "branch:0:0:0"))).toEqual({
      item: "wood",
      count: 1,
    });
    expect(pickUpYield(object(ObjectKind.tree, "tree:0:0:0"))).toBeNull();
  });
});

describe("felling (#103, #144)", () => {
  it("takes 6 s with the axe and drops 6 wood, saplings and resin", () => {
    expect(FELL_MS).toBe(6000);
    expect(gatherPlan(tree, "stoneAxe", 1)).toEqual({
      action: "fell",
      stepMs: 6000,
      yields: treeYields("tree:0:0:7"),
      total: 1,
    });
    const yields = treeYields("tree:0:0:7");
    expect(yields[0]).toEqual({ item: "wood", count: 6 });
    expect(yields[1].item).toBe("sapling");
    expect(yields[2]).toEqual({ item: "resin", count: 1 });
  });

  it("drops a second sapling for about half the trees, the same each time", () => {
    let twice = 0;
    for (let i = 0; i < 1000; i++) {
      const id = `tree:${i % 7}:${-(i % 5)}:${i}`;
      const saplings = treeYields(id)[1].count;
      expect([1, 2]).toContain(saplings);
      expect(treeYields(id)[1].count).toBe(saplings);
      if (saplings === 2) twice++;
    }
    expect(twice).toBeGreaterThan(400);
    expect(twice).toBeLessThan(600);
  });

  it("needs the axe in hand", () => {
    expect(gatherPlan(tree, null, 1)).toBe("gather.tool");
    expect(gatherPlan(tree, "stonePickaxe", 1)).toBe("gather.tool");
    expect(gatherPlan(tree, "wood", 1)).toBe("gather.tool");
  });
});

describe("mining (#17, #85, #103)", () => {
  it("takes 2 s per item at the minimum tier, 25 % less per tier above, at least 1 s", () => {
    expect([0, 1, 2, 3, 4, 10].map(mineStepMs)).toEqual([
      2000, 1500, 1125, 1000, 1000, 1000,
    ]);
  });

  it("mines 15 stone from a rock formation with any pickaxe", () => {
    expect(ROCK_YIELD).toBe(15);
    expect(gatherPlan(rock, "stonePickaxe", 1)).toEqual({
      action: "mine",
      stepMs: 2000,
      yields: [{ item: "stone", count: 1 }],
      total: 15,
    });
    expect(gatherPlan(rock, "stoneAxe", 1)).toBe("gather.tool");
    expect(gatherPlan(rock, null, 1)).toBe("gather.tool");
  });

  it("refuses wall formations above the pickaxe's tier", () => {
    expect(WALL_YIELD).toBe(10);
    expect(gatherPlan(thrumiteWall, "stonePickaxe", 1)).toBe("gather.tier");
  });

  it("mines solid deposits without end: copper ore with the stone pickaxe, not iron ore", () => {
    expect(gatherPlan(at(DepositKind.copperOre), "stonePickaxe", 1)).toEqual({
      action: "mine",
      stepMs: 2000,
      yields: [{ item: "copperOre", count: 1 }],
      total: null,
    });
    expect(gatherPlan(at(DepositKind.stone), "stonePickaxe", 1)).toEqual(
      expect.objectContaining({ stepMs: 2000, total: null }),
    );
    // non-tiered deposits take any pickaxe, also before their tier (#64)
    expect(gatherPlan(at(DepositKind.limestone), "stonePickaxe", 1)).toEqual(
      expect.objectContaining({ yields: [{ item: "limestone", count: 1 }] }),
    );
    expect(gatherPlan(at(DepositKind.ironOre), "stonePickaxe", 1)).toBe(
      "gather.tier",
    );
    expect(gatherPlan(at(DepositKind.coal), "stoneAxe", 1)).toBe("gather.tool");
  });

  it("leaves wells and vents to pumps and extractors (#84, #93)", () => {
    for (const kind of [
      DepositKind.waterWell,
      DepositKind.crudeOil,
      DepositKind.naturalGas,
      DepositKind.geothermalVent,
    ]) {
      expect(gatherPlan(at(kind), "stonePickaxe", 1)).toBe("gather.notSolid");
    }
  });

  it("knows the item of every solid deposit", () => {
    for (const name of DEPOSIT_KINDS) {
      const item = DEPOSIT_ITEMS[name];
      const fluid = ["waterWell", "crudeOil", "naturalGas", "geothermalVent"];
      expect([name, item === null]).toEqual([name, fluid.includes(name)]);
    }
  });

  it("works at most at the team's tier (#141)", () => {
    // a team below tier 0 has no pickaxe at all
    expect(gatherPlan(rock, "stonePickaxe", -1)).toBe("gather.tool");
  });
});
