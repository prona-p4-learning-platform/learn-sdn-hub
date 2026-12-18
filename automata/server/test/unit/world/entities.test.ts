import {
  type Entity,
  type Message,
  type Move,
  ObjectKind,
  ONE,
  type RegionCoords,
  createTerrain,
  decodeMessage,
  regionKey,
} from "@learn-sdn-hub/automata-core";

import type { EntityRecord, WorldObjectRecord } from "../../../src/store/Store";
import type { PlayerRecord } from "../../../src/store/players";
import { BATCH_DELAY_MS } from "../../../src/world/Batch";
import type { PlaceInput } from "../../../src/world/Entities";
import {
  type RuntimeOptions,
  WorldRuntime,
} from "../../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../../fixtures";

// the entity layer of a loaded world (Stage 3 Task 2): entities and their
// regions, subscriptions and snapshots, presence by region, collision in
// the movement check, the development Build ops (#227), and their records

interface Sent {
  to: number[];
  message: Message;
}

const M = 256;
const world = worldRecord("w1", "alice");
const terrain = createTerrain(world.settings, world.generatorVersion);
const spawn = terrain.spawn;
const NOW = CREATED_AT.getTime() + 31 * 60_000;

const alice = { userId: "alice", displayName: "Alice", platformAdmin: false };
const bob = { userId: "bob", displayName: "Bob", platformAdmin: false };
const teacher = { userId: "t", displayName: "Teacher", platformAdmin: true };

// the spawn in metres, its region and the one east of it
const sx = Math.floor(spawn.x / M);
const sy = Math.floor(spawn.y / M);
const sz = Math.floor(spawn.z / M);
const home: RegionCoords = {
  rx: Math.floor(sx / 64),
  rz: Math.floor(sz / 64),
};
const east: RegionCoords = { rx: home.rx + 1, rz: home.rz };
const homeKey = regionKey(home.rx, home.rz);

let sent: Sent[];
let runtime: WorldRuntime;
let clock: number;

function start(options: RuntimeOptions = {}): void {
  sent = [];
  clock = NOW;
  runtime = new WorldRuntime(
    world,
    (sessionIds, frame) =>
      sent.push({ to: [...sessionIds], message: decodeMessage(frame) }),
    () => clock,
    () => {},
    options,
  );
}

beforeEach(() => start({ devCommands: true }));
afterEach(() => runtime.stop());

function ofType<T extends Message["type"]>(
  type: T,
): (Sent & { message: Extract<Message, { type: T }> })[] {
  return sent.filter(
    (s): s is Sent & { message: Extract<Message, { type: T }> } =>
      s.message.type === type,
  );
}

function subscribe(sessionId: number, ...regions: RegionCoords[]): void {
  runtime.subscribe(sessionId, { type: "SubscribeRegions", regions });
}

// a lantern at a cell of a region, relative to its corner
function lanternIn(
  region: RegionCoords,
  x: number,
  z: number,
  y = sy + 3,
): PlaceInput {
  return {
    kind: "lantern",
    cell: { x: region.rx * 64 + x, y, z: region.rz * 64 + z },
    rotation: 0,
    teamId: 1,
    builder: "alice",
  };
}

function place(input: PlaceInput): Entity {
  const entity = runtime.placeEntity(input);
  if (entity === null) throw new Error("not placed");
  return entity;
}

function groundAt(x: number, z: number): { x: number; y: number; z: number } {
  const y = terrain.findGround(x, spawn.y + 8 * M, z);
  if (y === null) throw new Error("no ground");
  return { x, y, z };
}

function move(seq: number, at: { x: number; y: number; z: number }): Move {
  return { type: "Move", seq, correction: 0, flags: 0, yaw: 0, ...at };
}

function stored(at: { x: number; y: number; z: number }): PlayerRecord {
  return {
    worldId: "w1",
    userId: "bob",
    ...at,
    yaw: 0,
    updatedAt: new Date(NOW),
  };
}

