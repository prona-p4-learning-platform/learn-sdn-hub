import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  BUILDING_IDS,
  EntitySet,
  type InventorySlot,
  type ItemId,
  placeableBuildings,
} from "@learn-sdn-hub/automata-core";

import { BuildMode } from "../../build/BuildMode";
import { buildingName, codeText, t } from "../../i18n/t";
import { forward } from "../../render/math";
import { InventoryState } from "../../world/inventory";
import { UnlockState } from "../../world/unlocks";
import BuildHint from "../BuildHint";
import BuildMenu from "../BuildMenu";

// the build menu and the build mode's hint (Stage 3 Task 4, #113): every
// placeable building with its cost, greyed when locked or unaffordable;
// the ghost's reason under the crosshair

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

function atTier(tier: number): UnlockState {
  const unlocks = new UnlockState();
  unlocks.receive({ type: "Unlocks", tier, obtained: [] });
  return unlocks;
}

const chooseButton = (kind: Parameters<typeof buildingName>[0]) =>
  screen.getByRole("button", { name: buildingName(kind) });

describe("BuildMenu", () => {
  it("lists the placeable buildings with their costs, and greys what cannot be built", () => {
    render(
      <BuildMenu
        inventory={holding(["stoneBrick", 5], ["wood", 3])}
        unlocks={atTier(1)}
        current={null}
        rotateKey="R"
        removeKey="X"
        onChoose={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.getAllByTestId("building")).toHaveLength(
      placeableBuildings(BUILDING_IDS).length + 1, // and the belt
    );
    expect(screen.queryByText(buildingName("engineLink"))).toBeNull();
    // 4 bricks for a foundation, 5 held
    expect(screen.getAllByText("4 Stone brick (5)").length).toBeGreaterThan(0);
    expect((chooseButton("foundation") as HTMLButtonElement).disabled).toBe(
      false,
    );
    // 10 wood for a workbench, 3 held
    expect((chooseButton("workbench") as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      screen.getAllByText(t("world.build.cannotPay")).length,
    ).toBeGreaterThan(0);
  });

  it("offers belts and vertical belts by the metre (Task 5)", () => {
    const onChoose = vi.fn();
    render(
      <BuildMenu
        inventory={holding(["copperSheet", 1])}
        unlocks={atTier(1)}
        current={null}
        rotateKey="R"
        removeKey="X"
        onChoose={onChoose}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("1 Copper sheet (1) per metre")).toBeTruthy();
    expect(screen.getByText("2 Copper sheet (1) per metre")).toBeTruthy();
    expect((chooseButton("verticalBelt") as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(chooseButton("beltT1"));
    expect(onChoose).toHaveBeenCalledWith("beltT1");
  });

  it("keeps tier 1 buildings locked at tier 0", () => {
    render(
      <BuildMenu
        inventory={holding(["stoneBrick", 50])}
        unlocks={atTier(0)}
        current={null}
        rotateKey="R"
        removeKey="X"
        onChoose={() => {}}
        onClose={() => {}}
      />,
    );
    expect((chooseButton("foundation") as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      screen.getAllByText(t("world.build.locked", { tier: 1 })).length,
    ).toBeGreaterThan(0);
  });

  it("chooses a building, and stops building", () => {
    const onChoose = vi.fn();
    const { rerender } = render(
      <BuildMenu
        inventory={holding(["stoneBrick", 5])}
        unlocks={atTier(1)}
        current={null}
        rotateKey="R"
        removeKey="X"
        onChoose={onChoose}
        onClose={() => {}}
      />,
    );
    expect(screen.queryByText(t("world.build.stop"))).toBeNull();
    fireEvent.click(chooseButton("foundation"));
    expect(onChoose).toHaveBeenLastCalledWith("foundation");
    rerender(
      <BuildMenu
        inventory={holding(["stoneBrick", 5])}
        unlocks={atTier(1)}
        current="foundation"
        rotateKey="R"
        removeKey="X"
        onChoose={onChoose}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByText(t("world.build.stop")));
    expect(onChoose).toHaveBeenLastCalledWith(null);
  });
});

describe("BuildHint", () => {
  const flat = {
    radius: 10_000,
    surfaceHeightQ: () => 0,
    depositsIn: () => [],
    objectsIn: () => [],
  };

  function aimed(build: BuildMode, ahead: number, stones: number) {
    act(() =>
      build.update({
        eye: [0, 1.6, 0.5],
        dir: forward(0, -Math.atan2(1.6, ahead)),
        world: flat,
        entities: new EntitySet(),
        bodies: [{ x: 0, y: 0, z: 128, crouched: false }],
        inventory: holding(
          ["stoneBrick", stones],
          ["wood", 50],
          ["copperSheet", 50],
        ).toInventory(),
        tier: 1,
        teamId: 1,
      }),
    );
  }

  it("shows the keys for a valid ghost and the reason for an invalid one", () => {
    const build = new BuildMode(
      () => Promise.resolve("ok"),
      () => {},
    );
    const { container } = render(<BuildHint build={build} rotateKey="R" />);
    expect(container.textContent).toBe("");
    act(() => build.select("foundation"));
    expect(screen.getByText(t("world.build.aimHint"))).toBeTruthy();
    aimed(build, 6, 20);
    expect(screen.getByTestId("build-status").textContent).toBe(
      t("world.build.placeHint", { rotate: "R" }),
    );
    aimed(build, 6, 3);
    expect(screen.getByTestId("build-status").textContent).toBe(
      codeText("build.cost"),
    );
    aimed(build, 1, 20);
    expect(screen.getByTestId("build-status").textContent).toBe(
      codeText("build.player"),
    );
  });

  it("shows the height of a support, and leads through a belt's clicks (Task 5)", () => {
    const build = new BuildMode(
      () => Promise.resolve("ok"),
      () => {},
    );
    const { container } = render(<BuildHint build={build} rotateKey="R" />);
    const status = () => screen.getByTestId("build-status").textContent;
    act(() => build.select("woodenSupport"));
    act(() => {
      build.raise(1);
    });
    aimed(build, 6, 0);
    expect(status()).toBe(
      t("world.build.placeTallHint", { height: 2, rotate: "R" }),
    );
    act(() => build.select("beltT1"));
    aimed(build, 4, 0);
    expect(status()).toBe(t("world.build.startHint", { height: 1 }));
    act(() => build.place());
    aimed(build, 12, 0);
    expect(status()).toBe(
      t("world.build.endHint", { metres: 7, rotate: "R", height: 1 }),
    );
    // the whole cost, both supports included
    expect(container.textContent).toContain("4 Wood, 7 Copper sheet");
  });
});
