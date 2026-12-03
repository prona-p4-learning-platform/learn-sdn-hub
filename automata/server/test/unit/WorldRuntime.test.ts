import {
  AUTOMATA_PROTOCOL_VERSION,
  type Message,
  createTerrain,
  dayTimeAt,
  decodeMessage,
} from "@learn-sdn-hub/automata-core";

import { WorldRuntime } from "../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../fixtures";

// presence in one world (spec section 8.1): players, the 20 Hz tick and
// PlayerStates at 10 Hz, run in the test's thread

interface Sent {
  to: number[];
  message: Message;
}

let sent: Sent[];
let runtime: WorldRuntime;

const alice = { userId: "alice", displayName: "Alice" };
const bob = { userId: "bob", displayName: "Bob" };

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

const world = worldRecord("w1", "alice");
const spawn = createTerrain(world.settings, world.generatorVersion).spawn;
// half an hour and a minute after the world's creation
const NOW = CREATED_AT.getTime() + 31 * 60_000;

beforeEach(() => {
  sent = [];
  runtime = new WorldRuntime(
    world,
    (sessionIds, frame) =>
      sent.push({ to: [...sessionIds], message: decodeMessage(frame) }),
    () => NOW,
  );
});

afterEach(() => {
  runtime.stop();
  jest.useRealTimers();
});

describe("joining", () => {
  it("welcomes the first player", () => {
    runtime.join(11, alice);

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
        },
      },
    ]);
    // the world's terrain, from its stored settings (B5): at the spawn
    expect(spawn.y).toBeGreaterThan(0);
  });

  it("refuses a generator version it does not know", () => {
    expect(
      () => new WorldRuntime({ ...world, generatorVersion: 99 }, () => {}),
    ).toThrow(RangeError);
  });

  it("introduces a new player and the ones already there to each other", () => {
    runtime.join(11, alice);
    sent = [];
    runtime.join(12, bob);

    expect(sentTo(12)).toEqual([
      expect.objectContaining({ type: "Welcome", playerId: 2 }),
      { type: "PlayerJoined", playerId: 1, displayName: "Alice" },
    ]);
    expect(sentTo(11)).toEqual([
      { type: "PlayerJoined", playerId: 2, displayName: "Bob" },
    ]);
  });

  it("counts its players", () => {
    runtime.join(11, alice);
    runtime.join(12, bob);
    expect(runtime.playerCount).toBe(2);
    runtime.leave(11);
    expect(runtime.playerCount).toBe(1);
  });
});

describe("ticks", () => {
  it("sends PlayerStates to everyone on every second tick", () => {
    runtime.join(11, alice);
    runtime.join(12, bob);
    sent = [];

    runtime.step();
    expect(sent).toEqual([]);

    runtime.step();
    expect(sent).toEqual([
      {
        to: [11, 12],
        message: {
          type: "PlayerStates",
          tick: 2,
          entries: [
            { playerId: 1, ...spawn },
            { playerId: 2, ...spawn },
          ],
        },
      },
    ]);
  });

  it("reports moves in the next PlayerStates", () => {
    runtime.join(11, alice);
    runtime.join(12, bob);
    runtime.move(12, {
      type: "Move",
      seq: 1,
      x: 3 * 256,
      y: 256,
      z: -5 * 256,
      yaw: 16384,
    });
    runtime.step();
    runtime.step();

    const [states] = ofType("PlayerStates");
    expect(states.message.entries).toContainEqual({
      playerId: 2,
      x: 768,
      y: 256,
      z: -1280,
      yaw: 16384,
    });
  });

  it("ignores moves of sessions that are not in the world", () => {
    runtime.join(11, alice);
    runtime.move(99, { type: "Move", seq: 1, x: 1, y: 2, z: 3, yaw: 4 });
    runtime.step();
    runtime.step();

    const [states] = ofType("PlayerStates");
    expect(states.message.entries).toEqual([{ playerId: 1, ...spawn }]);
  });

  it("sends nothing while the world is empty", () => {
    runtime.step();
    runtime.step();
    expect(sent).toEqual([]);
    expect(runtime.tick).toBe(2);
  });

  it("ticks at 20 Hz once started", () => {
    jest.useFakeTimers();
    runtime.join(11, alice);
    runtime.start();
    jest.advanceTimersByTime(1000);

    expect(runtime.tick).toBe(20);
    expect(ofType("PlayerStates")).toHaveLength(10);

    runtime.stop();
    jest.advanceTimersByTime(1000);
    expect(runtime.tick).toBe(20);
  });
});

describe("leaving", () => {
  it("tells the others", () => {
    runtime.join(11, alice);
    runtime.join(12, bob);
    sent = [];
    runtime.leave(11);

    expect(sent).toEqual([
      { to: [12], message: { type: "PlayerLeft", playerId: 1 } },
    ]);
  });

  it("ignores sessions that are not in the world", () => {
    runtime.join(11, alice);
    sent = [];
    runtime.leave(99);
    expect(sent).toEqual([]);
    expect(runtime.playerCount).toBe(1);
  });
});

describe("lastActiveAt", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date("2026-12-02T10:00:00Z") });
  });

  it("is null while nobody has played", () => {
    expect(runtime.lastActiveAt()).toBeNull();
  });

  it("is when the last player left", () => {
    runtime.join(11, alice);
    runtime.join(12, bob);
    jest.setSystemTime(new Date("2026-12-02T10:05:00Z"));
    runtime.leave(11);
    jest.setSystemTime(new Date("2026-12-02T10:07:00Z"));
    runtime.leave(12);
    jest.setSystemTime(new Date("2026-12-02T10:17:00Z"));

    expect(runtime.lastActiveAt()).toEqual(new Date("2026-12-02T10:07:00Z"));
  });

  it("is now while players are in the world", () => {
    runtime.join(11, alice);
    jest.setSystemTime(new Date("2026-12-02T11:00:00Z"));
    expect(runtime.lastActiveAt()).toEqual(new Date("2026-12-02T11:00:00Z"));
  });
});