describe("region subscriptions", () => {
  it("send the region's snapshot first, then its changes", () => {
    runtime.join(11, alice, null);
    const before = place(lanternIn(home, 1, 1));
    sent = [];
    subscribe(11, home);

    expect(sent).toEqual([
      {
        to: [11],
        message: {
          type: "RegionSnapshot",
          ...home,
          part: 0,
          parts: 1,
          entities: [before],
          harvested: [],
        },
      },
    ]);

    sent = [];
    const added = place(lanternIn(home, 2, 2));
    const turned = { ...added, rotation: 2 as const, config: { on: true } };
    expect(runtime.updateEntity(turned)).toBe(true);
    expect(runtime.removeEntity(before.entityId)?.entityId).toBe(
      before.entityId,
    );
    expect(sent).toEqual([
      { to: [11], message: { type: "EntityAdded", entity: added } },
      { to: [11], message: { type: "EntityUpdated", entity: turned } },
      {
        to: [11],
        message: { type: "EntityRemoved", entityId: before.entityId },
      },
    ]);
  });

  it("tell an entity's changes to its region's subscribers and nobody else", () => {
    runtime.join(11, alice, null);
    runtime.join(12, bob, null);
    subscribe(11, home);
    subscribe(12, east);
    sent = [];

    const mine = place(lanternIn(home, 5, 5));
    const theirs = place(lanternIn(east, 5, 5));
    expect(sent).toEqual([
      { to: [11], message: { type: "EntityAdded", entity: mine } },
      { to: [12], message: { type: "EntityAdded", entity: theirs } },
    ]);

    // moved into the other region: gone for one, new for the other
    sent = [];
    const moved = { ...mine, cell: { ...mine.cell, x: east.rx * 64 + 9 } };
    expect(runtime.updateEntity(moved)).toBe(true);
    expect(sent).toEqual([
      {
        to: [11],
        message: { type: "EntityRemoved", entityId: mine.entityId },
      },
      { to: [12], message: { type: "EntityAdded", entity: moved } },
    ]);
  });

  it("stop with the region left out, and send a fresh snapshot when it is back", () => {
    runtime.join(11, alice, null);
    subscribe(11, home, east);
    subscribe(11, east);
    sent = [];
    const entity = place(lanternIn(home, 3, 3));
    expect(sent).toEqual([]);

    subscribe(11, east, home);
    expect(sent).toEqual([
      {
        to: [11],
        message: expect.objectContaining({
          type: "RegionSnapshot",
          ...home,
          entities: [entity],
        }) as Message,
      },
    ]);
  });

  it("leave out regions beyond reach of the player", () => {
    runtime.join(11, alice, null);
    sent = [];
    const far = { rx: home.rx + 20, rz: home.rz }; // over 1 km away
    subscribe(11, far, home);
    expect(ofType("RegionSnapshot").map((s) => s.message.rx)).toEqual([
      home.rx,
    ]);
    sent = [];
    place(lanternIn(far, 1, 1));
    expect(sent).toEqual([]);
  });

  it("pace snapshots, nearest first", () => {
    // three busy regions: each snapshot is about 48 KB
    const regions = [east, { rx: home.rx + 2, rz: home.rz }, home];
    for (const region of regions) {
      for (let i = 0; i < 2_000; i++) {
        place(lanternIn(region, i % 64, Math.floor(i / 64)));
      }
    }
    runtime.join(11, alice, null);
    sent = [];
    subscribe(11, ...regions);
    const order = () =>
      ofType("RegionSnapshot").map((s) => `${s.message.rx}:${s.message.part}`);
    expect(order()).toEqual([`${home.rx}:0`]);

    runtime.step();
    expect(order()).toEqual([`${home.rx}:0`, `${east.rx}:0`]);
    runtime.step();
    expect(order()).toHaveLength(3);
    const total = ofType("RegionSnapshot").reduce(
      (sum, s) => sum + s.message.entities.length,
      0,
    );
    expect(total).toBe(6_000);
  });

  it("end when the player leaves", () => {
    runtime.join(11, alice, null);
    subscribe(11, home);
    runtime.leave(11);
    sent = [];
    place(lanternIn(home, 1, 1));
    expect(sent).toEqual([]);
  });
});

