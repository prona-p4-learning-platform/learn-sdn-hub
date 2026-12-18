import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ObjectKind, ONE } from "@learn-sdn-hub/automata-core";

import { codeText, t } from "../../i18n/t";
import { type AimTarget, Interaction } from "../../input/interaction";
import { GatherState } from "../../world/gathering";
import { InventoryState } from "../../world/inventory";
import { UnlockState } from "../../world/unlocks";
import AimHint from "../AimHint";
import GatherProgress from "../GatherProgress";

// the crosshair's hint and the progress of holding the button (Stage 3
// Task 3): the bar runs while the server says the player is gathering;
// a refusal shows for a moment

describe("GatherProgress", () => {
  it("shows a bar while gathering, and why it stopped", () => {
    const gathering = new GatherState();
    render(<GatherProgress gathering={gathering} />);
    expect(screen.queryByRole("progressbar")).toBeNull();

    act(() =>
      gathering.receive(
        {
          type: "GatherProgress",
          target: "tree:0:0:0",
          working: true,
          stepMs: 6000,
          elapsedMs: 3000,
          remaining: 1,
          code: "ok",
        },
        performance.now(),
      ),
    );
    const bar = screen.getByRole("progressbar");
    expect(Number(bar.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(
      50,
    );

    act(() =>
      gathering.receive(
        {
          type: "GatherProgress",
          target: "tree:0:0:0",
          working: false,
          stepMs: 6000,
          elapsedMs: 3500,
          remaining: 1,
          code: "inventory.full",
        },
        performance.now(),
      ),
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(
      codeText("inventory.full"),
    );
  });
});

describe("AimHint", () => {
  const tree: AimTarget = {
    kind: "object",
    object: {
      id: "tree:0:0:0",
      kind: ObjectKind.tree,
      x: 0,
      z: 0,
      groundQ: 0,
      yaw: 0,
      scale: ONE,
      biome: 0,
      ore: null,
    },
    distance: 2,
  };

  function hint(held: "stoneAxe" | null) {
    const interaction = new Interaction(
      () => Promise.resolve("ok"),
      () => {},
      () => {},
    );
    const inventory = new InventoryState();
    inventory.receive({
      type: "InventoryView",
      selected: 0,
      slots: held ? [{ slot: 0, item: held, count: 1 }] : [],
    });
    render(
      <AimHint
        interaction={interaction}
        inventory={inventory}
        unlocks={new UnlockState()}
        teamId={1}
        interactKey="E"
        removeKey="X"
      />,
    );
    act(() => interaction.update(tree));
  }

  it("names the target and what holding the button does", () => {
    hint("stoneAxe");
    expect(screen.getByText(t("world.aim.tree"))).toBeTruthy();
    expect(screen.getByText(t("world.aim.chop"))).toBeTruthy();
  });

  it("says which tool is missing", () => {
    hint(null);
    expect(screen.getByText(codeText("gather.tool"))).toBeTruthy();
  });
});
