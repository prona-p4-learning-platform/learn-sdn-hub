import { BUILDING_IDS, type BuildingId } from "../../src/catalog/shapes";
import type { Entity } from "../../src/grid/entities";
import {
  type Inventory,
  addItems,
  countOf,
  emptyInventory,
} from "../../src/items/inventory";
import {
  addAll,
  buildingPlaceable,
  buildingTier,
  canPay,
  mergeAmounts,
  pay,
  placeCost,
  placeableBuildings,
  refundOf,
} from "../../src/rules/costs";
import {
  CRATE_KIND,
  crateConfig,
  crateItems,
  isCrate,
  takeFromCrate,
} from "../../src/rules/crates";
import { limitRefusal } from "../../src/rules/limits";
import { mayChange, protectionRefusal } from "../../src/rules/protection";

// costs, refunds, crates, protection and limits (Stage 3 Task 4)

function entity(kind: BuildingId, teamId = 1, config = {}): Entity {
  return {
    entityId: 1,
    kind,
    cell: { x: 0, y: 0, z: 0 },
    rotation: 0,
    height: kind === "woodenSupport" ? 4 : 1,
    teamId,
    config,
  };
}

function holding(...items: [string, number][]): Inventory {
  const inventory = emptyInventory();
  for (const [item, count] of items) {
    addItems(inventory, item as never, count);
  }
  return inventory;
}

// fills every slot with stacks of a full item, so nothing else fits
function full(): Inventory {
  const inventory = emptyInventory();
  addItems(inventory, "resin", 40 * 100);
  return inventory;
}

describe("costs (#1, #4, #56, #230)", () => {
  it("lists the tier 0 and 1 buildings but the engine link and runs", () => {
    expect(placeableBuildings(BUILDING_IDS)).toEqual([
      "furnace",
      "burnerExtractor",
      "woodenSupport",
      "verticalBelt",
      "splitter",
      "merger",
      "itemSink",
      "woodenChest",
      "workbench",
      "foundation",
      "ramp",
      "wall",
      "roof",
      "stairs",
      "railing",
      "lantern",
    ]);
    expect(buildingPlaceable("engineLink")).toBe(false);
    expect(buildingPlaceable("dismantleCrate")).toBe(false);
    expect(buildingTier("furnace")).toBe(0);
    expect(buildingTier("foundation")).toBe(1);
    expect(buildingTier("dismantleCrate")).toBeNull();
    // belts are dragged, not placed, and have a tier all the same
    expect(buildingPlaceable("beltT1")).toBe(false);
    expect(buildingTier("beltT1")).toBe(1);
  });

  it("costs per piece, or per metre of height", () => {
    expect(placeCost("woodenSupport", 6)).toEqual([{ item: "wood", count: 2 }]);
    expect(placeCost("verticalBelt", 3)).toEqual([
      { item: "copperSheet", count: 6 },
    ]);
    expect(placeCost("dismantleCrate")).toEqual([]);
  });

  it("pays all or nothing", () => {
    const inventory = holding(["stoneBrick", 3], ["wood", 5]);
    const cost = placeCost("foundation");
    expect(canPay(inventory, cost)).toBe(false);
    expect(pay(inventory, cost)).toBe(false);
    expect(countOf(inventory, "stoneBrick")).toBe(3);
    addItems(inventory, "stoneBrick", 1);
    expect(pay(inventory, cost)).toBe(true);
    expect(countOf(inventory, "stoneBrick")).toBe(0);
    expect(countOf(inventory, "wood")).toBe(5);
  });

  it("refunds the whole cost and returns what does not fit (#4, #94)", () => {
    expect(refundOf(entity("burnerExtractor"))).toEqual([
      { item: "stoneBrick", count: 8 },
      { item: "copperSheet", count: 4 },
      { item: "copperWire", count: 4 },
    ]);
    const inventory = full();
    expect(addAll(inventory, refundOf(entity("workbench")))).toEqual([
      { item: "wood", count: 10 },
    ]);
    const room = holding();
    expect(addAll(room, refundOf(entity("workbench")))).toEqual([]);
    expect(countOf(room, "wood")).toBe(10);
  });

  it("merges amounts of the same item", () => {
    expect(
      mergeAmounts([
        { item: "stone", count: 1 },
        { item: "wood", count: 2 },
        { item: "stone", count: 3 },
        { item: "resin", count: 0 },
      ]),
    ).toEqual([
      { item: "stone", count: 4 },
      { item: "wood", count: 2 },
    ]);
  });
});

