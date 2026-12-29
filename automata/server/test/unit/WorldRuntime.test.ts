import {
  AUTOMATA_PROTOCOL_VERSION,
  ExploredArea,
  type Message,
  type Move,
  createTerrain,
  dayTimeAt,
  decodeExplored,
  decodeMessage,
  encodeExplored,
  regionsWithin,
} from "@learn-sdn-hub/automata-core";

import type { PlayerRecord } from "../../src/store/players";
import { RETURN_STILL_MS } from "../../src/world/MovementCheck";
import { SAVE_INTERVAL_MS, WorldRuntime } from "../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../fixtures";

// one loaded world (spec section 8.1): players, the 20 Hz tick and
// PlayerStates at 10 Hz, the movement check (spec section 11), stored
// poses (#204) and ReturnToSpawn (#210), run in the test's thread

interface Sent {
  to: number[];
  message: Message;
}

let sent: Sent[];
let runtime: WorldRuntime;
let clock: number;

const alice = { userId: "alice", displayName: "Alice", platformAdmin: false };
const bob = { userId: "bob", displayName: "Bob", platformAdmin: false };
const teacher = { userId: "t", displayName: "Teacher", platformAdmin: true };

function sentTo(sessionId: number): Message[] {
  return sent.filter((s) => s.to.includes(sessionId)).map((s) => s.message);
}

function ofType<T extends Message["type"]>(
  type: T,
): (Sent & { message: Extract<Message, { type: T }> })[] {
  return sent.filter(
    (s): s is Sent & { message: Extract<Message, { type: T }> } =>
      s.message.type === type,
  );
}

const FULL_HEALTH: Message = {
  type: "Health",
  health: 100,
  zone: null,
  suit: "none",
  cause: null,
  dead: null,
};

const M = 256; // 1/256 m per metre
const world = worldRecord("w1", "alice");
const terrain = createTerrain(world.settings, world.generatorVersion);
const spawn = terrain.spawn;
// half an hour and a minute after the world's creation
const NOW = CREATED_AT.getTime() + 31 * 60_000;

// the ground a few metres from the spawn, for valid moves and stored poses
function groundAt(x: number, z: number): { x: number; y: number; z: number } {
  const y = terrain.findGround(x, spawn.y + 8 * M, z);
  if (y === null) throw new Error("no ground");
  return { x, y, z };
}

function move(
  seq: number,
  at: { x: number; y: number; z: number },
  extra: Partial<Move> = {},
): Move {
  return {
    type: "Move",
    seq,
    correction: 0,
    flags: 0,
    yaw: 0,
    ...at,
    ...extra,
  };
}

// subscribes a session to the regions around the spawn (Task 2), so its
// PlayerStates list the players there
function subscribeAtSpawn(sessionId: number): void {
  runtime.subscribe(sessionId, {
    type: "SubscribeRegions",
    regions: regionsWithin(spawn.x / M, spawn.z / M, 64).map(([rx, rz]) => ({
      rx,
      rz,
    })),
  });
}

function record(at: { x: number; y: number; z: number }): PlayerRecord {
  return {
    worldId: "w1",
    userId: "alice",
    ...at,
    yaw: 1234,
    updatedAt: new Date(NOW),
  };
}

beforeEach(() => {
  sent = [];
  clock = NOW;
  runtime = new WorldRuntime(
    world,
    (sessionIds, frame) =>
      sent.push({ to: [...sessionIds], message: decodeMessage(frame) }),
    () => clock,
  );
});

afterEach(() => {
  runtime.stop();
  jest.useRealTimers();
});

