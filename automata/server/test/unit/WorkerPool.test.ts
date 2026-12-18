import {
  type Message,
  decodeMessage,
  encodeMessage,
  type Welcome,
  createTerrain,
} from "@learn-sdn-hub/automata-core";

import {
  type PoolOptions,
  type WorkerLike,
  WorkerPool,
  threadSpawner,
} from "../../src/WorkerPool";
import type {
  FromWorker,
  LoadOutcome,
  ToWorker,
} from "../../src/worker/messages";
import { MemoryStore } from "../../src/store/MemoryStore";
import { worldRecord } from "../fixtures";
import { inProcessWorkers } from "./helpers/inProcessWorkers";

// spec section 8.1 and 8.2: worlds load into the least-loaded worker, unload
// after the idle timeout; #175: a loaded world's worker writes its metadata;
// #183: the loaded-world cap

const alice = { userId: "alice", displayName: "Alice", platformAdmin: false };
const bob = { userId: "bob", displayName: "Bob", platformAdmin: false };
const IDLE_MS = 60_000;

// a worker the test drives by hand; by default it answers load and unload
// in a microtask, like a fast real worker
class FakeWorker implements WorkerLike {
  readonly posted: ToWorker[] = [];
  loadOutcome: LoadOutcome = "ok";
  answerLoads = true;
  answerUnloads = true;
  answerUpdates = true;
  updateOk = true;
  terminated = false;
  private listener: (message: FromWorker) => void = () => {};
  private exitListener: (exitCode: number) => void = () => {};

  post(message: ToWorker): void {
    this.posted.push(message);
    if (message.op === "load" && this.answerLoads) {
      const outcome = this.loadOutcome;
      void Promise.resolve().then(() =>
        this.reply({ op: "loaded", worldId: message.worldId, outcome }),
      );
    }
    if (message.op === "unload" && this.answerUnloads) {
      void Promise.resolve().then(() =>
        this.reply({ op: "unloaded", worldId: message.worldId }),
      );
    }
    if (message.op === "update" && this.answerUpdates) {
      const ok = this.updateOk;
      void Promise.resolve().then(() =>
        this.reply({
          op: "updated",
          worldId: message.worldId,
          updateId: message.updateId,
          ok,
        }),
      );
    }
  }

  onMessage(listener: (message: FromWorker) => void): void {
    this.listener = listener;
  }

  onExit(listener: (exitCode: number) => void): void {
    this.exitListener = listener;
  }

  terminate(): Promise<void> {
    this.terminated = true;
    return Promise.resolve();
  }

  reply(message: FromWorker): void {
    this.listener(message);
  }

  exit(exitCode: number): void {
    this.exitListener(exitCode);
  }

  // "load w1", "join w1 #1", … for compact assertions
  ops(): string[] {
    return this.posted.map((message) =>
      "sessionId" in message
        ? `${message.op} ${message.worldId} #${message.sessionId}`
        : `${message.op} ${message.worldId}`,
    );
  }
}

let fakes: FakeWorker[];
// settings for the fakes makePool spawns next
let fakeDefaults: Partial<
  Pick<FakeWorker, "loadOutcome" | "answerLoads" | "answerUpdates">
>;
let sink: {
  deliver: jest.Mock;
  malformed: jest.Mock;
  lost: jest.Mock;
};
let pool: WorkerPool | undefined;

function makePool(options: Partial<PoolOptions> = {}): WorkerPool {
  pool = new WorkerPool({
    size: 2,
    idleUnloadMs: IDLE_MS,
    maxLoadedWorlds: 50,
    spawn: () => {
      const fake = Object.assign(new FakeWorker(), fakeDefaults);
      fakes.push(fake);
      return fake;
    },
    ...options,
  });
  pool.connect(sink);
  return pool;
}

