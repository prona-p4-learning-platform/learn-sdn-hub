import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { t } from "../../i18n/t";
import { InventoryState } from "../../world/inventory";
import Hotbar from "../Hotbar";

// the hotbar (Stage 3 Task 1): slots 0-7 with their items and counts, the
// selected one marked

function state(): InventoryState {
  const inventory = new InventoryState();
  inventory.receive({
    type: "InventoryView",
    selected: 2,
    slots: [
      { slot: 0, item: "stonePickaxe", count: 1 },
      { slot: 2, item: "wood", count: 64 },
      { slot: 9, item: "stone", count: 3 },
    ],
  });
  return inventory;
}

describe("Hotbar", () => {
  it("shows the hotbar's eight slots with their items and counts", () => {
    render(<Hotbar inventory={state()} />);
    const slots = screen.getAllByTestId("hotbar-slot");
    expect(slots).toHaveLength(8);
    expect(slots[0].textContent).toContain(t("item.stonePickaxe"));
    expect(slots[2].textContent).toContain(t("item.wood"));
    expect(slots[2].textContent).toContain("64");
    // a single tool shows no count
    expect(slots[0].textContent).not.toContain("1 ");
    expect(screen.queryByText(t("item.stone"))).toBeNull();
  });

  it("marks the selected slot and follows the selection", () => {
    const inventory = state();
    render(<Hotbar inventory={inventory} />);
    const selected = () =>
      screen
        .getAllByTestId("hotbar-slot")
        .findIndex((slot) => slot.getAttribute("aria-current") === "true");
    expect(selected()).toBe(2);
    act(() => {
      inventory.select(6);
    });
    expect(selected()).toBe(6);
  });
});
