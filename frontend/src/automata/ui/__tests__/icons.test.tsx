import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { buildingName, itemName, t } from "../../i18n/t";
import { InventoryState } from "../../world/inventory";
import { UnlockState } from "../../world/unlocks";
import BuildMenu from "../BuildMenu";
import CraftingList from "../CraftingList";
import Hotbar from "../Hotbar";
import ItemSlot from "../ItemSlot";

// icons in slots and lists (#224, #257); jsdom draws none, so their
// addresses are made up here
vi.mock("../../render/icons", () => ({
  iconUrl: (id: string) => `icon:${id}`,
}));

const handlers = { picked: false } as Parameters<
  typeof ItemSlot
>[0]["handlers"];

function inventory(): InventoryState {
  const state = new InventoryState();
  state.receive({
    type: "InventoryView",
    selected: 1,
    slots: [
      { slot: 0, item: "stoneAxe", count: 1 },
      { slot: 1, item: "copperOre", count: 12 },
    ],
  });
  return state;
}

const icons = (element: Element): (string | null)[] =>
  [...element.querySelectorAll("img")].map((img) => img.getAttribute("src"));

describe("icons in the interface", () => {
  it("fill a slot, with the count beside and the name on hover", () => {
    render(
      <ItemSlot
        name="Slot 3"
        stack={{ item: "copperOre", count: 12 }}
        handlers={handlers}
        testId="slot"
      />,
    );
    const slot = screen.getByTestId("slot");
    expect(icons(slot)).toEqual(["icon:copperOre"]);
    expect(slot.textContent).toBe("12"); // no name on the slot itself
    expect(slot.title).toBe(itemName("copperOre"));
    // screen readers get the name with the slot
    expect(slot.getAttribute("aria-label")).toBe(
      `Slot 3: ${itemName("copperOre")} × 12`,
    );
  });

  it("fill the hotbar, with the name of the item in hand above it", () => {
    const state = inventory();
    const { rerender } = render(<Hotbar inventory={state} />);
    const slots = screen.getAllByTestId("hotbar-slot");
    expect(icons(slots[0])).toEqual(["icon:stoneAxe"]);
    expect(icons(slots[2])).toEqual([]);
    expect(
      screen.getByRole("img", { name: itemName("stoneAxe") }),
    ).toBeTruthy();
    const inHand = () => screen.getByTestId("item-in-hand").textContent;
    expect(inHand()).toBe(itemName("copperOre"));
    state.select(5);
    rerender(<Hotbar inventory={state} />);
    expect(inHand()).toBe("");
  });

  it("stand beside the names in the crafting list and the build menu", () => {
    render(
      <CraftingList
        inventory={inventory()}
        unlocks={new UnlockState()}
        atWorkbench={false}
        onCraft={() => Promise.resolve("ok")}
      />,
    );
    const [axe] = screen.getAllByTestId("recipe");
    expect(icons(axe)).toEqual(["icon:stoneAxe"]);
    expect(axe.textContent).toContain(t("item.stoneAxe"));

    render(
      <BuildMenu
        inventory={inventory()}
        unlocks={new UnlockState()}
        current={null}
        rotateKey="R"
        removeKey="X"
        onChoose={() => {}}
        onClose={() => {}}
      />,
    );
    const rows = screen.getAllByTestId("building");
    for (const row of rows) expect(icons(row)).toHaveLength(1);
    const belt = rows.find((row) =>
      row.textContent?.includes(buildingName("beltT1")),
    );
    expect(belt && icons(belt)).toEqual(["icon:beltT1"]);
  });
});
