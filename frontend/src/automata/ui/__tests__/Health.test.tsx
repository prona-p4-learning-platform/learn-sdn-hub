import type { Health, ItemId } from "@learn-sdn-hub/automata-core";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import { Healing } from "../../input/healing";
import { HealthState } from "../../world/health";
import { InventoryState } from "../../world/inventory";
import DeathScreen from "../DeathScreen";
import HazardWarning from "../HazardWarning";
import HealHint from "../HealHint";
import HealthBar from "../HealthBar";

// health in the HUD (Stage 3 Task 8, #146, #147)

let now = 0;

beforeEach(() => {
  now = 0;
  vi.useFakeTimers();
  vi.spyOn(performance, "now").mockImplementation(() => now);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function receive(state: HealthState, fields: Partial<Health>): void {
  act(() =>
    state.receive(
      {
        type: "Health",
        health: 100,
        zone: null,
        suit: "none",
        cause: null,
        dead: null,
        ...fields,
      },
      now,
    ),
  );
}

function wait(ms: number): void {
  act(() => {
    now += ms;
    vi.advanceTimersByTime(ms);
  });
}

describe("HealthBar", () => {
  it("follows Health, with the number beside the bar", () => {
    const state = new HealthState();
    render(<HealthBar health={state} />);
    const bar = screen.getByRole("meter", { name: t("world.health.label") });
    expect(bar.getAttribute("aria-valuenow")).toBe("100");
    receive(state, { health: 37, cause: "fall" });
    expect(bar.getAttribute("aria-valuenow")).toBe("37");
    expect(bar.textContent).toBe("37");
  });
});

describe("DeathScreen", () => {
  it("shows only while dead and counts down", () => {
    const state = new HealthState();
    render(<DeathScreen health={state} />);
    expect(screen.queryByRole("alert")).toBeNull();

    receive(state, {
      health: 0,
      cause: "fall",
      dead: { respawnMs: 5000, crate: true },
    });
    expect(screen.getByText(t("world.death.title"))).toBeTruthy();
    expect(screen.getByText(t("world.death.fall"))).toBeTruthy();
    expect(screen.getByText(t("world.death.crate"))).toBeTruthy();
    expect(
      screen.getByText(t("world.death.respawn", { seconds: 5 })),
    ).toBeTruthy();
    wait(2100);
    expect(
      screen.getByText(t("world.death.respawn", { seconds: 3 })),
    ).toBeTruthy();

    receive(state, {});
    expect(screen.queryByText(t("world.death.title"))).toBeNull();
  });

  it.each(["heat", "cold"] as const)("names %s, and what is kept", (cause) => {
    const state = new HealthState();
    render(<DeathScreen health={state} />);
    receive(state, {
      health: 0,
      cause,
      dead: { respawnMs: 5000, crate: false },
    });
    expect(screen.getByText(t(`world.death.${cause}`))).toBeTruthy();
    expect(screen.getByText(t("world.death.kept"))).toBeTruthy();
  });
});

describe("HazardWarning", () => {
  it("shows in a zone, with an icon, and goes when the player leaves", () => {
    const state = new HealthState();
    render(<HazardWarning health={state} />);
    expect(screen.queryByRole("alert")).toBeNull();
    receive(state, { zone: "heat" });
    const warning = screen.getByRole("alert");
    expect(warning.textContent).toBe(t("world.hazard.heat"));
    expect(warning.querySelector("svg")).toBeTruthy();
    receive(state, { zone: null });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why the suit does not protect (#141)", () => {
    const state = new HealthState();
    render(<HazardWarning health={state} />);
    receive(state, { zone: "cold", suit: "locked" });
    expect(screen.getByRole("alert").textContent).toBe(
      t("world.hazard.locked", { suit: t("item.coldSuit"), tier: 5 }),
    );
  });

  it("is no alert while the suit protects", () => {
    const state = new HealthState();
    render(<HazardWarning health={state} />);
    receive(state, { zone: "heat", suit: "protects" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(
      t("world.hazard.protected", { suit: t("item.heatSuit") }),
    );
  });
});

describe("HealHint", () => {
  function hint(held: ItemId | null, hp: number) {
    const inventory = new InventoryState();
    inventory.receive({
      type: "InventoryView",
      selected: 0,
      slots: held ? [{ slot: 0, item: held, count: 1 }] : [],
    });
    const health = new HealthState();
    const healing = new Healing(
      () => new Promise(() => {}),
      () => {},
    );
    render(
      <HealHint healing={healing} health={health} inventory={inventory} />,
    );
    receive(health, { health: hp });
    return healing;
  }
  const use = t("world.health.use", { hp: 40 });

  it("says how to use a salve once health is missing", () => {
    hint("salve", 80);
    expect(screen.getByText(use)).toBeTruthy();
  });

  it("says nothing at full health or with something else in hand", () => {
    hint("salve", 100);
    expect(screen.queryByText(use)).toBeNull();
    hint("stone", 50);
    expect(screen.queryByText(use)).toBeNull();
  });

  it("shows a bar instead while it is used", () => {
    const healing = hint("salve", 50);
    act(() => healing.use(now));
    wait(500);
    expect(screen.queryByText(use)).toBeNull();
    const bar = screen.getByRole("progressbar", {
      name: t("world.health.using"),
    });
    expect(bar.getAttribute("aria-valuenow")).toBe("50");
  });
});