describe("joining", () => {
  it("welcomes the first player at the spawn on their first visit", () => {
    runtime.join(11, alice, null);

    expect(sent).toEqual([
      {
        to: [11],
        message: {
          type: "Welcome",
          protocolVersion: AUTOMATA_PROTOCOL_VERSION,
          worldId: "w1",
          playerId: 1,
          tick: 0,
          settings: world.settings,
          generatorVersion: world.generatorVersion,
          dayTimeMs: dayTimeAt(CREATED_AT.getTime(), NOW),
          ...spawn,
          // a new solo team (#29); no development commands (#227)
          teamId: 1,
          devCommands: false,
        },
      },
      // an empty inventory (Stage 3 Task 1), full health (Task 8), the
      // team's unlocks (Task 3) and members (Task 7), no markers yet, and the area around the spawn
      // explored
      {
        to: [11],
        message: { type: "InventoryView", selected: 0, slots: [] },
      },
      { to: [11], message: FULL_HEALTH },
      { to: [11], message: { type: "Unlocks", tier: 1, obtained: [] } },
      {
        to: [11],
        message: expect.objectContaining({
          type: "TeamView",
          teamId: 1,
          solo: true,
        }) as Message,
      },
      { to: [11], message: { type: "MapMarkers", markers: [] } },
      {
        to: [11],
        message: expect.objectContaining({
          type: "ExploredTiles",
        }) as Message,
      },
    ]);
    // the world's terrain, from its stored settings (B5): at the spawn
    expect(spawn.y).toBeGreaterThan(0);
  });

  it("welcomes a returning player where they left (#204)", () => {
    const there = groundAt(spawn.x + 6 * M, spawn.z - 4 * M);
    runtime.join(11, alice, record(there));

    expect(sent[0].message).toEqual(
      expect.objectContaining({ type: "Welcome", ...there, yaw: 1234 }),
    );
  });

  it("starts at the spawn if the stored pose is in rock or off the world", () => {
    const there = groundAt(spawn.x + 6 * M, spawn.z - 4 * M);
    runtime.join(11, alice, record({ ...there, y: there.y - 6 * M }));
    runtime.join(12, bob, record({ ...there, x: 900_000 * M }));

    for (const { message } of ofType("Welcome")) {
      expect(message).toEqual(expect.objectContaining(spawn));
    }
  });

  it("refuses a generator version it does not know", () => {
    expect(
      () => new WorldRuntime({ ...world, generatorVersion: 99 }, () => {}),
    ).toThrow(RangeError);
  });

  it("introduces a new player and the ones already there to each other", () => {
    runtime.join(11, alice, null);
    sent = [];
    runtime.join(12, bob, null);

    expect(sentTo(12)).toEqual([
      expect.objectContaining({ type: "Welcome", playerId: 2 }),
      { type: "InventoryView", selected: 0, slots: [] },
      FULL_HEALTH,
      { type: "Unlocks", tier: 1, obtained: [] },
      expect.objectContaining({ type: "TeamView", teamId: 2 }),
      { type: "MapMarkers", markers: [] },
      expect.objectContaining({ type: "ExploredTiles" }),
      { type: "PlayerJoined", playerId: 1, displayName: "Alice" },
    ]);
    expect(sentTo(11)).toEqual([
      { type: "PlayerJoined", playerId: 2, displayName: "Bob" },
    ]);
  });

  it("counts its players", () => {
    runtime.join(11, alice, null);
    runtime.join(12, bob, null);
    expect(runtime.playerCount).toBe(2);
    runtime.leave(11);
    expect(runtime.playerCount).toBe(1);
  });
});

describe("ticks", () => {
  it("sends each player the others in its regions on every second tick", () => {
    runtime.join(11, alice, null);
    runtime.join(12, bob, null);
    subscribeAtSpawn(11);
    subscribeAtSpawn(12);
    sent = [];

    runtime.step();
    expect(sent).toEqual([]);

    runtime.step();
    expect(sent).toEqual([
      {
        to: [11],
        message: {
          type: "PlayerStates",
          tick: 2,
          entries: [{ playerId: 2, flags: 0, ...spawn, held: null }],
        },
      },
      {
        to: [12],
        message: {
          type: "PlayerStates",
          tick: 2,
          entries: [{ playerId: 1, flags: 0, ...spawn, held: null }],
        },
      },
    ]);
  });

  it("ignores moves of sessions that are not in the world", () => {
    runtime.join(11, alice, null);
    runtime.move(99, move(1, { x: 1, y: 2, z: 3 }));
    runtime.step();
    runtime.step();

    expect(sent.filter((s) => s.to.includes(99))).toEqual([]);
    expect(runtime.playerRecords()).toEqual([
      expect.objectContaining({ userId: "alice", ...spawn }),
    ]);
  });

  it("sends nothing while the world is empty", () => {
    runtime.step();
    runtime.step();
    expect(sent).toEqual([]);
    expect(runtime.tick).toBe(2);
  });

  it("ticks at 20 Hz once started", () => {
    jest.useFakeTimers();
    runtime.join(11, alice, null);
    runtime.start();
    jest.advanceTimersByTime(1000);

    expect(runtime.tick).toBe(20);
    expect(ofType("PlayerStates")).toHaveLength(10);

    runtime.stop();
    jest.advanceTimersByTime(1000);
    expect(runtime.tick).toBe(20);
  });
});

