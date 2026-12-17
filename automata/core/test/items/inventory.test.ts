import { type ItemId, stackSize } from "../../src/catalog/items";
import {
  HOTBAR_SLOTS,
  INVENTORY_SLOTS,
  type Inventory,
  SUIT_SLOT,
  addItems,
  cloneInventory,
  countOf,
  emptyInventory,
  heldItems,
  moveItems,
  stackAt,
  takeItems,
} from "../../src/items/inventory";

// the player's inventory (#112, #145, spec section 11): 40 slots, the
// first 8 of them the hotbar, and the suit slot beside them

function filled(entries: [number, ItemId, number][]): Inventory {
  const inventory = emptyInventory();
  for (const [slot, item, count] of entries) {
    if (slot === SUIT_SLOT) inventory.suit = { item, count };
    else inventory.slots[slot] = { item, count };
  }
  return inventory;
}

function total(inventory: Inventory): Map<ItemId, number> {
  const counts = new Map<ItemId, number>();
  for (const stack of [...inventory.slots, inventory.suit]) {
    if (stack)
      counts.set(stack.item, (counts.get(stack.item) ?? 0) + stack.count);
  }
  return counts;
}

describe("inventory", () => {
  it("starts with 40 empty slots, the first 8 the hotbar, and an empty suit slot", () => {
    const inventory = emptyInventory();
    expect(INVENTORY_SLOTS).toBe(40);
    expect(HOTBAR_SLOTS).toBe(8);
    expect(SUIT_SLOT).toBe(40);
    expect(inventory.slots).toHaveLength(40);
    expect(inventory.slots.every((slot) => slot === null)).toBe(true);
    expect(inventory.suit).toBeNull();
  });

  describe("adding", () => {
    it("stacks up to the item's stack size, hotbar first", () => {
      const inventory = emptyInventory();
      expect(addItems(inventory, "wood", 250)).toBe(0);
      expect(inventory.slots.slice(0, 4)).toEqual([
        { item: "wood", count: 100 },
        { item: "wood", count: 100 },
        { item: "wood", count: 50 },
        null,
      ]);
    });

    it("fills stacks of the item before empty slots", () => {
      const inventory = filled([
        [0, "stone", 10],
        [5, "wood", 90],
      ]);
      expect(addItems(inventory, "wood", 30)).toBe(0);
      expect(stackAt(inventory, 5)).toEqual({ item: "wood", count: 100 });
      expect(stackAt(inventory, 1)).toEqual({ item: "wood", count: 20 });
    });

    it("returns what does not fit", () => {
      const inventory = emptyInventory();
      expect(addItems(inventory, "stone", 4050)).toBe(50);
      expect(countOf(inventory, "stone")).toBe(4000);
      expect(addItems(inventory, "wood", 1)).toBe(1);
    });

    it("keeps unstackable items one per slot", () => {
      const inventory = emptyInventory();
      expect(addItems(inventory, "stonePickaxe", 3)).toBe(0);
      expect(inventory.slots.slice(0, 3)).toEqual([
        { item: "stonePickaxe", count: 1 },
        { item: "stonePickaxe", count: 1 },
        { item: "stonePickaxe", count: 1 },
      ]);
    });

    it("never fills the suit slot", () => {
      const inventory = emptyInventory();
      addItems(inventory, "heatSuit", 1);
      expect(inventory.suit).toBeNull();
      expect(stackAt(inventory, 0)).toEqual({ item: "heatSuit", count: 1 });
    });
  });

  describe("taking and counting", () => {
    it("takes from the last slots first, all or nothing", () => {
      const inventory = filled([
        [0, "wood", 30],
        [20, "wood", 15],
        [3, "stone", 5],
      ]);
      expect(takeItems(inventory, "wood", 50)).toBe(false);
      expect(countOf(inventory, "wood")).toBe(45);

      expect(takeItems(inventory, "wood", 20)).toBe(true);
      expect(stackAt(inventory, 20)).toBeNull();
      expect(stackAt(inventory, 0)).toEqual({ item: "wood", count: 25 });
    });

    it("leaves the worn suit out of counts and takes", () => {
      const inventory = filled([
        [SUIT_SLOT, "heatSuit", 1],
        [2, "heatSuit", 1],
      ]);
      expect(countOf(inventory, "heatSuit")).toBe(1);
      expect(takeItems(inventory, "heatSuit", 2)).toBe(false);
      expect(takeItems(inventory, "heatSuit", 1)).toBe(true);
      expect(inventory.suit).toEqual({ item: "heatSuit", count: 1 });
    });

    it("lists the items held, the suit included, once each (#74)", () => {
      const inventory = filled([
        [7, "wood", 1],
        [1, "stone", 2],
        [9, "wood", 3],
        [SUIT_SLOT, "coldSuit", 1],
      ]);
      expect(heldItems(inventory)).toEqual(["stone", "wood", "coldSuit"]);
    });
  });

  describe("moving", () => {
    it("moves a whole stack into an empty slot", () => {
      const inventory = filled([[0, "wood", 40]]);
      expect(moveItems(inventory, 0, 12)).toBe("ok");
      expect(stackAt(inventory, 0)).toBeNull();
      expect(stackAt(inventory, 12)).toEqual({ item: "wood", count: 40 });
    });

    it("merges onto the same item up to the stack size; the rest stays", () => {
      const inventory = filled([
        [0, "wood", 40],
        [1, "wood", 80],
      ]);
      expect(moveItems(inventory, 0, 1)).toBe("ok");
      expect(stackAt(inventory, 1)).toEqual({ item: "wood", count: 100 });
      expect(stackAt(inventory, 0)).toEqual({ item: "wood", count: 20 });
    });

    it("swaps a whole stack with another item", () => {
      const inventory = filled([
        [0, "wood", 40],
        [9, "stone", 3],
      ]);
      expect(moveItems(inventory, 0, 9)).toBe("ok");
      expect(stackAt(inventory, 0)).toEqual({ item: "stone", count: 3 });
      expect(stackAt(inventory, 9)).toEqual({ item: "wood", count: 40 });
    });

    it("splits part of a stack into an empty slot or onto the same item", () => {
      const inventory = filled([
        [0, "wood", 40],
        [2, "wood", 95],
      ]);
      expect(moveItems(inventory, 0, 1, 15)).toBe("ok");
      expect(stackAt(inventory, 0)).toEqual({ item: "wood", count: 25 });
      expect(stackAt(inventory, 1)).toEqual({ item: "wood", count: 15 });
      // only 5 fit onto slot 2
      expect(moveItems(inventory, 0, 2, 10)).toBe("ok");
      expect(stackAt(inventory, 2)).toEqual({ item: "wood", count: 100 });
      expect(stackAt(inventory, 0)).toEqual({ item: "wood", count: 20 });
    });

    it("refuses a split onto another item or a full stack", () => {
      const inventory = filled([
        [0, "wood", 40],
        [1, "stone", 1],
        [2, "wood", 100],
      ]);
      expect(moveItems(inventory, 0, 1, 5)).toBe("inventory.occupied");
      expect(moveItems(inventory, 0, 2, 5)).toBe("inventory.occupied");
      expect(stackAt(inventory, 0)).toEqual({ item: "wood", count: 40 });
    });

    it("refuses moving from an empty slot or more than the slot holds", () => {
      const inventory = filled([[0, "wood", 40]]);
      expect(moveItems(inventory, 3, 4)).toBe("inventory.empty");
      expect(moveItems(inventory, 0, 4, 41)).toBe("inventory.count");
      expect(moveItems(inventory, 0, 4, 0)).toBe("inventory.count");
      expect(stackAt(inventory, 0)).toEqual({ item: "wood", count: 40 });
    });

    it("takes only suits into the suit slot, also in a swap (#145)", () => {
      const inventory = filled([
        [0, "wood", 40],
        [1, "heatSuit", 1],
        [2, "coldSuit", 1],
      ]);
      expect(moveItems(inventory, 0, SUIT_SLOT)).toBe("inventory.suitOnly");
      expect(moveItems(inventory, 1, SUIT_SLOT)).toBe("ok");
      expect(inventory.suit).toEqual({ item: "heatSuit", count: 1 });
      // swapping the worn suit with wood would put wood into the suit slot
      expect(moveItems(inventory, SUIT_SLOT, 0)).toBe("inventory.suitOnly");
      // with another suit it swaps
      expect(moveItems(inventory, SUIT_SLOT, 2)).toBe("ok");
      expect(inventory.suit).toEqual({ item: "coldSuit", count: 1 });
      expect(stackAt(inventory, 2)).toEqual({ item: "heatSuit", count: 1 });
      // and it comes off into an empty slot
      expect(moveItems(inventory, SUIT_SLOT, 1)).toBe("ok");
      expect(inventory.suit).toBeNull();
    });

    it("changes nothing when a stack moves onto itself", () => {
      const inventory = filled([[0, "wood", 40]]);
      expect(moveItems(inventory, 0, 0)).toBe("ok");
      expect(moveItems(inventory, 0, 0, 3)).toBe("ok");
      expect(stackAt(inventory, 0)).toEqual({ item: "wood", count: 40 });
    });

    it("never creates or destroys items over random moves", () => {
      const inventory = emptyInventory();
      for (const [item, count] of [
        ["wood", 330],
        ["stone", 145],
        ["stonePickaxe", 2],
        ["heatSuit", 1],
        ["coldSuit", 1],
        ["wiredFrame", 27],
      ] as [ItemId, number][]) {
        addItems(inventory, item, count);
      }
      const before = total(inventory);
      // a fixed linear congruential sequence, so a failure reproduces
      let state = 12345;
      const next = (n: number) => {
        state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
        return state % n;
      };
      for (let i = 0; i < 5000; i++) {
        const from = next(41);
        const to = next(41);
        const copy = cloneInventory(inventory);
        const code =
          next(2) === 0
            ? moveItems(inventory, from, to)
            : moveItems(inventory, from, to, 1 + next(60));
        if (code !== "ok") expect(inventory).toEqual(copy);
        for (const stack of [...inventory.slots, inventory.suit]) {
          if (stack === null) continue;
          expect(stack.count).toBeGreaterThan(0);
          expect(stack.count).toBeLessThanOrEqual(stackSize(stack.item));
        }
      }
      expect(total(inventory)).toEqual(before);
      expect(
        inventory.suit === null || inventory.suit.item.endsWith("Suit"),
      ).toBe(true);
    });
  });
});
