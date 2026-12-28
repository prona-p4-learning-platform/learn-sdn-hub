import type { ItemId } from "../../src/catalog/items";
import type { BuildingId } from "../../src/catalog/shapes";
import type { Entity, EntityConfig } from "../../src/grid/entities";
import {
  type Inventory,
  SUIT_SLOT,
  addItems,
  countOf,
  emptyInventory,
} from "../../src/items/inventory";
import {
  type ContainerActor,
  PILE_KIND,
  PILE_SLOTS,
  type Slots,
  accessConfig,
  accessRefusal,
  containerAccess,
  containerRights,
  containerType,
  emptySlots,
  isEmptySlots,
  openRefusal,
  pileConfig,
  putRefusal,
  putStack,
  removesPrivate,
  slotItems,
  stacksOf,
  takeAllStacks,
  takeRefusal,
  takeStack,
} from "../../src/rules/containers";
import { CRATE_KIND } from "../../src/rules/crates";

// chests, ground piles and crates (Stage 3 Task 6): who opens, takes, puts
// and configures (#24, #28, #31, #32, #72, #93, #133), and moving stacks

function entity(
  kind: BuildingId,
  config: EntityConfig = {},
): Pick<Entity, "kind" | "teamId" | "config"> {
  return { kind, teamId: 1, config };
}

const teamChest = entity("woodenChest");
const privateChest = entity("woodenChest", { access: "private" });
const publicChest = entity("woodenChest", { access: "public" });
const pile = entity(PILE_KIND);
const crate = entity(CRATE_KIND);

const nobody: ContainerActor = {
  teamId: 2,
  worldOwner: false,
  platformAdmin: false,
  owner: false,
};
const mate: ContainerActor = { ...nobody, teamId: 1 };
const owner: ContainerActor = { ...mate, owner: true };
const worldOwner: ContainerActor = { ...nobody, worldOwner: true };
const platformAdmin: ContainerActor = { ...nobody, platformAdmin: true };
const formerOwner: ContainerActor = { ...nobody, owner: true };

// the rights as letters: open, take, put, configure
function rights(
  actor: ContainerActor,
  container: Pick<Entity, "kind" | "teamId" | "config">,
): string {
  const r = containerRights(actor, container);
  return [r.open && "o", r.take && "t", r.put && "p", r.configure && "c"]
    .filter(Boolean)
    .join("");
}

function holding(...items: [ItemId, number][]): Inventory {
  const inventory = emptyInventory();
  for (const [item, count] of items) addItems(inventory, item, count);
  return inventory;
}

describe("container kinds", () => {
  it("are chests, piles and crates", () => {
    expect(containerType("woodenChest")).toBe("chest");
    expect(containerType(PILE_KIND)).toBe("pile");
    expect(containerType(CRATE_KIND)).toBe("crate");
    expect(containerType("furnace")).toBeNull();
    // an id Object.prototype knows as well
    expect(containerType("constructor")).toBeNull();
  });

  it("have 16 slots in a wooden chest and 40 in a pile (#140, #142)", () => {
    expect(emptySlots("woodenChest")).toHaveLength(16);
    expect(emptySlots(PILE_KIND)).toHaveLength(40);
    expect(PILE_SLOTS).toBe(40);
    expect(emptySlots(CRATE_KIND)).toEqual([]);
  });
});

describe("rights (#24, #28, #31, #72, #133)", () => {
  it.each([
    // [chest, member, its owner, stranger, world owner, platform admin]
    ["team", teamChest, "otpc", "otpc", "", "otpc", "o"],
    ["private", privateChest, "", "otpc", "", "", "o"],
    ["public", publicChest, "otpc", "otpc", "otp", "otpc", "otp"],
    ["pile", pile, "otp", "otp", "otp", "otp", "otp"],
    ["crate", crate, "ot", "ot", "", "ot", "o"],
  ])("of a %s", (_, container, member, own, stranger, world, admin) => {
    expect(rights(mate, container)).toBe(member);
    expect(rights(owner, container)).toBe(own);
    expect(rights(nobody, container)).toBe(stranger);
    expect(rights(worldOwner, container)).toBe(world);
    expect(rights(platformAdmin, container)).toBe(admin);
  });

  it("let a former member empty their private container (#93)", () => {
    expect(rights(formerOwner, privateChest)).toBe("ot");
    expect(putRefusal(formerOwner, privateChest)).toBe("container.takeOnly");
  });

  it("name the reason of a refusal", () => {
    expect(openRefusal(nobody, teamChest)).toBe("protected");
    expect(openRefusal(mate, privateChest)).toBe("container.private");
    expect(openRefusal(worldOwner, privateChest)).toBe("container.private");
    expect(openRefusal(platformAdmin, privateChest)).toBeNull();
    expect(takeRefusal(platformAdmin, privateChest)).toBe("container.readOnly");
    expect(putRefusal(platformAdmin, teamChest)).toBe("container.readOnly");
    expect(putRefusal(mate, crate)).toBe("container.takeOnly");
    expect(takeRefusal(nobody, crate)).toBe("protected");
    expect(takeRefusal(nobody, publicChest)).toBeNull();
  });
});

