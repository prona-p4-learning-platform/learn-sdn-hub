import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { codeText, t } from "../../i18n/t";
import type { AnswerCode } from "../../net/GameConnection";
import { InventoryState } from "../../world/inventory";
import { UnlockState } from "../../world/unlocks";
import InventoryWindow from "../InventoryWindow";
import type { MoveRequest } from "../useSlotMoves";

// the inventory window (Stage 3 Task 1): 40 slots and the suit slot;
// dragging (or clicking one slot, then another) asks the server to move a
// stack, Shift moves half of it

function state(): InventoryState {
  const inventory = new InventoryState();
  inventory.receive({
    type: "InventoryView",
    selected: 0,
    slots: [
      { slot: 0, item: "wood", count: 40 },
      { slot: 1, item: "stone", count: 1 },
    ],
  });
  return inventory;
}

function renderWindow(
  onMove: (request: MoveRequest) => Promise<AnswerCode> = () =>
    Promise.resolve("ok"),
) {
  const move = vi.fn(onMove);
  const onClose = vi.fn();
  render(
    <InventoryWindow
      inventory={state()}
      inventoryKey="Tab"
      onMove={move}
      onClose={onClose}
      unlocks={new UnlockState()}
      atWorkbench={false}
      onCraft={() => Promise.resolve("ok")}
    />,
  );
  // slots are named "Slot 1" to "Slot 40", and the suit slot "Suit"
  const slot = (index: number) =>
    screen.getByRole("button", {
      name: new RegExp(
        `^${index === 40 ? t("world.inventory.suit") : t("world.inventory.slot", { slot: index + 1 })}\\b`,
      ),
    });
  return { move, onClose, slot };
}

// jsdom has no DragEvent; as a MouseEvent the drop carries shiftKey
beforeAll(() => {
  class DragEventStub extends MouseEvent {}
  vi.stubGlobal("DragEvent", DragEventStub);
});

// jsdom has no DataTransfer
const dataTransfer = () => ({
  setData: vi.fn(),
  getData: vi.fn(),
  effectAllowed: "",
  dropEffect: "",
});

describe("InventoryWindow", () => {
  it("shows the 40 slots and the suit slot", () => {
    renderWindow();
    expect(screen.getAllByTestId("inventory-slot")).toHaveLength(41);
    expect(screen.getByText(t("world.inventory.suit"))).toBeTruthy();
    expect(screen.getByText(t("item.wood"))).toBeTruthy();
  });

  it("moves a dragged stack onto another slot", () => {
    const { move, slot } = renderWindow();
    fireEvent.dragStart(slot(0), { dataTransfer: dataTransfer() });
    fireEvent.dragOver(slot(12), { dataTransfer: dataTransfer() });
    fireEvent.drop(slot(12), { dataTransfer: dataTransfer() });
    expect(move).toHaveBeenCalledWith({ op: "move", from: 0, to: 12 });
  });

  it("splits half the stack when Shift is held on dropping", () => {
    const { move, slot } = renderWindow();
    fireEvent.dragStart(slot(0), { dataTransfer: dataTransfer() });
    fireEvent.drop(slot(5), { dataTransfer: dataTransfer(), shiftKey: true });
    expect(move).toHaveBeenCalledWith({
      op: "split",
      from: 0,
      to: 5,
      count: 20,
    });
  });

  it("moves by clicking a stack and then a slot", () => {
    const { move, slot } = renderWindow();
    fireEvent.click(slot(0));
    expect(slot(0).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(slot(40));
    expect(move).toHaveBeenCalledWith({ op: "move", from: 0, to: 40 });
    // an empty slot picks nothing up
    move.mockClear();
    fireEvent.click(slot(7));
    fireEvent.click(slot(8));
    expect(move).not.toHaveBeenCalled();
  });

  it("drops a stack dragged out of the window, with Shift half of it (#140)", () => {
    const { move, onClose, slot } = renderWindow();
    const outside = screen.getByTestId("outside");
    fireEvent.dragStart(slot(0), { dataTransfer: dataTransfer() });
    fireEvent.drop(outside, { dataTransfer: dataTransfer() });
    fireEvent.dragStart(slot(0), { dataTransfer: dataTransfer() });
    fireEvent.drop(outside, { dataTransfer: dataTransfer(), shiftKey: true });
    fireEvent.click(slot(1));
    fireEvent.click(outside);
    expect(move.mock.calls).toEqual([
      [{ op: "drop", slot: 0 }],
      [{ op: "drop", slot: 0, count: 20 }],
      [{ op: "drop", slot: 1 }],
    ]);
    // with nothing picked, a click outside closes the window
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(outside);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says why the server refused a move", async () => {
    const { slot } = renderWindow(() => Promise.resolve("inventory.suitOnly"));
    fireEvent.click(slot(0));
    fireEvent.click(slot(40));
    await waitFor(() =>
      expect(screen.getByText(codeText("inventory.suitOnly"))).toBeTruthy(),
    );
  });

  it("closes with its button", () => {
    const { onClose } = renderWindow();
    fireEvent.click(
      screen.getByRole("button", { name: t("world.inventory.close") }),
    );
    expect(onClose).toHaveBeenCalled();
  });
});