describe("the movement check (spec section 11)", () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it("reports an accepted move, crouched, in the next PlayerStates", () => {
    runtime.join(11, alice, null);
    runtime.join(12, bob, null);
    subscribeAtSpawn(11);
    const step = groundAt(spawn.x + M, spawn.z);
    clock += 250;
    runtime.move(12, move(1, step, { yaw: 16384, flags: 1 }));
    runtime.step();
    runtime.step();

    expect(ofType("PositionCorrection")).toEqual([]);
    const [states] = ofType("PlayerStates");
    expect(states.message.entries).toContainEqual({
      playerId: 2,
      flags: 1,
      ...step,
      yaw: 16384,
      held: null,
    });
  });

  it("answers a teleport with a correction, drops moves in flight, then accepts again", () => {
    runtime.join(11, alice, null);
    sent = [];
    clock += 50;
    runtime.move(11, move(7, groundAt(spawn.x + 40 * M, spawn.z)));

    expect(sent).toEqual([
      {
        to: [11],
        message: {
          type: "PositionCorrection",
          seq: 7,
          correction: 1,
          x: spawn.x,
          y: spawn.y,
          z: spawn.z,
        },
      },
    ]);
    expect(runtime.corrections).toBe(1);
    // logged with the rule that refused it, without names
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/move 7 of player 1 corrected \(speed\)/),
    );

    // sent before the client saw the correction: dropped, no second one
    sent = [];
    clock += 50;
    runtime.move(11, move(8, groundAt(spawn.x + 41 * M, spawn.z)));
    expect(sent).toEqual([]);

    clock += 250;
    const step = groundAt(spawn.x + M, spawn.z);
    runtime.move(11, move(9, step, { correction: 1 }));
    runtime.step();
    runtime.step();
    expect(ofType("PositionCorrection")).toEqual([]);
    expect(runtime.playerRecords()[0]).toEqual(expect.objectContaining(step));
  });

  it("lets platform admins fly and corrects anyone else (#212)", () => {
    runtime.join(11, alice, null);
    runtime.join(12, teacher, null);
    sent = [];
    clock += 500;
    const up = { x: spawn.x, y: spawn.y + 4 * M, z: spawn.z };
    runtime.move(11, move(1, up, { flags: 2 }));
    runtime.move(12, move(1, up, { flags: 2 }));

    expect(ofType("PositionCorrection").map((s) => s.to)).toEqual([[11]]);
  });
});