describe("the access setting", () => {
  it("is the team's unless the configuration says otherwise", () => {
    expect(containerAccess(teamChest)).toBe("team");
    expect(containerAccess(entity("woodenChest", { access: "x" }))).toBe(
      "team",
    );
    expect(containerAccess(privateChest)).toBe("private");
    expect(containerAccess(pile)).toBe("public");
    // a crate has no setting
    expect(containerAccess(entity(CRATE_KIND, { access: "public" }))).toBe(
      "team",
    );
    expect(accessConfig({}, "public")).toEqual({ access: "public" });
    expect(accessConfig({ access: "public" }, "team")).toEqual({});
  });

  it("changes for its team and the world owner; private only for the owner", () => {
    const none: Slots = emptySlots("woodenChest");
    expect(accessRefusal(mate, teamChest, "public", none)).toBeNull();
    expect(accessRefusal(nobody, publicChest, "team", none)).toBe("protected");
    expect(accessRefusal(worldOwner, teamChest, "public", none)).toBeNull();
    // private to someone outside the team would take it from the team
    expect(accessRefusal(worldOwner, teamChest, "private", none)).toBe(
      "protected",
    );
    expect(accessRefusal(mate, teamChest, "private", none)).toBeNull();
    for (const other of [mate, worldOwner, platformAdmin]) {
      expect(accessRefusal(other, privateChest, "team", none)).toBe(
        "container.private",
      );
    }
    expect(accessRefusal(owner, privateChest, "team", none)).toBeNull();
    expect(accessRefusal(mate, crate, "public", none)).toBe("build.config");
  });

  it("keeps a chest with engine parts from going public (#141)", () => {
    const slots = emptySlots("woodenChest");
    slots[3] = { item: "wiredFrame", count: 1 };
    expect(accessRefusal(mate, teamChest, "public", slots)).toBe(
      "container.bound",
    );
    expect(accessRefusal(mate, teamChest, "private", slots)).toBeNull();
  });
});

describe("removing a container (#32)", () => {
  const admin = { teamAdmin: true };
  const member = { teamAdmin: false };

  it("keeps what is in it for its owner and for chests that are not private", () => {
    const kept = { ok: true, destroys: false };
    expect(removesPrivate({ ...mate, ...member }, teamChest)).toEqual(kept);
    expect(removesPrivate({ ...owner, ...member }, privateChest)).toEqual(kept);
    expect(removesPrivate({ ...worldOwner, ...member }, publicChest)).toEqual(
      kept,
    );
  });

  it("destroys it for the world owner and the team's admins", () => {
    const destroyed = { ok: true, destroys: true };
    expect(removesPrivate({ ...mate, ...admin }, privateChest)).toEqual(
      destroyed,
    );
    expect(removesPrivate({ ...worldOwner, ...member }, privateChest)).toEqual(
      destroyed,
    );
  });

  it("refuses other members, other teams and a former owner", () => {
    expect(removesPrivate({ ...mate, ...member }, privateChest)).toEqual({
      ok: false,
      code: "container.private",
    });
    for (const actor of [nobody, platformAdmin, formerOwner]) {
      expect(removesPrivate({ ...actor, ...admin }, privateChest)).toEqual({
        ok: false,
        code: "protected",
      });
    }
  });
});

