import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  type BuildingId,
  type Entity,
  ObjectKind,
  ONE,
} from "@learn-sdn-hub/automata-core";

import { codeText, t } from "../../i18n/t";
import { type AimTarget, Interaction } from "../../input/interaction";
import { GatherState } from "../../world/gathering";
import { InventoryState } from "../../world/inventory";
import { MapState } from "../../world/mapState";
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

  function hint(
    held: "stoneAxe" | null,
    aim: AimTarget = tree,
    ownCrates: number[] = [],
  ) {
    const interaction = new Interaction(
      () => Promise.resolve("ok"),
      () => {},
      () => {},
    );
    const map = new MapState({ x: 0, z: 0, yaw: 0 });
    map.receive({
      type: "MapMarkers",
      markers: [],
      crates: ownCrates.map((entityId) => ({ entityId, x: 0, z: 0 })),
    });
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
        map={map}
        interactKey="E"
        removeKey="X"
      />,
    );
    act(() => interaction.update(aim));
  }

  it("names the target and what holding the button does", () => {
    hint("stoneAxe");
    expect(screen.getByText(t("world.aim.tree"))).toBeTruthy();
    expect(screen.getByText(t("world.aim.chop"))).toBeTruthy();
  });

  // an entity of team 1, whose player looks at it, or of team 2
  const entity = (
    kind: BuildingId,
    config: Entity["config"] = {},
    teamId = 1,
  ): AimTarget => ({
    kind: "entity",
    entity: {
      entityId: 3,
      kind,
      cell: { x: 0, y: 0, z: 0 },
      rotation: 0,
      height: 1,
      teamId,
      config,
    },
    distance: 2,
  });

  it.each<[string, AimTarget, string]>([
    [
      "an own chest",
      entity("woodenChest"),
      `${t("world.aim.open", { key: "E" })} · ${t("world.aim.remove", { key: "X" })}`,
    ],
    [
      "another team's chest",
      entity("woodenChest", {}, 2),
      t("world.aim.otherTeam"),
    ],
    [
      "another team's private chest, which may be the player's (#93)",
      entity("woodenChest", { access: "private" }, 2),
      t("world.aim.otherPrivate", { key: "E" }),
    ],
    [
      "another team's public chest",
      entity("woodenChest", { access: "public" }, 2),
      t("world.aim.openPublic", { key: "E" }),
    ],
    [
      "anyone's pile",
      entity("groundPile", { rise: 0, items: ["wood", "coal"] }, 2),
      t("world.aim.take", { key: "E" }),
    ],
    [
      "an own sapling",
      entity("plantedTree", { biome: 0, rise: 0 }),
      t("world.aim.digUp", { key: "X" }),
    ],
    [
      "an own tree",
      entity("plantedTree", { biome: 0, rise: 0, grown: true }),
      t("world.aim.chop"),
    ],
  ])("says what to do with %s (Task 6)", (_, aim, action) => {
    hint("stoneAxe", aim);
    expect(screen.getByText(action)).toBeTruthy();
  });

  it("lets the player take from their own death crate in any team (#248)", () => {
    // the entity helper's id, team 2's
    hint(null, entity("deathCrate", { rise: 0 }, 2), [3]);
    expect(screen.getByText(t("world.aim.ownDeathCrate"))).toBeTruthy();
    expect(screen.getByText(t("world.aim.take", { key: "E" }))).toBeTruthy();
  });

  it("keeps other teams' death crates closed", () => {
    hint(null, entity("deathCrate", { rise: 0 }, 2));
    expect(screen.getByText(t("building.deathCrate"))).toBeTruthy();
    expect(screen.getByText(t("world.aim.otherTeam"))).toBeTruthy();
  });

  it("names what lies in a pile", () => {
    hint(null, entity("groundPile", { rise: 0, items: ["wood", "coal"] }));
    const items = `${t("item.wood")}, ${t("item.coal")}`;
    const name = t("building.groundPile");
    expect(
      screen.getByText(t("world.aim.holding", { name, items })),
    ).toBeTruthy();
  });

  it("says which tool is missing", () => {
    hint(null);
    expect(screen.getByText(codeText("gather.tool"))).toBeTruthy();
  });
});
