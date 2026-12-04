import { ExploredArea } from "@learn-sdn-hub/automata-core";
import { describe, expect, it, vi } from "vitest";

import { MapState } from "../mapState";

const M = 256;

describe("map state (Task 7a)", () => {
  it("reveals around the start and as the player moves", () => {
    const state = new MapState({ x: 0, z: 0, yaw: 0 });
    expect(state.explored.isExplored(0, 0)).toBe(true);
    expect(state.explored.isExplored(20, 0)).toBe(false);
    const before = state.exploredVersion;

    state.moveTo(1, 0, 0); // a metre: not yet
    expect(state.exploredVersion).toBe(before);
    state.moveTo(640, 0, 1.5);
    expect(state.explored.isExplored(20, 0)).toBe(true);
    expect(state.exploredVersion).toBeGreaterThan(before);
    expect(state.pose).toEqual({ x: 640, z: 0, yaw: 1.5 });
  });

  it("merges the server's explored tiles", () => {
    const state = new MapState({ x: 0, z: 0, yaw: 0 });
    const far = new ExploredArea();
    far.reveal(5000 * M, 5000 * M);
    state.receive({ type: "ExploredTiles", tiles: far.tiles() });
    expect(state.explored.isExplored(156, 156)).toBe(true);
    expect(state.explored.isExplored(0, 0)).toBe(true);
  });

  it("tells its subscribers about new markers", () => {
    const state = new MapState({ x: 0, z: 0, yaw: 0 });
    const listener = vi.fn();
    const off = state.subscribe(listener);
    const markers = [{ id: 1, x: 0, z: 0, label: "A" }];
    state.receive({ type: "MapMarkers", markers });
    expect(state.markers).toEqual(markers);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    state.receive({ type: "MapMarkers", markers: [] });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
