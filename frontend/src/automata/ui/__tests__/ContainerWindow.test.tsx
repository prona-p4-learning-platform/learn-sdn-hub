import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  BuildingId,
  ContainerOp,
  ContainerView,
} from "@learn-sdn-hub/automata-core";

import { codeText, t } from "../../i18n/t";
import type { AnswerCode } from "../../net/GameConnection";
import { ContainerState } from "../../world/container";
import { InventoryState } from "../../world/inventory";
import ContainerWindow from "../ContainerWindow";
import type { MoveRequest } from "../useSlotMoves";

// the container window (Stage 3 Task 6): stacks move both ways, and the
// access setting shows only to those who may change it

const CHEST: ContainerView = {
  type: "ContainerView",
  entityId: 9,
  open: true,
  take: true,
  put: true,
  configure: true,
  access: "team",
  owner: null,
  size: 16,
  slots: [
    { slot: 0, item: "coal", count: 30 },
    { slot: 4, item: "stone", count: 1 },
  ],
};

function renderWindow(
  changes: Partial<ContainerView> = {},
  {
    kind = "woodenChest",
    ownTeam = true,
    answer = "ok",
  }: { kind?: BuildingId; ownTeam?: boolean; answer?: AnswerCode } = {},
) {
  const container = new ContainerState();
  container.expect(9);
  container.receive({ ...CHEST, ...changes });
  const inventory = new InventoryState();
  inventory.receive({
    type: "InventoryView",
    selected: 0,
    slots: [{ slot: 2, item: "wood", count: 41 }],
  });
  const onContainer = vi.fn((_: ContainerOp) => Promise.resolve(answer));
  const onInventory = vi.fn((_: MoveRequest) => Promise.resolve(answer));
  const onClose = vi.fn();
  render(
    <ContainerWindow
      container={container}
      inventory={inventory}
      kind={kind}
      ownTeam={ownTeam}
      closeKey="Tab"
      onContainer={onContainer}
      onInventory={onInventory}
      onClose={onClose}
    />,
  );
  const inside = (slot: number) =>
    screen.getAllByTestId("container-slot")[slot];
  const own = (slot: number) => screen.getAllByTestId("inventory-slot")[slot];
  return { container, onContainer, onInventory, onClose, inside, own };
}

const drag = (from: HTMLElement, to: HTMLElement, shiftKey = false) => {
  fireEvent.dragStart(from);
  // jsdom's drag events carry no shiftKey of their own
  const drop = new MouseEvent("drop", {
    bubbles: true,
    cancelable: true,
    shiftKey,
  });
  act(() => void to.dispatchEvent(drop));
};

describe("ContainerWindow", () => {
  it("shows the container's slots beside the inventory's", () => {
    const { inside, own } = renderWindow();
    expect(screen.getAllByTestId("container-slot")).toHaveLength(16);
    expect(screen.getAllByTestId("inventory-slot")).toHaveLength(41);
    expect(within(inside(0)).getByText(t("item.coal"))).toBeTruthy();
    expect(within(own(2)).getByText(t("item.wood"))).toBeTruthy();
  });

  it("moves stacks both ways, by dragging and by clicking", () => {
    const { inside, own, onContainer, onInventory } = renderWindow();
    drag(inside(0), own(7));
    drag(own(2), inside(3), true); // Shift: half
    fireEvent.click(own(2));
    fireEvent.click(inside(5));
    expect(onContainer.mock.calls).toEqual([
      [{ op: "take", entityId: 9, from: 0, to: 7 }],
      [{ op: "put", entityId: 9, from: 2, to: 3, count: 21 }],
      [{ op: "put", entityId: 9, from: 2, to: 5 }],
    ]);
    // within the inventory, and out of it onto the ground
    drag(own(2), own(0));
    drag(own(2), screen.getByTestId("outside"));
    expect(onInventory.mock.calls).toEqual([
      [{ op: "move", from: 2, to: 0 }],
      [{ op: "drop", slot: 2 }],
    ]);
    // neither within the container nor from it onto the ground
    drag(inside(0), inside(1));
    drag(inside(0), screen.getByTestId("outside"));
    expect(onContainer).toHaveBeenCalledTimes(3);
  });

  it("moves a stack across on a double-click, and takes all", () => {
    const { inside, own, onContainer } = renderWindow();
    for (const slot of [inside(4), own(2)]) {
      fireEvent.click(slot);
      fireEvent.click(slot);
      fireEvent.doubleClick(slot);
    }
    fireEvent.click(
      screen.getByRole("button", { name: t("world.container.takeAll") }),
    );
    expect(onContainer.mock.calls).toEqual([
      [{ op: "take", entityId: 9, from: 4 }],
      [{ op: "put", entityId: 9, from: 2 }],
      [{ op: "takeAll", entityId: 9 }],
    ]);
  });

  it("shows the access setting to the owning team (#133)", () => {
    const { onContainer } = renderWindow();
    const button = (name: string) => screen.getByRole("button", { name });
    expect(button(t("world.container.team")).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(button(t("world.container.public")));
    fireEvent.click(button(t("world.container.private")));
    expect(onContainer.mock.calls).toEqual([
      [{ op: "setAccess", entityId: 9, access: "public" }],
      [{ op: "setAccess", entityId: 9, access: "private" }],
    ]);
  });

  it("shows it to nobody else", () => {
    renderWindow({ configure: false, access: "public" }, { ownTeam: false });
    expect(screen.queryByText(t("world.container.access"))).toBeNull();
    expect(screen.getByText(t("world.container.publicHelp"))).toBeTruthy();
  });

  it("does not let the world owner make another team's chest their own (#28)", () => {
    renderWindow({}, { ownTeam: false });
    const button = screen.getByRole("button", {
      name: t("world.container.private"),
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("tells a platform admin whose private container it is (#31)", () => {
    renderWindow(
      {
        take: false,
        put: false,
        configure: false,
        access: "private",
        owner: "Carol",
      },
      { ownTeam: false },
    );
    expect(screen.getByText(t("world.container.readOnly"))).toBeTruthy();
    // no word about dragging
    expect(
      screen.getByText(t("world.container.lookHelp", { key: "Tab" })),
    ).toBeTruthy();
    expect(
      screen.getByText(t("world.container.privateOf", { owner: "Carol" })),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: t("world.container.takeAll") }),
    ).toBeNull();
  });

  it("says why the server refused, and follows its views", async () => {
    const { container, own, inside } = renderWindow(
      { put: false, configure: false, size: 2, slots: [CHEST.slots[0]] },
      { kind: "dismantleCrate", answer: "container.takeOnly" },
    );
    drag(own(2), inside(1));
    expect((await screen.findByRole("alert")).textContent).toBe(
      codeText("container.takeOnly"),
    );
    act(() => container.receive({ ...CHEST, slots: [] }));
    expect(screen.queryByText(t("item.coal"))).toBeNull();
    act(() => container.receive({ ...CHEST, open: false, slots: [], size: 0 }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