describe("presence by region", () => {
  it("lists only the other players standing in the subscribed regions", () => {
    const far = groundAt(spawn.x + 300 * M, spawn.z);
    runtime.join(11, alice, null);
    runtime.join(12, bob, stored(far));
    subscribe(11, home);
    sent = [];
    runtime.step();
    runtime.step();
    expect(ofType("PlayerStates").find((s) => s.to[0] === 11)?.message).toEqual(
      { type: "PlayerStates", tick: 2, entries: [] },
    );

    const farRegion = {
      rx: Math.floor(Math.floor(far.x / M) / 64),
      rz: Math.floor(Math.floor(far.z / M) / 64),
    };
    subscribe(11, home, farRegion);
    sent = [];
    runtime.step();
    runtime.step();
    expect(
      ofType("PlayerStates").find((s) => s.to[0] === 11)?.message.entries,
    ).toEqual([expect.objectContaining({ playerId: 2, ...far })]);
  });
});

describe("collision (#104, #205)", () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it("stops a player at a building", () => {
    runtime.join(11, alice, null);
    const target = groundAt(spawn.x + 4 * M, spawn.z);
    // a wall across the way, two metres east of the spawn
    place({
      kind: "wall",
      cell: { x: sx + 2, y: sy - 1, z: sz - 2 },
      rotation: 1,
      teamId: 1,
      builder: "t",
    });
    sent = [];
    clock += 1000;
    runtime.move(11, move(1, target));
    expect(ofType("PositionCorrection")).toHaveLength(1);
  });

  it("lets a player walk where the building was", () => {
    runtime.join(11, alice, null);
    const target = groundAt(spawn.x + 4 * M, spawn.z);
    const wall = place({
      kind: "wall",
      cell: { x: sx + 2, y: sy - 1, z: sz - 2 },
      rotation: 1,
      teamId: 1,
      builder: "t",
    });
    runtime.removeEntity(wall.entityId);
    sent = [];
    clock += 1000;
    runtime.move(11, move(1, target));
    expect(ofType("PositionCorrection")).toEqual([]);
  });

  it("stops colliding with a harvested tree", () => {
    const tree = [-1, 0, 1]
      .flatMap((dx) =>
        [-1, 0, 1].map((dz) => terrain.objectsIn(home.rx + dx, home.rz + dz)),
      )
      .flat()
      .find((o) => o.kind === ObjectKind.tree);
    if (!tree) throw new Error("no tree near the spawn");
    const trunk = () =>
      runtime.physics.inCollider(
        tree.x * M,
        Math.floor((tree.groundQ / ONE) * M) + M,
        tree.z * M,
      );
    expect(trunk()).toBe(true);
    expect(runtime.harvestObject(tree.id)).toBe(true);
    expect(runtime.harvestObject(tree.id)).toBe(false);
    expect(trunk()).toBe(false);
  });
});

describe("Build, until Task 4 (#227)", () => {
  const devPlace = {
    type: "Build",
    requestId: 3,
    op: "devPlace",
    kind: "furnace",
    x: 0,
    y: 0,
    z: 0,
    rotation: 1,
  } as const;

  it("places and removes entities for platform admins with the flag", () => {
    runtime.join(12, teacher, null);
    sent = [];
    runtime.build(12, devPlace);
    runtime.build(12, { ...devPlace, requestId: 4, x: 1 });
    runtime.build(12, {
      type: "Build",
      requestId: 5,
      op: "devRemove",
      entityId: 1,
    });
    runtime.build(12, {
      type: "Build",
      requestId: 6,
      op: "devRemove",
      entityId: 1,
    });
    expect(ofType("Result").map((s) => s.message)).toEqual([
      { type: "Result", requestId: 3, code: "ok", data: { entityId: 1 } },
      { type: "Result", requestId: 4, code: "build.occupied" },
      { type: "Result", requestId: 5, code: "ok" },
      { type: "Result", requestId: 6, code: "build.notFound" },
    ]);
  });

  it("builds for the caller's team and records the builder (#36)", () => {
    runtime.join(12, teacher, null);
    runtime.build(12, devPlace);
    const entity = runtime.entities.get(1);
    expect(entity).toEqual({
      entityId: 1,
      kind: "furnace",
      cell: { x: 0, y: 0, z: 0 },
      rotation: 1,
      height: 2,
      teamId: 1,
      config: {},
    });
    expect(runtime.entities.builderOf(1)).toBe("t");
  });

  it("refuses everyone else, and everyone without the flag", () => {
    runtime.join(11, alice, null);
    runtime.build(11, devPlace);
    start({ devCommands: false });
    runtime.join(12, teacher, null);
    runtime.build(12, devPlace);
    expect(ofType("Result").map((s) => s.message.code)).toEqual([
      "permission.denied",
    ]);
    expect(runtime.entities.size).toBe(0);
  });
});