describe("ReturnToSpawn (#210)", () => {
  const away = () => groundAt(spawn.x + 30 * M, spawn.z + 20 * M);

  it("moves a player who stood still for 10 s to the spawn", () => {
    runtime.join(11, alice, record(away()));
    sent = [];
    runtime.returnToSpawn(11, { type: "ReturnToSpawn", requestId: 5 });

    clock += RETURN_STILL_MS - 1;
    runtime.step();
    expect(sent).toEqual([]);

    clock += 1;
    runtime.step();
    expect(sent.filter((s) => s.message.type !== "PlayerStates")).toEqual([
      {
        to: [11],
        message: {
          type: "PositionCorrection",
          seq: 0,
          correction: 1,
          x: spawn.x,
          y: spawn.y,
          z: spawn.z,
        },
      },
      { to: [11], message: { type: "Result", requestId: 5, code: "ok" } },
    ]);

    // the client continues from the spawn
    sent = [];
    clock += 250;
    runtime.move(
      11,
      move(2, groundAt(spawn.x + M, spawn.z), { correction: 1 }),
    );
    expect(sent).toEqual([]);
  });

  it("is cancelled by a move, and by a second request", () => {
    const start = away();
    runtime.join(11, alice, record(start));
    sent = [];
    runtime.returnToSpawn(11, { type: "ReturnToSpawn", requestId: 5 });
    runtime.returnToSpawn(11, { type: "ReturnToSpawn", requestId: 6 });
    expect(sent).toEqual([
      {
        to: [11],
        message: { type: "Result", requestId: 5, code: "move.cancelled" },
      },
    ]);

    sent = [];
    clock += 500;
    runtime.move(11, move(1, groundAt(start.x + 2 * M, start.z)));
    expect(sent).toEqual([
      {
        to: [11],
        message: { type: "Result", requestId: 6, code: "move.cancelled" },
      },
    ]);
    clock += RETURN_STILL_MS;
    sent = [];
    runtime.step();
    expect(ofType("PositionCorrection")).toEqual([]);
  });

  it("is not cancelled by turning on the spot", () => {
    const start = away();
    runtime.join(11, alice, record(start));
    runtime.returnToSpawn(11, { type: "ReturnToSpawn", requestId: 5 });
    clock += 1000;
    runtime.move(11, move(1, start, { yaw: 30_000 }));
    clock += RETURN_STILL_MS;
    sent = [];
    runtime.step();
    expect(ofType("Result")).toEqual([
      { to: [11], message: { type: "Result", requestId: 5, code: "ok" } },
    ]);
  });
});

describe("leaving", () => {
  it("tells the others and gives the player's record (#204)", () => {
    runtime.join(11, alice, null);
    runtime.join(12, bob, null);
    sent = [];
    clock += 1000;
    const left = runtime.leave(11);

    expect(sent).toEqual([
      { to: [12], message: { type: "PlayerLeft", playerId: 1 } },
    ]);
    expect(left).toEqual({
      worldId: "w1",
      userId: "alice",
      ...spawn,
      explored: expect.any(Uint8Array) as Uint8Array,
      markers: [],
      teamId: 1,
      inventory: [],
      suit: null,
      hotbar: 0,
      health: 100,
      updatedAt: new Date(clock),
    });
    expect(runtime.playerRecords()).toEqual([
      expect.objectContaining({ userId: "bob" }),
    ]);
  });

  it("ignores sessions that are not in the world", () => {
    runtime.join(11, alice, null);
    sent = [];
    expect(runtime.leave(99)).toBeNull();
    expect(sent).toEqual([]);
    expect(runtime.playerCount).toBe(1);
  });
});

describe("lastActiveAt", () => {
  it("is null while nobody has played", () => {
    expect(runtime.lastActiveAt()).toBeNull();
  });

  it("is when the last player left", () => {
    runtime.join(11, alice, null);
    runtime.join(12, bob, null);
    clock = Date.parse("2026-12-02T10:05:00Z");
    runtime.leave(11);
    clock = Date.parse("2026-12-02T10:07:00Z");
    runtime.leave(12);
    clock = Date.parse("2026-12-02T10:17:00Z");

    expect(runtime.lastActiveAt()).toEqual(new Date("2026-12-02T10:07:00Z"));
  });

  it("is now while players are in the world", () => {
    runtime.join(11, alice, null);
    clock = Date.parse("2026-12-02T11:00:00Z");
    expect(runtime.lastActiveAt()).toEqual(new Date("2026-12-02T11:00:00Z"));
  });
});

