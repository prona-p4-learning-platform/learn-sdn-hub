import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { InventorySlot, ItemId } from "@learn-sdn-hub/automata-core";

import { codeText, itemName, t } from "../../i18n/t";
import { InventoryState } from "../../world/inventory";
import { UnlockState } from "../../world/unlocks";
import CraftingList from "../CraftingList";

// the crafting list beside the inventory (Stage 3 Task 3, #110): hand
// recipes always, workbench recipes only within reach of the team's
// workbench, locked ones greyed with what unlocks them; crafting is
// instant (#77)

function holding(...stacks: [ItemId, number][]): InventoryState {
  const inventory = new InventoryState();
  const slots: InventorySlot[] = stacks.map(([item, count], slot) => ({
    slot,
    item,
    count,
  }));
  inventory.receive({ type: "InventoryView", selected: 0, slots });
  return inventory;
}

function obtained(...items: ItemId[]): UnlockState {
  const unlocks = new UnlockState();
  unlocks.receive({ type: "Unlocks", tier: 1, obtained: items });
  return unlocks;
}

const craftButton = (item: ItemId) =>
  screen.queryByRole("button", {
    name: t("world.craft.button", { item: itemName(item) }),
  });

describe("CraftingList", () => {
  it("shows the hand recipes, and the workbench recipes only near a workbench", () => {
    const props = {
      inventory: holding(),
      unlocks: obtained(),
      onCraft: vi.fn(() => Promise.resolve("ok" as const)),
    };
    const { rerender } = render(
      <CraftingList {...props} atWorkbench={false} />,
    );
    expect(craftButton("stoneAxe")).toBeTruthy();
    expect(craftButton("stonePickaxe")).toBeTruthy();
    expect(craftButton("salve")).toBeNull();
    expect(screen.getByText(t("world.craft.needWorkbench"))).toBeTruthy();

    rerender(<CraftingList {...props} atWorkbench />);
    expect(craftButton("salve")).toBeTruthy();
    expect(craftButton("woodenBeam")).toBeTruthy();
    expect(screen.queryByText(t("world.craft.needWorkbench"))).toBeNull();
  });

  it("greys locked recipes and names what unlocks them", () => {
    render(
      <CraftingList
        inventory={holding()}
        unlocks={obtained("copperWire", "woodenBeam")}
        atWorkbench
        onCraft={vi.fn()}
      />,
    );
    expect((craftButton("salve") as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText(
        t("world.craft.lockedItems", { items: itemName("resin") }),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        t("world.craft.lockedItems", { items: itemName("copperSheet") }),
      ),
    ).toBeTruthy();
  });

  it("crafts one with a click and as many as the inputs allow with Shift", async () => {
    const onCraft = vi.fn(() => Promise.resolve("ok" as const));
    render(
      <CraftingList
        inventory={holding(["wood", 9], ["stone", 5])}
        unlocks={obtained("wood", "stone")}
        atWorkbench={false}
        onCraft={onCraft}
      />,
    );
    const axe = craftButton("stoneAxe") as HTMLButtonElement;
    expect(axe.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(axe);
      await Promise.resolve();
    });
    expect(onCraft).toHaveBeenLastCalledWith("stoneAxe", 1);
    await act(async () => {
      fireEvent.click(axe, { shiftKey: true });
      await Promise.resolve();
    });
    // 9 wood and 5 stone make two axes (4 wood, 2 stone each)
    expect(onCraft).toHaveBeenLastCalledWith("stoneAxe", 2);
  });

  it("disables a recipe whose inputs are missing, and shows a refusal", async () => {
    const onCraft = vi.fn(() => Promise.resolve("inventory.full" as const));
    render(
      <CraftingList
        inventory={holding(["wood", 4], ["stone", 2])}
        unlocks={obtained("wood", "stone")}
        atWorkbench={false}
        onCraft={onCraft}
      />,
    );
    expect((craftButton("stonePickaxe") as HTMLButtonElement).disabled).toBe(
      true,
    );
    await act(async () => {
      fireEvent.click(craftButton("stoneAxe") as HTMLButtonElement);
      await Promise.resolve();
    });
    expect(screen.getByRole("alert").textContent).toBe(
      codeText("inventory.full"),
    );
  });
});
