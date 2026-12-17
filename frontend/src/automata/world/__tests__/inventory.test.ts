import type { InventoryView } from "@learn-sdn-hub/automata-core";
import { describe, expect, it, vi } from "vitest";

import { InventoryState } from "../inventory";

// the client's view of the inventory (Stage 3 Task 1): the server's slots,
// and the hotbar slot in hand, which the client changes at once

const view = (
  selected: number,
  slots: InventoryView["slots"],
): InventoryView => ({
  type: "InventoryView",
  selected,
  slots,
});

describe("InventoryState", () => {
  it("shows the slots the server sent, the suit slot included", () => {
    const state = new InventoryState();
    state.receive(
      view(2, [
        { slot: 0, item: "stonePickaxe", count: 1 },
        { slot: 39, item: "wood", count: 64 },
        { slot: 40, item: "heatSuit", count: 1 },
      ]),
    );
    expect(state.stackAt(0)).toEqual({ item: "stonePickaxe", count: 1 });
    expect(state.stackAt(1)).toBeNull();
    expect(state.stackAt(39)).toEqual({ item: "wood", count: 64 });
    expect(state.stackAt(40)).toEqual({ item: "heatSuit", count: 1 });
    expect(state.hotbar()).toHaveLength(8);
    expect(state.selected).toBe(2);
  });

  it("replaces every slot with the next view", () => {
    const state = new InventoryState();
    state.receive(view(0, [{ slot: 3, item: "wood", count: 5 }]));
    state.receive(view(0, [{ slot: 4, item: "wood", count: 5 }]));
    expect(state.stackAt(3)).toBeNull();
    expect(state.stackAt(4)).toEqual({ item: "wood", count: 5 });
  });

  it("takes the selection from the first view only, then keeps its own", () => {
    const state = new InventoryState();
    state.receive(view(5, []));
    expect(state.selected).toBe(5);
    expect(state.select(1)).toBe(true);
    // a view the server sent before it saw the selection
    state.receive(view(5, []));
    expect(state.selected).toBe(1);
    expect(state.select(1)).toBe(false);
  });

  it("steps through the hotbar and wraps around", () => {
    const state = new InventoryState();
    expect(state.step(-1)).toBe(7);
    expect(state.step(1)).toBe(0);
    expect(state.step(3)).toBe(3);
  });

  it("tells its subscribers about changes", () => {
    const state = new InventoryState();
    const listener = vi.fn();
    const off = state.subscribe(listener);
    state.receive(view(0, []));
    state.select(4);
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    state.select(5);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