describe("records", () => {
  it("writes entities and harvested objects with the batch", () => {
    const saved: EntityRecord[] = [];
    const deleted: number[] = [];
    const objects: WorldObjectRecord[] = [];
    start({
      saveEntity: (record) => saved.push(record),
      deleteEntity: (_worldId, entityId) => deleted.push(entityId),
      saveWorldObject: (record) => objects.push(record),
    });
    const kept = place(lanternIn(home, 1, 1));
    const gone = place(lanternIn(home, 2, 1));
    runtime.removeEntity(gone.entityId);
    runtime.harvestObject("tree:0:0:1");
    clock += BATCH_DELAY_MS - 1;
    runtime.step();
    expect(saved).toEqual([]);

    clock += 1;
    runtime.step();
    expect(saved).toEqual([
      {
        worldId: "w1",
        entityId: kept.entityId,
        region: homeKey,
        kind: "lantern",
        ...{ x: kept.cell.x, y: kept.cell.y, z: kept.cell.z },
        rotation: 0,
        height: 1,
        teamId: 1,
        builder: "alice",
        config: {},
        placedAt: new Date(NOW),
      },
    ]);
    expect(deleted).toEqual([gone.entityId]);
    expect(objects).toEqual([
      {
        worldId: "w1",
        objectId: "tree:0:0:1",
        region: regionKey(0, 0),
        state: "harvested",
        changedAt: new Date(NOW),
      },
    ]);
  });

  it("loads stored entities and harvested objects, leaving out what it cannot read", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const record = (entityId: number, x: number, kind = "furnace") => ({
      worldId: "w1",
      entityId,
      region: regionKey(0, 0),
      kind,
      x,
      y: 0,
      z: 0,
      rotation: 0,
      height: 2,
      teamId: 1,
      builder: "alice",
      config: {},
      placedAt: CREATED_AT,
    });
    start({
      entities: [
        record(1, 0),
        record(2, 1), // overlaps the first
        record(7, 10, "teleporter"), // unknown here
        record(4, 20),
      ],
      worldObjects: [
        {
          worldId: "w1",
          objectId: "stone:0:0:2",
          region: regionKey(0, 0),
          state: "harvested",
          changedAt: CREATED_AT,
        },
      ],
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("2 stored entities left out"),
    );
    warn.mockRestore();

    expect(runtime.entities.size).toBe(2);
    expect(runtime.entities.snapshot(regionKey(0, 0))).toEqual([
      expect.objectContaining({
        entities: [
          expect.objectContaining({ entityId: 1 }),
          expect.objectContaining({ entityId: 4 }),
        ],
        harvested: ["stone:0:0:2"],
      }),
    ]);
    // ids go on after the largest stored one, read or not
    expect(place(lanternIn({ rx: 0, rz: 0 }, 40, 40)).entityId).toBe(8);
    // the occupancy holds what was read
    expect(
      runtime.placeEntity({
        ...lanternIn({ rx: 0, rz: 0 }, 0, 0),
        cell: { x: 1, y: 1, z: 1 },
      }),
    ).toBeNull();
  });
});
