import { describe, expect, it } from "vitest";
import {
  type Entity,
  type RegionCoords,
  regionKey,
} from "@learn-sdn-hub/automata-core";

import { EntityState } from "../entities";

// the client's entities (Stage 3 Task 2): subscriptions follow the player,
// and snapshots, additions, updates and removals apply in order

function lantern(entityId: number, x: number, z: number, y = 0): Entity {
  return {
    entityId,
    kind: "lantern",
    cell: { x, y, z },
    rotation: 0,
    height: 1,
    teamId: 1,
    config: {},
  };
}

function snapshot(
  rx: number,
  rz: number,
  entities: Entity[],
  harvested: string[] = [],
  part = 0,
  parts = 1,
) {
  return {
    type: "RegionSnapshot" as const,
    rx,
    rz,
    part,
    parts,
    entities,
    harvested,
  };
}

function tracked() {
  const sent: RegionCoords[][] = [];
  const state = new EntityState((regions) => sent.push(regions));
  return { state, sent };
}

const keys = (regions: RegionCoords[]) =>
  regions.map(({ rx, rz }) => `${rx},${rz}`).sort();

describe("EntityState harvested objects (Stage 3 Task 3)", () => {
  it("marks an object harvested in a region whose snapshot arrived, else waits for it", () => {
    const { state } = tracked();
    state.follow(32, 32, 100);
    state.receive(snapshot(0, 0, []));
    const before = state.harvestedVersion;
    state.receive({ type: "ObjectHarvested", objectId: "tree:0:0:3" });
    expect(state.set.isHarvested("tree:0:0:3")).toBe(true);
    expect(state.harvestedVersion).toBeGreaterThan(before);
    // a region without its snapshot: the snapshot will bring it
    state.receive({ type: "ObjectHarvested", objectId: "tree:1:0:3" });
    expect(state.set.isHarvested("tree:1:0:3")).toBe(false);
  });
});

describe("EntityState subscriptions", () => {
  it("subscribes to the regions within the view distance, once", () => {
    const { state, sent } = tracked();
    state.follow(32, 32, 100);
    expect(sent).toHaveLength(1);
    expect(keys(sent[0])).toContain("0,0");
    expect(keys(sent[0])).toContain("-2,0"); // its east edge 96 m away
    expect(keys(sent[0])).not.toContain("2,1"); // 101 m
    state.follow(32, 32, 100);
    expect(sent).toHaveLength(1); // nothing changed
  });

  it("keeps a region a region longer than it asks for it", () => {
    const { state, sent } = tracked();
    state.follow(32, 32, 100);
    // 8 m east: region -2 is 104 m away, but kept; 2,1 is new
    state.follow(40, 32, 100);
    expect(sent).toHaveLength(2);
    expect(keys(sent[1])).toContain("-2,0");
    expect(keys(sent[1])).toContain("2,1");
    // 100 m further: dropped
    state.follow(140, 32, 100);
    expect(keys(sent[2])).not.toContain("-2,0");
    expect(keys(sent[2])).toContain("3,0");
  });

  it("asks for no more than the largest subscription distance", () => {
    const { state, sent } = tracked();
    state.follow(0, 0, 5_000);
    expect(sent[0].length).toBeLessThan(800);
  });
});

describe("EntityState messages", () => {
  it("applies a snapshot, then additions, updates and removals in order", () => {
    const { state } = tracked();
    state.follow(32, 32, 10);
    const before = state.version;
    state.receive(snapshot(0, 0, [lantern(1, 1, 1), lantern(2, 2, 2)]));
    expect(state.isLoaded(0, 0)).toBe(true);
    state.receive({ type: "EntityAdded", entity: lantern(3, 3, 3) });
    state.receive({
      type: "EntityUpdated",
      entity: { ...lantern(1, 1, 1), rotation: 2, config: { on: true } },
    });
    state.receive({ type: "EntityRemoved", entityId: 2 });

    expect(state.entities()).toEqual([
      { ...lantern(1, 1, 1), rotation: 2, config: { on: true } },
      lantern(3, 3, 3),
    ]);
    expect(state.version).toBeGreaterThan(before);
    // the occupancy follows: the removed lantern's cell is free
    expect(state.set.occupancy.at(2, 0, 2)).toBeNull();
    expect(state.set.occupancy.at(3, 0, 3)).toBe(3);
  });

  it("ignores changes in a region before its snapshot, which brings them", () => {
    const { state } = tracked();
    state.follow(32, 32, 10);
    state.receive({ type: "EntityAdded", entity: lantern(1, 1, 1) });
    expect(state.entities()).toEqual([]);
    state.receive(snapshot(0, 0, [lantern(1, 1, 1)]));
    expect(state.entities()).toEqual([lantern(1, 1, 1)]);
  });

  it("puts a snapshot's parts together; part 0 starts the region over", () => {
    const { state } = tracked();
    state.follow(32, 32, 10);
    state.receive(snapshot(0, 0, [lantern(9, 9, 9)]));
    state.receive(snapshot(0, 0, [lantern(1, 1, 1)], [], 0, 2));
    expect(state.isLoaded(0, 0)).toBe(false);
    state.receive(snapshot(0, 0, [lantern(2, 2, 2)], ["tree:0:0:4"], 1, 2));
    expect(state.isLoaded(0, 0)).toBe(true);
    expect(state.entities().map((e) => e.entityId)).toEqual([1, 2]);
    expect(state.set.isHarvested("tree:0:0:4")).toBe(true);
  });

  it("forgets a region it no longer subscribes to, and ignores its late news", () => {
    const { state } = tracked();
    state.follow(32, 32, 10);
    state.receive(snapshot(0, 0, [lantern(1, 1, 1)], ["stone:0:0:1"]));
    const harvested = state.harvestedVersion;
    state.follow(5_000, 32, 10);
    expect(state.entities()).toEqual([]);
    expect(state.set.isHarvested("stone:0:0:1")).toBe(false);
    expect(state.harvestedVersion).toBeGreaterThan(harvested);

    state.receive(snapshot(0, 0, [lantern(1, 1, 1)]));
    state.receive({ type: "EntityAdded", entity: lantern(2, 2, 2) });
    expect(state.entities()).toEqual([]);
    expect(state.isLoaded(0, 0)).toBe(false);
  });

  it("drops an entity that moved into a region it does not hold", () => {
    const { state } = tracked();
    state.follow(32, 32, 10);
    state.receive(snapshot(0, 0, [lantern(1, 1, 1)]));
    state.receive({ type: "EntityUpdated", entity: lantern(1, 900, 1) });
    expect(state.entities()).toEqual([]);
    expect(regionKey(14, 0)).not.toBe(regionKey(0, 0));
  });
});
