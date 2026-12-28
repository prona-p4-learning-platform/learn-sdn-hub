import { describe, expect, it, vi } from "vitest";
import type { ContainerView } from "@learn-sdn-hub/automata-core";

import { ContainerState, pileItems } from "../container";

// which container is open (Stage 3 Task 6): only views of the one asked for
// count, until the player or the server closes it

const view = (entityId: number, open = true): ContainerView => ({
  type: "ContainerView",
  entityId,
  open,
  take: open,
  put: open,
  configure: false,
  access: "team",
  owner: null,
  size: open ? 16 : 0,
  slots: open ? [{ slot: 3, item: "wood", count: 5 }] : [],
});

describe("ContainerState", () => {
  it("shows the container it asked for", () => {
    const state = new ContainerState();
    state.receive(view(1));
    expect(state.view).toBeNull();
    state.expect(1);
    state.receive(view(2));
    expect(state.view).toBeNull();
    state.receive(view(1));
    expect(state.view?.entityId).toBe(1);
    expect(state.stackAt(3)).toEqual({ item: "wood", count: 5 });
    expect(state.stackAt(0)).toBeNull();
    // asking for another closes the first
    state.expect(2);
    expect(state.view).toBeNull();
  });

  it("drops a view that arrives after the player closed it", () => {
    const state = new ContainerState();
    const ended = vi.fn();
    state.onEnded(ended);
    state.expect(1);
    state.receive(view(1));
    expect(state.close()).toBe(true);
    expect(state.close()).toBe(false); // nothing to tell the server
    state.receive(view(1));
    expect(state.view).toBeNull();
    expect(ended).not.toHaveBeenCalled();
  });

  it("keeps the open container when an earlier one is refused late", () => {
    const state = new ContainerState();
    state.expect(1);
    state.expect(2);
    state.receive(view(2));
    state.refused(1);
    expect(state.view?.entityId).toBe(2);
    state.refused(2);
    expect(state.view).toBeNull();
  });

  it("says when the server closed it", () => {
    const state = new ContainerState();
    const ended = vi.fn();
    state.onEnded(ended);
    state.expect(1);
    state.receive(view(1));
    state.receive(view(1, false));
    expect(state.view).toBeNull();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(state.close()).toBe(false);
  });
});

it("reads the items a pile shows, and only items", () => {
  expect(pileItems({ rise: 3, items: ["wood", "gold", 4] })).toEqual(["wood"]);
  expect(pileItems({})).toEqual([]);
});