describe("the explored area and map markers (Task 7a)", () => {
  const CELL = 32 * M;

  function exploredOf(record: PlayerRecord | null): ExploredArea {
    const area = decodeExplored(record?.explored ?? new Uint8Array(0));
    if (area === null) throw new Error("unreadable explored area");
    return area;
  }

  function cell(at: { x: number; z: number }): [number, number] {
    return [Math.floor(at.x / CELL), Math.floor(at.z / CELL)];
  }

  it("sends the explored area after Welcome and grows it with accepted moves", () => {
    runtime.join(11, alice, null);
    const [explored] = ofType("ExploredTiles");
    const area = new ExploredArea();
    for (const tile of explored.message.tiles) area.addTile(tile);
    expect(area.isExplored(...cell(spawn))).toBe(true);

    const step = groundAt(spawn.x + M, spawn.z);
    clock += 250;
    runtime.move(11, move(1, step));
    const record = runtime.leave(11);
    expect(exploredOf(record).isExplored(...cell(step))).toBe(true);
  });

  it("keeps the explored area across leave and re-entry", () => {
    const far = new ExploredArea();
    far.reveal(spawn.x + 2000 * M, spawn.z);
    runtime.join(11, alice, {
      ...record(spawn),
      explored: encodeExplored(far),
    });
    const record2 = runtime.leave(11);
    const area = exploredOf(record2);
    expect(
      area.isExplored(...cell({ x: spawn.x + 2000 * M, z: spawn.z })),
    ).toBe(true);
    expect(area.isExplored(...cell(spawn))).toBe(true);
  });

  it("starts over from an unreadable explored area", () => {
    runtime.join(11, alice, {
      ...record(spawn),
      explored: new Uint8Array([1, 2, 3]),
    });
    expect(exploredOf(runtime.leave(11)).isExplored(...cell(spawn))).toBe(true);
  });

  it("adds and removes markers per player and sends them back", () => {
    runtime.join(11, alice, null);
    runtime.join(12, bob, null);
    sent = [];
    runtime.addMarker(11, {
      type: "AddMapMarker",
      requestId: 1,
      x: 5 * M,
      z: -3 * M,
      label: "Base",
    });

    expect(sentTo(11)).toEqual([
      { type: "Result", requestId: 1, code: "ok", data: { markerId: 1 } },
      {
        type: "MapMarkers",
        markers: [{ id: 1, x: 5 * M, z: -3 * M, label: "Base" }],
      },
    ]);
    expect(sentTo(12)).toEqual([]);

    sent = [];
    runtime.removeMarker(12, {
      type: "RemoveMapMarker",
      requestId: 2,
      markerId: 1,
    });
    expect(sentTo(12)).toEqual([
      { type: "Result", requestId: 2, code: "marker.notFound" },
    ]);

    sent = [];
    runtime.removeMarker(11, {
      type: "RemoveMapMarker",
      requestId: 3,
      markerId: 1,
    });
    expect(sentTo(11)).toEqual([
      { type: "Result", requestId: 3, code: "ok" },
      { type: "MapMarkers", markers: [] },
    ]);
  });

  it("refuses the 101st marker and continues ids after stored ones", () => {
    const markers = Array.from({ length: 100 }, (_, i) => ({
      id: i + 5,
      x: 0,
      z: 0,
      label: "",
    }));
    runtime.join(11, alice, { ...record(spawn), markers });
    expect(ofType("MapMarkers")[0].message.markers).toHaveLength(100);
    sent = [];
    runtime.addMarker(11, {
      type: "AddMapMarker",
      requestId: 1,
      x: 0,
      z: 0,
      label: "",
    });
    expect(sentTo(11)).toEqual([
      { type: "Result", requestId: 1, code: "marker.limit" },
    ]);

    runtime.removeMarker(11, {
      type: "RemoveMapMarker",
      requestId: 2,
      markerId: 5,
    });
    sent = [];
    runtime.addMarker(11, {
      type: "AddMapMarker",
      requestId: 3,
      x: 0,
      z: 0,
      label: "",
    });
    expect(sentTo(11)[0]).toEqual({
      type: "Result",
      requestId: 3,
      code: "ok",
      data: { markerId: 105 },
    });
  });

  it("writes a changed record every 30 s while the player is in the world", () => {
    const saved: PlayerRecord[] = [];
    runtime = new WorldRuntime(
      world,
      () => {},
      () => clock,
      (r) => saved.push(r),
    );
    runtime.join(11, alice, null);
    clock += SAVE_INTERVAL_MS - 1;
    runtime.step();
    expect(saved).toEqual([]);

    clock += 1;
    runtime.step();
    expect(saved).toEqual([expect.objectContaining({ userId: "alice" })]);

    // unchanged since: nothing more
    clock += SAVE_INTERVAL_MS;
    runtime.step();
    expect(saved).toHaveLength(1);

    runtime.addMarker(11, {
      type: "AddMapMarker",
      requestId: 1,
      x: 0,
      z: 0,
      label: "",
    });
    runtime.step();
    expect(saved).toHaveLength(2);
    expect(saved[1].markers).toEqual([{ id: 1, x: 0, z: 0, label: "" }]);
  });
});