describe("moving stacks", () => {
  it("takes and puts a stack wherever it fits", () => {
    const slots = emptySlots("woodenChest");
    const inventory = holding(["wood", 30], ["stone", 5]);
    expect(putStack(inventory, 0, slots, teamChest, null)).toBe("ok");
    expect(slotItems(slots)).toEqual([{ item: "wood", count: 30 }]);
    expect(inventory.slots[0]).toBeNull();
    expect(takeStack(slots, teamChest, 0, inventory, null, 10)).toBe("ok");
    expect(slotItems(slots)).toEqual([{ item: "wood", count: 20 }]);
    expect(countOf(inventory, "wood")).toBe(10);
  });

  it("puts into a slot, merges and swaps whole stacks", () => {
    const slots = emptySlots("woodenChest");
    const inventory = holding(["wood", 80], ["stone", 5]);
    expect(putStack(inventory, 0, slots, teamChest, 15, 50)).toBe("ok");
    expect(slots[15]).toEqual({ item: "wood", count: 50 });
    expect(inventory.slots[0]).toEqual({ item: "wood", count: 30 });
    slots[15] = { item: "wood", count: 90 };
    expect(putStack(inventory, 0, slots, teamChest, 15)).toBe("ok");
    expect(slots[15]).toEqual({ item: "wood", count: 100 });
    expect(inventory.slots[0]).toEqual({ item: "wood", count: 20 });
    // full
    expect(putStack(inventory, 0, slots, teamChest, 15)).toBe(
      "inventory.occupied",
    );
    // another item: a whole stack swaps, a part does not
    expect(putStack(inventory, 1, slots, teamChest, 15, 2)).toBe(
      "inventory.occupied",
    );
    expect(putStack(inventory, 1, slots, teamChest, 15)).toBe("ok");
    expect(slots[15]).toEqual({ item: "stone", count: 5 });
    expect(inventory.slots[1]).toEqual({ item: "wood", count: 100 });
  });

  it("refuses empty slots, too many items and slots it does not have", () => {
    const slots = emptySlots("woodenChest");
    const inventory = holding(["wood", 5]);
    expect(putStack(inventory, 9, slots, teamChest, null)).toBe(
      "inventory.empty",
    );
    expect(takeStack(slots, teamChest, 99, inventory, null)).toBe(
      "inventory.empty",
    );
    expect(putStack(inventory, 0, slots, teamChest, null, 6)).toBe(
      "inventory.count",
    );
    expect(putStack(inventory, 0, slots, teamChest, 16)).toBe(
      "inventory.occupied",
    );
    expect(countOf(inventory, "wood")).toBe(5);
    expect(slots).toHaveLength(16);
  });

  it("says when nothing fits", () => {
    const slots: Slots = emptySlots("woodenChest").map(() => ({
      item: "stone" as const,
      count: 100,
    }));
    const inventory = holding(["wood", 5]);
    expect(putStack(inventory, 0, slots, teamChest, null)).toBe(
      "container.full",
    );
    const full = holding(["resin", 4000]);
    expect(takeStack(slots, teamChest, 0, full, null)).toBe("inventory.full");
  });

  it("keeps engine parts out of piles and public chests, also in a swap (#141)", () => {
    const inventory = holding(["wiredFrame", 2], ["wood", 5]);
    for (const container of [publicChest, pile]) {
      const slots = emptySlots(container.kind);
      expect(putStack(inventory, 0, slots, container, null)).toBe(
        "container.bound",
      );
      slots[0] = { item: "stone", count: 1 };
      expect(takeStack(slots, container, 0, inventory, 0)).toBe(
        "container.bound",
      );
      expect(slots[0]).toEqual({ item: "stone", count: 1 });
    }
    expect(
      putStack(inventory, 0, emptySlots("woodenChest"), teamChest, null),
    ).toBe("ok");
  });

  it("puts nothing into a crate, and only suits into the suit slot", () => {
    const slots: Slots = [{ item: "wood", count: 5 }];
    const inventory = holding(["stone", 5]);
    expect(putStack(inventory, 0, slots, crate, null)).toBe(
      "container.takeOnly",
    );
    expect(takeStack(slots, crate, 0, inventory, 0)).toBe("container.takeOnly");
    expect(takeStack(slots, crate, 0, inventory, SUIT_SLOT)).toBe(
      "inventory.suitOnly",
    );
    // the same without the right to put (#93)
    expect(
      takeStack(slots, privateChest, 0, inventory, 0, undefined, false),
    ).toBe("container.takeOnly");
    expect(takeStack(slots, crate, 0, inventory, 7)).toBe("ok");
    expect(isEmptySlots(slots)).toBe(true);
  });

  it("takes all that fits and counts what stays", () => {
    const slots: Slots = stacksOf([
      { item: "stone", count: 250 },
      { item: "wood", count: 5 },
    ]);
    expect(slots.map((s) => s?.count)).toEqual([100, 100, 50, 5]);
    const inventory = holding(["resin", 3800]); // two slots left
    expect(takeAllStacks(slots, inventory)).toEqual({ moved: 200, left: 2 });
    expect(takeAllStacks(slots, inventory)).toEqual({ moved: 0, left: 2 });
    inventory.slots[0] = null;
    inventory.slots[1] = null;
    expect(takeAllStacks(slots, inventory)).toEqual({ moved: 55, left: 0 });
    expect(isEmptySlots(slots)).toBe(true);
    expect(countOf(inventory, "stone")).toBe(250);
  });
});

describe("what everyone sees of a pile", () => {
  it("is its first six kinds of item and how high it lies", () => {
    const slots = emptySlots(PILE_KIND);
    const items: ItemId[] = [
      "wood",
      "stone",
      "wood",
      "resin",
      "coal",
      "copperOre",
      "sapling",
      "salve",
    ];
    items.forEach((item, i) => (slots[i + 2] = { item, count: 1 }));
    expect(pileConfig(slots, 77)).toEqual({
      rise: 77,
      items: ["wood", "stone", "resin", "coal", "copperOre", "sapling"],
    });
  });
});