describe("dismantle crates (#89, #94)", () => {
  it("keeps its items in its configuration", () => {
    const crate = {
      ...entity(CRATE_KIND),
      config: crateConfig([
        { item: "wood", count: 4 },
        { item: "wood", count: 6 },
      ]),
    };
    expect(isCrate(crate)).toBe(true);
    expect(crateItems(crate)).toEqual([{ item: "wood", count: 10 }]);
  });

  it("reads nothing from a configuration it does not know", () => {
    for (const items of [
      undefined,
      "wood",
      [{ item: "nothing", count: 1 }],
      [{ item: "wood", count: 0 }],
      [{ item: "wood", count: 1.5 }],
      [null],
    ]) {
      const config = items === undefined ? {} : { items };
      expect(crateItems(entity(CRATE_KIND, 1, config as never))).toEqual([]);
    }
  });

  it("gives what fits and keeps the rest", () => {
    const crate = {
      ...entity(CRATE_KIND),
      config: crateConfig([{ item: "stone", count: 30 }]),
    };
    const inventory = full();
    expect(takeFromCrate(inventory, crate)).toEqual([
      { item: "stone", count: 30 },
    ]);
    inventory.slots[39] = null;
    expect(takeFromCrate(inventory, crate)).toEqual([]);
    expect(countOf(inventory, "stone")).toBe(30);
  });
});

describe("protection (#24, #72, #133)", () => {
  const own = entity("furnace", 1);
  const theirs = entity("furnace", 2);
  const publicChest = entity("woodenChest", 2, { public: true });

  it("lets the own team change its buildings", () => {
    expect(mayChange({ teamId: 1, worldOwner: false }, own)).toBe(true);
  });

  it("protects another team's buildings, public containers too", () => {
    const other = { teamId: 1, worldOwner: false };
    expect(protectionRefusal(other, theirs)).toBe("protected");
    expect(protectionRefusal(other, publicChest)).toBe("protected");
  });

  it("gives the world owner every building", () => {
    const owner = { teamId: 1, worldOwner: true };
    expect(protectionRefusal(owner, theirs)).toBeNull();
    expect(protectionRefusal(owner, publicChest)).toBeNull();
  });

  it("gives a platform admin no rights of their own", () => {
    // a platform admin who is not the world owner is a player like others
    const admin = { teamId: 3, worldOwner: false };
    expect(protectionRefusal(admin, own)).toBe("protected");
  });
});

describe("limits (#87, #139)", () => {
  const limits = { perPlayer: 2, perTeam: 3, perWorld: 5 };

  it("refuses at each cap", () => {
    expect(limitRefusal({ player: 1, team: 2, world: 4 }, limits)).toBeNull();
    expect(limitRefusal({ player: 2, team: 2, world: 4 }, limits)).toBe(
      "limit.player",
    );
    expect(limitRefusal({ player: 1, team: 3, world: 4 }, limits)).toBe(
      "limit.team",
    );
    expect(limitRefusal({ player: 1, team: 2, world: 5 }, limits)).toBe(
      "limit.world",
    );
  });

  it("counts every piece of a drag (#167)", () => {
    const counts = { player: 0, team: 1, world: 1 };
    expect(limitRefusal(counts, limits, 2)).toBeNull();
    expect(limitRefusal(counts, limits, 3)).toBe("limit.player");
    expect(limitRefusal(counts, { ...limits, perPlayer: 9 }, 3)).toBe(
      "limit.team",
    );
  });

  it("refuses above a lowered limit and keeps what stands", () => {
    // the counts can be above a lowered limit: nothing is removed
    expect(limitRefusal({ player: 9, team: 9, world: 9 }, limits)).toBe(
      "limit.player",
    );
  });
});
