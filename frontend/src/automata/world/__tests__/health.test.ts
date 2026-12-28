import { type Health, RESPAWN_MS } from "@learn-sdn-hub/automata-core";
import { describe, expect, it, vi } from "vitest";

import { HealthState } from "../health";

// the player's health as the server last sent it (Stage 3 Task 8)

const health = (fields: Partial<Health>): Health => ({
  type: "Health",
  health: 100,
  zone: null,
  suit: "none",
  cause: null,
  dead: null,
  ...fields,
});

describe("HealthState", () => {
  it("starts at full health and follows Health", () => {
    const state = new HealthState();
    const changed = vi.fn();
    state.subscribe(changed);
    expect(state.view.health).toBe(100);
    expect(state.dead).toBe(false);

    state.receive(health({ health: 60, cause: "fall" }), 0);
    expect(state.view.health).toBe(60);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(state.version).toBe(1);
  });

  it("counts down to the respawn from when Health arrived (#246)", () => {
    const state = new HealthState();
    const dead = { respawnMs: RESPAWN_MS, crate: true };
    state.receive(health({ health: 0, cause: "fall", dead }), 1000);
    expect(state.dead).toBe(true);
    expect(state.respawnIn(1000)).toBe(RESPAWN_MS);
    expect(state.respawnIn(3500)).toBe(RESPAWN_MS - 2500);
    expect(state.respawnIn(60_000)).toBe(0);

    state.receive(health({}), 6000);
    expect(state.dead).toBe(false);
    expect(state.respawnIn(6000)).toBeNull();
  });

  it("gives the hurt and heal sounds their cue (#147)", () => {
    const state = new HealthState();
    const cue = vi.fn();
    state.onCue(cue);
    state.receive(health({ health: 60, cause: "fall" }), 0);
    expect(cue.mock.calls).toEqual([["hurt"]]);
    // regeneration and entering a zone are silent
    state.receive(health({ health: 61 }), 2000);
    state.receive(health({ health: 61, zone: "heat" }), 2100);
    expect(cue).toHaveBeenCalledTimes(1);
    state.receive(health({ health: 100, cause: "heal" }), 3000);
    expect(cue.mock.calls.at(-1)).toEqual(["heal"]);
  });

  it("does not repeat the hurt sound for every HP in a hazard zone", () => {
    const state = new HealthState();
    const cue = vi.fn();
    state.onCue(cue);
    for (let i = 1; i <= 10; i++) {
      const at = i * 200; // 5 HP a second
      state.receive(
        health({ health: 100 - i, zone: "heat", cause: "heat" }),
        at,
      );
    }
    expect(cue).toHaveBeenCalledTimes(2);
  });
});
