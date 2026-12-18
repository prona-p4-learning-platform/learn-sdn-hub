import { type Entity, EntitySet } from "../../src/grid/entities";
import {
  INVENTORY_SLOTS,
  type Inventory,
  addItems,
  countOf,
  emptyInventory,
} from "../../src/items/inventory";
import {
  MAX_CRAFT_COUNT,
  craft,
  maxCraftable,
  workbenchInReach,
} from "../../src/rules/crafting";

// crafting (Stage 3 Task 3): instant (#77), from a recipe list (#110);
// hand recipes anywhere, workbench recipes with a workbench of the team in
// reach (#16, #153); all or nothing

const open = { unlocked: true, atWorkbench: true };

function holding(
  ...stacks: [Parameters<typeof addItems>[1], number][]
): Inventory {
  const inventory = emptyInventory();
  for (const [item, count] of stacks) addItems(inventory, item, count);
  return inventory;
}

describe("crafting", () => {
  it("takes the inputs and gives the output", () => {
    const inventory = holding(["wood", 10], ["stone", 2]);
    expect(craft(inventory, "stoneAxe", 1, open)).toBe("ok");
    expect(countOf(inventory, "wood")).toBe(6);
    expect(countOf(inventory, "stone")).toBe(0);
    expect(countOf(inventory, "stoneAxe")).toBe(1);
  });

  it("crafts several at once", () => {
    const inventory = holding(["wood", 7]);
    expect(maxCraftable(inventory, "woodenBeam")).toBe(3);
    expect(craft(inventory, "woodenBeam", 3, open)).toBe("ok");
    expect(countOf(inventory, "woodenBeam")).toBe(3);
    expect(countOf(inventory, "wood")).toBe(1);
    expect(MAX_CRAFT_COUNT).toBe(100);
  });

  it("refuses missing inputs and changes nothing", () => {
    const inventory = holding(["wood", 4], ["stone", 1]);
    expect(craft(inventory, "stoneAxe", 1, open)).toBe("craft.inputs");
    expect(craft(inventory, "woodenBeam", 3, open)).toBe("craft.inputs");
    expect(inventory).toEqual(holding(["wood", 4], ["stone", 1]));
  });

  it("refuses a locked recipe, and a workbench recipe away from a workbench", () => {
    const inventory = holding(["wood", 10], ["stone", 10], ["resin", 2]);
    expect(craft(inventory, "stoneAxe", 1, { ...open, unlocked: false })).toBe(
      "craft.locked",
    );
    expect(craft(inventory, "salve", 1, { ...open, atWorkbench: false })).toBe(
      "craft.station",
    );
    // hand recipes need no workbench
    expect(
      craft(inventory, "stonePickaxe", 1, { ...open, atWorkbench: false }),
    ).toBe("ok");
    expect(craft(inventory, "salve", 1, open)).toBe("ok");
    expect(countOf(inventory, "salve")).toBe(1);
  });

  it("refuses an output that does not fit, and changes nothing", () => {
    const inventory = holding(["copperIngot", 2]);
    for (let slot = 1; slot < INVENTORY_SLOTS; slot++) {
      inventory.slots[slot] = { item: "stone", count: 100 };
    }
    const before = structuredClone(inventory);
    expect(craft(inventory, "copperWire", 1, open)).toBe("inventory.full");
    expect(inventory).toEqual(before);
    // taking the last ingot frees its slot
    expect(craft(inventory, "copperWire", 2, open)).toBe("ok");
    expect(countOf(inventory, "copperWire")).toBe(4);
  });
});

describe("the workbench in reach (#110, #153)", () => {
  const M = 256;
  const bench = (entityId: number, teamId: number, x: number): Entity => ({
    entityId,
    kind: "workbench",
    cell: { x, y: 0, z: 0 },
    rotation: 0,
    height: 1,
    teamId,
    config: {},
  });

  it("is a workbench of the team within 5 m of the eyes", () => {
    const set = new EntitySet();
    set.add(bench(1, 1, 0));
    set.add(bench(2, 2, 3));
    set.add({ ...bench(3, 1, 30), kind: "furnace" });
    const eye = (x: number) => ({ x: x * M, y: M, z: M });
    expect(workbenchInReach(set, 1, eye(-4))).toBe(true);
    expect(workbenchInReach(set, 1, eye(-6))).toBe(false);
    expect(workbenchInReach(set, 2, eye(-1))).toBe(true);
    expect(workbenchInReach(set, 3, eye(0))).toBe(false);
    // a furnace is no workbench
    expect(workbenchInReach(set, 1, eye(30))).toBe(false);
    // the caller may give a longer reach
    expect(workbenchInReach(set, 1, eye(-6), 7 * M)).toBe(true);
  });

  it("finds a workbench across a region border", () => {
    const set = new EntitySet();
    set.add(bench(1, 1, 63));
    expect(workbenchInReach(set, 1, { x: 66 * M, y: M, z: M })).toBe(true);
  });
});