// lets promise chains and MessagePort deliveries run (setImmediate stays
// real in the fake-timer tests)
async function settle(rounds = 10): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function waitFor(
  condition: () => boolean | Promise<boolean>,
  what: string,
  timeoutMs = 5000,
): Promise<void> {
  const start = Date.now();
  while (!(await condition())) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out: ${what}`);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

beforeEach(() => {
  fakes = [];
  fakeDefaults = {};
  sink = { deliver: jest.fn(), malformed: jest.fn(), lost: jest.fn() };
  pool = undefined;
});

afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await pool?.close();
});

describe("loading", () => {
  it("starts workers only when a world needs one", async () => {
    const pool = makePool({ size: 3 });
    expect(fakes).toHaveLength(0);

    await pool.enter("w1", 1, alice);
    expect(fakes).toHaveLength(1);
  });

  it("loads each world into the least-loaded worker", async () => {
    const pool = makePool({ size: 2 });
    await pool.enter("w1", 1, alice);
    await pool.enter("w2", 2, bob);
    await pool.enter("w3", 3, alice);

    expect(fakes[0].ops()).toEqual([
      "load w1",
      "join w1 #1",
      "load w3",
      "join w3 #3",
    ]);
    expect(fakes[1].ops()).toEqual(["load w2", "join w2 #2"]);
  });

  it("loads a world once for concurrent entries", async () => {
    const pool = makePool();
    const outcomes = await Promise.all([
      pool.enter("w1", 1, alice),
      pool.enter("w1", 2, bob),
    ]);

    expect(outcomes).toEqual(["ok", "ok"]);
    expect(fakes[0].ops()).toEqual(["load w1", "join w1 #1", "join w1 #2"]);
  });

  it("passes the player to the world's worker", async () => {
    const pool = makePool();
    await pool.enter("w1", 1, alice);

    expect(fakes[0].posted[1]).toEqual({
      op: "join",
      worldId: "w1",
      sessionId: 1,
      player: alice,
    });
  });

  it.each<LoadOutcome>(["world.notFound", "server.unavailable"])(
    "answers %s when the worker cannot load the world, and forgets it",
    async (outcome) => {
      fakeDefaults = { loadOutcome: outcome };
      const pool = makePool({ size: 1 });

      expect(await pool.enter("w1", 1, alice)).toBe(outcome);
      expect(pool.isLoaded("w1")).toBe(false);

      fakes[0].loadOutcome = "ok";
      expect(await pool.enter("w1", 1, alice)).toBe("ok");
      expect(fakes[0].ops()).toEqual(["load w1", "load w1", "join w1 #1"]);
    },
  );
});

describe("routing", () => {
  it("sends frames and leaves to the world's worker", async () => {
    const pool = makePool();
    await pool.enter("w1", 1, alice);
    pool.forward("w1", 1, new Uint8Array([0x41, 1, 2]));
    pool.leave("w1", 1);

    expect(fakes[0].ops()).toEqual([
      "load w1",
      "join w1 #1",
      "frame w1 #1",
      "leave w1 #1",
    ]);
    expect(fakes[0].posted[2]).toMatchObject({
      frame: new Uint8Array([0x41, 1, 2]),
    });
  });

  it("drops frames of sessions that are not in the world", async () => {
    const pool = makePool();
    await pool.enter("w1", 1, alice);
    pool.forward("w1", 2, new Uint8Array([0x41]));
    pool.forward("w9", 1, new Uint8Array([0x41]));

    expect(fakes[0].ops()).toEqual(["load w1", "join w1 #1"]);
  });

  it("passes the worker's output to the sink", async () => {
    const pool = makePool();
    await pool.enter("w1", 1, alice);
    const frame = new Uint8Array([0x44, 1, 0, 0, 0]);
    fakes[0].reply({ op: "send", worldId: "w1", sessionIds: [1, 2], frame });
    fakes[0].reply({ op: "malformed", worldId: "w1", sessionId: 1 });

    expect(sink.deliver).toHaveBeenCalledWith("w1", [1, 2], frame);
    expect(sink.malformed).toHaveBeenCalledWith("w1", 1);
  });
});

describe("idle unload (spec section 8.2)", () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
  });

  it("unloads a world after the idle timeout without players", async () => {
    const pool = makePool();
    await pool.enter("w1", 1, alice);
    pool.leave("w1", 1);

    jest.advanceTimersByTime(IDLE_MS - 1);
    expect(fakes[0].ops()).not.toContain("unload w1");

    jest.advanceTimersByTime(1);
    expect(fakes[0].ops()).toContain("unload w1");
    await settle();
    expect(pool.isLoaded("w1")).toBe(false);
  });

  it("keeps a world whose players come back", async () => {
    const pool = makePool();
    await pool.enter("w1", 1, alice);
    pool.leave("w1", 1);
    jest.advanceTimersByTime(IDLE_MS / 2);
    await pool.enter("w1", 2, bob);
    jest.advanceTimersByTime(IDLE_MS * 2);

    expect(fakes[0].ops()).not.toContain("unload w1");
    expect(pool.isLoaded("w1")).toBe(true);
  });

  it("loads a world that is still unloading again once the unload is done", async () => {
    const pool = makePool({ size: 1 });
    await pool.enter("w1", 1, alice);
    fakes[0].answerUnloads = false;
    pool.leave("w1", 1);
    jest.advanceTimersByTime(IDLE_MS);

    const entered = pool.enter("w1", 2, bob);
    await settle();
    expect(fakes[0].ops()).toEqual([
      "load w1",
      "join w1 #1",
      "leave w1 #1",
      "unload w1",
    ]);

    fakes[0].reply({ op: "unloaded", worldId: "w1" });
    fakes[0].answerUnloads = true; // for close() in afterEach
    expect(await entered).toBe("ok");
    expect(fakes[0].ops().slice(4)).toEqual(["load w1", "join w1 #2"]);
  });
});

describe("loaded-world cap (#183)", () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
  });

  it("unloads the world that has been empty longest to make room", async () => {
    const pool = makePool({ size: 1, maxLoadedWorlds: 2 });
    await pool.enter("w1", 1, alice);
    await pool.enter("w2", 2, bob);
    pool.leave("w1", 1);
    jest.advanceTimersByTime(1000);
    pool.leave("w2", 2);

    expect(await pool.enter("w3", 3, alice)).toBe("ok");
    expect(fakes[0].ops().slice(-3)).toEqual([
      "unload w1",
      "load w3",
      "join w3 #3",
    ]);
    expect(pool.isLoaded("w1")).toBe(false);
    expect(pool.isLoaded("w2")).toBe(true);
  });

  it("answers server.busy when every loaded world has players", async () => {
    const pool = makePool({ size: 1, maxLoadedWorlds: 1 });
    await pool.enter("w1", 1, alice);

    expect(await pool.enter("w2", 2, bob)).toBe("server.busy");
    expect(fakes[0].ops()).toEqual(["load w1", "join w1 #1"]);
  });
});

describe("failures", () => {
  it("reports the sessions of a worker that exits, and replaces the worker", async () => {
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    const pool = makePool({ size: 1 });
    await pool.enter("w1", 1, alice);
    await pool.enter("w1", 2, bob);
    fakes[0].exit(1);

    expect(sink.lost).toHaveBeenCalledWith("w1", [1, 2]);
    expect(pool.isLoaded("w1")).toBe(false);
    expect(logged).toHaveBeenCalledWith(
      "[automata] a world worker exited with code 1; 1 world(s) closed",
    );

    expect(await pool.enter("w1", 3, alice)).toBe("ok");
    expect(fakes).toHaveLength(2);
    expect(fakes[1].ops()).toEqual(["load w1", "join w1 #3"]);
  });

  it("answers server.unavailable for a load the exiting worker never finished", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    fakeDefaults = { answerLoads: false };
    const pool = makePool({ size: 1 });

    const entered = pool.enter("w1", 1, alice);
    await settle();
    fakes[0].exit(1);

    expect(await entered).toBe("server.unavailable");
    expect(pool.isLoaded("w1")).toBe(false);
  });
});

describe("lobby writes (#175)", () => {
  function writeHere(): jest.Mock<Promise<void>, []> {
    return jest.fn(() => Promise.resolve());
  }

  it("leaves the write of a world that is not loaded to the main thread", async () => {
    const pool = makePool();
    const here = writeHere();
    await pool.write("w1", { name: "Renamed" }, here);

    expect(here).toHaveBeenCalledTimes(1);
    expect(fakes).toHaveLength(0);
  });

  it("hands the write of a loaded world to its worker", async () => {
    const pool = makePool();
    await pool.enter("w1", 1, alice);
    const here = writeHere();
    await pool.write("w1", { name: "Renamed" }, here);

    expect(here).not.toHaveBeenCalled();
    expect(fakes[0].posted[fakes[0].posted.length - 1]).toEqual({
      op: "update",
      worldId: "w1",
      updateId: 1,
      changes: { name: "Renamed" },
    });
  });

  it("rejects when the worker could not write", async () => {
    const pool = makePool();
    await pool.enter("w1", 1, alice);
    fakes[0].updateOk = false;

    await expect(
      pool.write("w1", { name: "Renamed" }, writeHere()),
    ).rejects.toThrow(/did not write/);
  });

  it("rejects when the worker exits before it answered", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    fakeDefaults = { answerUpdates: false };
    const pool = makePool();
    await pool.enter("w1", 1, alice);
    const written = pool.write("w1", { name: "Renamed" }, writeHere());
    await settle();
    fakes[0].exit(1);

    await expect(written).rejects.toThrow(/did not write/);
  });

  it("waits for a loading world, then hands the write to its worker", async () => {
    fakeDefaults = { answerLoads: false };
    const pool = makePool();
    const entered = pool.enter("w1", 1, alice);
    await settle();
    const here = writeHere();
    const written = pool.write("w1", { name: "Renamed" }, here);
    await settle();
    expect(fakes[0].ops()).toEqual(["load w1"]);

    fakes[0].reply({ op: "loaded", worldId: "w1", outcome: "ok" });
    await Promise.all([entered, written]);
    expect(here).not.toHaveBeenCalled();
    expect(fakes[0].ops()).toContain("update w1");
  });

  it("waits for an unloading world, then writes in the main thread", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    const pool = makePool();
    await pool.enter("w1", 1, alice);
    fakes[0].answerUnloads = false;
    pool.leave("w1", 1);
    jest.advanceTimersByTime(IDLE_MS);

    const here = writeHere();
    const written = pool.write("w1", { name: "Renamed" }, here);
    await settle();
    expect(here).not.toHaveBeenCalled();

    fakes[0].reply({ op: "unloaded", worldId: "w1" });
    await written;
    expect(here).toHaveBeenCalledTimes(1);
    expect(fakes[0].ops()).not.toContain("update w1");
  });

  it("starts no load while the main thread writes the world", async () => {
    const pool = makePool();
    let finish: () => void = () => {};
    const written = pool.write(
      "w1",
      { name: "Renamed" },
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const entered = pool.enter("w1", 1, alice);
    await settle();
    expect(fakes).toHaveLength(0);

    finish();
    await written;
    expect(await entered).toBe("ok");
    expect(fakes[0].ops()).toEqual(["load w1", "join w1 #1"]);
  });

  it("counts the players of a world", async () => {
    const pool = makePool();
    expect(pool.playerCount("w1")).toBe(0);
    await pool.enter("w1", 1, alice);
    await pool.enter("w1", 2, bob);
    pool.leave("w1", 1);

    expect(pool.playerCount("w1")).toBe(1);
  });
});

describe("closing", () => {
  it("unloads every world, terminates the workers and refuses new entries", async () => {
    const pool = makePool({ size: 2 });
    await pool.enter("w1", 1, alice);
    await pool.enter("w2", 2, bob);
    await pool.close();

    expect(fakes[0].ops()).toContain("unload w1");
    expect(fakes[1].ops()).toContain("unload w2");
    expect(fakes.every((fake) => fake.terminated)).toBe(true);
    expect(await pool.enter("w1", 3, alice)).toBe("server.unavailable");
  });
});

describe("with in-process workers", () => {
  let workers: ReturnType<typeof inProcessWorkers> | undefined;

  afterEach(() => {
    workers?.terminateAll();
    workers = undefined;
  });

  it("records lastActiveAt when an idle world unloads (#175)", async () => {
    jest.useFakeTimers({
      doNotFake: ["setImmediate"],
      now: new Date("2026-12-02T10:00:00Z"),
    });
    const store = new MemoryStore();
    await store.insertWorld(worldRecord("w1", "alice"));
    workers = inProcessWorkers(store);
    const pool = makePool({ size: 1, spawn: workers.spawn });

    expect(await pool.enter("w1", 1, alice)).toBe("ok");
    jest.setSystemTime(new Date("2026-12-02T10:05:00Z"));
    pool.leave("w1", 1);
    await settle(); // the worker sees the leave at 10:05

    jest.advanceTimersByTime(IDLE_MS);
    await waitFor(() => !pool.isLoaded("w1"), "the unload");

    expect((await store.getWorld("w1"))?.lastActiveAt).toEqual(
      new Date("2026-12-02T10:05:00Z"),
    );
  });
});

describe("with a worker thread", () => {
  it("routes through a MessagePort, and the worker writes its world (#175)", async () => {
    const store = new MemoryStore();
    const { createdAt } = worldRecord("w1", "alice");
    await store.insertWorld(worldRecord("w1", "alice"));
    const delivered: { sessionIds: readonly number[]; message: Message }[] = [];
    const pool = makePool({
      size: 1,
      idleUnloadMs: 100,
      spawn: threadSpawner({ store }),
    });
    sink.deliver.mockImplementation(
      (_worldId: string, sessionIds: readonly number[], frame: Uint8Array) =>
        delivered.push({ sessionIds, message: decodeMessage(frame) }),
    );

    expect(await pool.enter("w1", 1, alice)).toBe("ok");
    await waitFor(
      () => delivered.some((d) => d.message.type === "Welcome"),
      "Welcome",
    );

    // a step the movement check accepts: 0.4 m along the ground
    const welcome = delivered.find((d) => d.message.type === "Welcome")
      ?.message as Welcome;
    const terrain = createTerrain(welcome.settings, welcome.generatorVersion);
    const x = welcome.x + 102;
    const y = terrain.findGround(x, welcome.y + 8 * 256, welcome.z) ?? 0;
    pool.forward(
      "w1",
      1,
      encodeMessage({
        type: "Move",
        seq: 1,
        correction: 0,
        flags: 0,
        x,
        y,
        z: welcome.z,
        yaw: 0,
      }),
    );
    // a request after it: its answer means the move went through first
    // (PlayerStates no longer list the receiver, Stage 3 Task 2)
    pool.forward(
      "w1",
      1,
      encodeMessage({
        type: "AddMapMarker",
        requestId: 1,
        x,
        z: welcome.z,
        label: "here",
      }),
    );
    await waitFor(
      () =>
        delivered.some(
          (d) => d.message.type === "Result" && d.message.requestId === 1,
        ),
      "the answer after the move",
    );

    // a lobby change goes through the worker, which writes it over its port
    const writeHere = jest.fn(() => Promise.resolve());
    await pool.write("w1", { name: "Renamed" }, writeHere);
    expect(writeHere).not.toHaveBeenCalled();
    expect((await store.getWorld("w1"))?.name).toBe("Renamed");

    pool.leave("w1", 1);
    await waitFor(() => !pool.isLoaded("w1"), "the idle unload");
    const world = await store.getWorld("w1");
    expect(world?.lastActiveAt.getTime()).toBeGreaterThan(createdAt.getTime());
    // and the player's record, for the next visit (#204)
    expect(await store.getPlayer("w1", "alice")).toEqual(
      expect.objectContaining({ x, y, z: welcome.z }),
    );
  }, 15_000);
});
