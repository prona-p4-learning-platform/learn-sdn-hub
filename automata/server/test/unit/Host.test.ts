import type http from "node:http";
import type net from "node:net";
import { once } from "node:events";
import WebSocket from "ws";
import {
  AUTOMATA_PROTOCOL_VERSION,
  type ControlMessage,
  type PlayerStates,
  type Welcome,
  encodeMessage,
  createTerrain,
  regionsWithin,
} from "@learn-sdn-hub/automata-core";

import type { LobbyLimits } from "../../src/config";
import { Host } from "../../src/Host";
import { createInternalServer } from "../../src/http";
import { WorkerPool } from "../../src/WorkerPool";
import { MemoryStore } from "../../src/store/MemoryStore";
import {
  type Store,
  type WorldChanges,
  definedChanges,
} from "../../src/store/Store";
import { member, worldRecord } from "../fixtures";
import { inProcessWorkers } from "./helpers/inProcessWorkers";
import { Peer, delay, listen } from "./helpers/sockets";

// The world server's session endpoint as the backend proxy uses it (#180):
// the internal hello, then the browser's frames. Worlds run in in-process
// workers (spec section 8.1).

const TOKEN = "test-internal-token";
const HELLO_TIMEOUT_MS = 200;
const LIMITS: LobbyLimits = {
  maxWorldsPerUser: 3,
  maxWorldRadius: 16_384,
  maxPlayersPerWorld: 64,
  maxBuildingsPerWorld: 20_000,
  deleteGraceDays: 7,
};

let store: MemoryStore;
let workerWrites: string[]; // "w1: name" for each write a worker made
let workers: ReturnType<typeof inProcessWorkers>;
let pool: WorkerPool;
let host: Host;
let server: http.Server;
let port: number;
let sockets: Set<net.Socket>;
let clients: WebSocket[];
let nextRequestId: number;

beforeEach(async () => {
  // refused hellos and crashed workers are logged; expected here
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});

  store = new MemoryStore();
  for (const [worldId, name] of [
    ["w1", "One"],
    ["w2", "Two"],
  ]) {
    await store.insertWorld(
      worldRecord(worldId, "alice", {
        name,
        members: [member("alice", "owner"), member("bob"), member("carol")],
      }),
    );
  }
  for (const [userId, displayName] of [
    ["alice", "Alice"],
    ["bob", "Bob"],
    ["carol", "Carol"],
    ["erin", "Erin"], // no member of any world
  ]) {
    await store.putProfile({ userId, displayName });
  }

  workerWrites = [];
  workers = inProcessWorkers(recording(store, workerWrites));
  pool = new WorkerPool({
    size: 2,
    idleUnloadMs: 60_000,
    maxLoadedWorlds: 50,
    spawn: workers.spawn,
  });
  host = new Host({
    internalToken: TOKEN,
    store,
    pool,
    limits: LIMITS,
    helloTimeoutMs: HELLO_TIMEOUT_MS,
  });
  server = createInternalServer({
    internalToken: TOKEN,
    onSession: (socket) => host.accept(socket),
  });
  ({ port, sockets } = await listen(server));
  clients = [];
  nextRequestId = 1;
});

afterEach(async () => {
  jest.restoreAllMocks();
  for (const client of clients) client.terminate();
  for (const socket of sockets) socket.destroy();
  host.closeAll();
  await pool.close();
  workers.terminateAll();
  await new Promise((resolve) => server.close(resolve));
});

// the store as the workers see it, recording their world writes (#175)
function recording(target: Store, writes: string[]): Store {
  return Object.assign(Object.create(target) as Store, {
    updateWorld: (worldId: string, changes: WorldChanges) => {
      writes.push(`${worldId}: ${Object.keys(definedChanges(changes)).join()}`);
      return target.updateWorld(worldId, changes);
    },
  });
}

function helloFor(id: string, token = TOKEN): string {
  return JSON.stringify({ token, user: { id, username: id, role: null } });
}

// a connection as the proxy opens it; null sends no hello
async function connect(hello: string | Uint8Array | null): Promise<Peer> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/internal/session`);
  clients.push(socket);
  const peer = new Peer(socket);
  await once(socket, "open");
  if (hello !== null) socket.send(hello);
  return peer;
}

function hello(protocolVersion = AUTOMATA_PROTOCOL_VERSION): Uint8Array {
  return encodeMessage({ type: "Hello", protocolVersion });
}

// a session past both hellos, in the lobby
async function lobby(userId: string): Promise<Peer> {
  const peer = await connect(helloFor(userId));
  peer.send(hello());
  expect(await peer.nextMessage()).toEqual({
    type: "Hello",
    protocolVersion: AUTOMATA_PROTOCOL_VERSION,
  });
  return peer;
}

// sends a lobby request; returns its requestId
function request(
  peer: Peer,
  message: Extract<ControlMessage, { requestId: number }>,
): number {
  peer.send(encodeMessage(message));
  return message.requestId;
}

function enterWorld(peer: Peer, worldId: string): number {
  const requestId = nextRequestId++;
  peer.send(encodeMessage({ type: "EnterWorld", requestId, worldId }));
  return requestId;
}

// EnterWorld answered with Result{ok}, then Welcome
async function enter(peer: Peer, worldId: string): Promise<Welcome> {
  const requestId = enterWorld(peer, worldId);
  expect(await peer.nextMessage()).toEqual({
    type: "Result",
    requestId,
    code: "ok",
  });
  const welcome = await peer.nextMessage();
  expect(welcome).toMatchObject({ type: "Welcome", worldId });
  return welcome as Welcome;
}

function move(x: number, z: number, y = 0): Uint8Array {
  return encodeMessage({
    type: "Move",
    seq: 1,
    correction: 0,
    flags: 0,
    x,
    y,
    z,
    yaw: 0,
  });
}

// the terrain of the fixtures' worlds, for moves the movement check accepts
const terrain = createTerrain(
  worldRecord("w1", "alice").settings,
  worldRecord("w1", "alice").generatorVersion,
);

// a step of 0.4 m east of a pose, on the ground: short enough for the
// speed budget right after the Welcome
// subscribes a peer to the regions around where it entered (Stage 3 Task
// 2), so its PlayerStates list the players there
function subscribe(peer: Peer, welcome: Welcome): void {
  peer.send(
    encodeMessage({
      type: "SubscribeRegions",
      regions: regionsWithin(welcome.x / 256, welcome.z / 256, 64).map(
        ([rx, rz]) => ({ rx, rz }),
      ),
    }),
  );
}

function stepFrom(pose: { x: number; y: number; z: number }) {
  const x = pose.x + 102;
  const y = terrain.findGround(x, pose.y + 8 * 256, pose.z);
  if (y === null) throw new Error("no ground");
  return { x, y, z: pose.z };
}

async function statesWhere(
  peer: Peer,
  matches: (states: PlayerStates) => boolean,
): Promise<PlayerStates> {
  for (;;) {
    const states = await peer.nextOf("PlayerStates");
    if (matches(states)) return states;
  }
}

describe("internal hello (#180)", () => {
  it("closes with 4401 for a wrong token", async () => {
    const peer = await connect(helloFor("alice", "wrong-token"));

    expect((await peer.closed).code).toBe(4401);
    expect(peer.frames).toEqual([]);
  });

  it.each<[string, string | Uint8Array]>([
    ["a binary frame", Buffer.from(helloFor("alice"))],
    ["text that is not JSON", "hello"],
    [
      "no token",
      JSON.stringify({ user: { id: "alice", username: "alice", role: null } }),
    ],
    ["no user", JSON.stringify({ token: TOKEN })],
    [
      "an empty user id",
      JSON.stringify({
        token: TOKEN,
        user: { id: "", username: "alice", role: null },
      }),
    ],
    [
      "a role that is not a string",
      JSON.stringify({
        token: TOKEN,
        user: { id: "alice", username: "alice", role: 1 },
      }),
    ],
  ])("closes with 4401 for %s", async (_case, frame) => {
    const peer = await connect(frame);
    expect((await peer.closed).code).toBe(4401);
  });

  it("closes with 4401 when no hello arrives in time", async () => {
    const peer = await connect(null);
    expect((await peer.closed).code).toBe(4401);
  });
});

describe("protocol Hello", () => {
  it("answers with its protocol version", async () => {
    await lobby("alice");
  });

  it("refuses another protocol version with Notice{protocol.version}", async () => {
    const peer = await connect(helloFor("alice"));
    peer.send(hello(AUTOMATA_PROTOCOL_VERSION + 1));

    expect(await peer.nextMessage()).toEqual({
      type: "Notice",
      code: "protocol.version",
    });
    expect((await peer.closed).code).toBe(1002);
  });

  it.each<[string, string | Uint8Array]>([
    ["a text frame", "Hello"],
    ["an empty frame", new Uint8Array(0)],
    ["an unknown tag", new Uint8Array([0x3f])],
    [
      "a request",
      encodeMessage({ type: "EnterWorld", requestId: 1, worldId: "w1" }),
    ],
    ["a move", move(0, 0)],
  ])(
    "closes with Notice{protocol.malformed} for %s before Hello",
    async (_case, frame) => {
      const peer = await connect(helloFor("alice"));
      peer.send(frame);

      expect(await peer.nextMessage()).toEqual({
        type: "Notice",
        code: "protocol.malformed",
      });
      expect((await peer.closed).code).toBe(1002);
    },
  );

  it.each<[string, string | Uint8Array]>([
    ["a text frame", "ListWorlds"],
    ["a second Hello", hello()],
    [
      "a message only the server sends",
      encodeMessage({ type: "Notice", code: "ok" }),
    ],
    ["a control frame that is not JSON", new Uint8Array([0x14, 0x7b])],
  ])(
    "closes with Notice{protocol.malformed} for %s in the lobby",
    async (_case, frame) => {
      const peer = await lobby("alice");
      peer.send(frame);

      expect(await peer.nextMessage()).toEqual({
        type: "Notice",
        code: "protocol.malformed",
      });
      expect((await peer.closed).code).toBe(1002);
    },
  );
});

describe("worlds", () => {
  it("lets two sessions in the same world see each other", async () => {
    const alice = await lobby("alice");
    const bob = await lobby("bob");
    const aliceWelcome = await enter(alice, "w1");
    const bobWelcome = await enter(bob, "w1");
    subscribe(bob, bobWelcome);
    expect(bobWelcome.playerId).not.toBe(aliceWelcome.playerId);

    expect(await bob.nextOf("PlayerJoined")).toEqual({
      type: "PlayerJoined",
      playerId: aliceWelcome.playerId,
      displayName: "Alice",
    });
    expect(await alice.nextOf("PlayerJoined")).toEqual({
      type: "PlayerJoined",
      playerId: bobWelcome.playerId,
      displayName: "Bob",
    });

    const step = stepFrom(aliceWelcome);
    alice.send(move(step.x, step.z, step.y));
    const states = await statesWhere(bob, (s) =>
      s.entries.some(
        (e) => e.playerId === aliceWelcome.playerId && e.x === step.x,
      ),
    );
    expect(states.entries).toContainEqual({
      playerId: aliceWelcome.playerId,
      flags: 0,
      ...step,
      yaw: 0,
      held: null,
    });
  });

  it("keeps worlds apart", async () => {
    const alice = await lobby("alice");
    const bob = await lobby("bob");
    const carol = await lobby("carol");
    const aliceWelcome = await enter(alice, "w1");
    await enter(bob, "w1");
    const carolWelcome = await enter(carol, "w2");
    subscribe(alice, aliceWelcome);
    subscribe(carol, carolWelcome);

    for (let i = 0; i < 3; i++) await carol.nextOf("PlayerStates");
    // bob, from her own world
    await statesWhere(alice, (s) => s.entries.length === 1);

    // after Hello, Result, Welcome, her inventory, health, unlocks, team,
    // map markers and explored tiles
    const [inventory, health, unlocks, team, markers, explored] = carol
      .messages()
      .slice(3, 9);
    expect(inventory.type).toBe("InventoryView");
    expect(health).toMatchObject({ type: "Health", health: 100 });
    expect(unlocks.type).toBe("Unlocks");
    expect(team).toMatchObject({ type: "TeamView", solo: true });
    expect(markers).toEqual({ type: "MapMarkers", markers: [] });
    expect(explored.type).toBe("ExploredTiles");
    // then her regions' snapshots and PlayerStates without anyone else
    const seen = carol
      .messages()
      .slice(9)
      .filter((message) => message.type !== "RegionSnapshot");
    expect(seen.length).toBeGreaterThanOrEqual(3);
    for (const message of seen) {
      expect(message).toEqual({
        type: "PlayerStates",
        tick: expect.any(Number) as number,
        entries: [],
      });
    }
  });

  it("tells the others when a player leaves the world", async () => {
    const alice = await lobby("alice");
    const bob = await lobby("bob");
    await enter(alice, "w1");
    const bobWelcome = await enter(bob, "w1");

    const requestId = nextRequestId++;
    bob.send(encodeMessage({ type: "LeaveWorld", requestId }));

    expect(await bob.nextOf("Result")).toEqual({
      type: "Result",
      requestId,
      code: "ok",
    });
    expect(await alice.nextOf("PlayerLeft")).toEqual({
      type: "PlayerLeft",
      playerId: bobWelcome.playerId,
    });
  });

  it("tells the others when a session closes", async () => {
    const alice = await lobby("alice");
    const bob = await lobby("bob");
    await enter(alice, "w1");
    const bobWelcome = await enter(bob, "w1");
    bob.socket.close();

    expect(await alice.nextOf("PlayerLeft")).toEqual({
      type: "PlayerLeft",
      playerId: bobWelcome.playerId,
    });
  });

  it("answers world.notFound for a world that does not exist", async () => {
    const alice = await lobby("alice");
    const requestId = enterWorld(alice, "w9");

    expect(await alice.nextMessage()).toEqual({
      type: "Result",
      requestId,
      code: "world.notFound",
    });
  });

  it("asks for a display name after Hello, and refuses entering without one (#182)", async () => {
    const dave = await lobby("dave");
    expect(await dave.nextMessage()).toEqual({
      type: "Notice",
      code: "displayName.required",
    });
    const requestId = enterWorld(dave, "w1");

    expect(await dave.nextMessage()).toEqual({
      type: "Result",
      requestId,
      code: "displayName.required",
    });
    expect(pool.isLoaded("w1")).toBe(false);
  });

  it("ignores moves outside a world", async () => {
    const alice = await lobby("alice");
    alice.send(move(256, 256));
    await enter(alice, "w1");
  });

  it("refuses in-world control outside a world", async () => {
    const alice = await lobby("alice");
    const requestId = nextRequestId++;
    alice.send(encodeMessage({ type: "ReturnToSpawn", requestId }));

    expect(await alice.nextOf("Result")).toEqual({
      type: "Result",
      requestId,
      code: "permission.denied",
    });

    const inventoryId = nextRequestId++;
    alice.send(
      encodeMessage({
        type: "Inventory",
        requestId: inventoryId,
        op: "select",
        slot: 1,
      }),
    );
    expect(await alice.nextOf("Result")).toEqual({
      type: "Result",
      requestId: inventoryId,
      code: "permission.denied",
    });

    const gatherId = nextRequestId++;
    alice.send(
      encodeMessage({ type: "Gather", requestId: gatherId, op: "stop" }),
    );
    expect(await alice.nextOf("Result")).toEqual({
      type: "Result",
      requestId: gatherId,
      code: "permission.denied",
    });
    const craftId = nextRequestId++;
    alice.send(
      encodeMessage({
        type: "Craft",
        requestId: craftId,
        recipe: "stoneAxe",
        count: 1,
      }),
    );
    expect(await alice.nextOf("Result")).toEqual({
      type: "Result",
      requestId: craftId,
      code: "permission.denied",
    });
    const useId = nextRequestId++;
    alice.send(
      encodeMessage({ type: "Player", requestId: useId, op: "useItem" }),
    );
    expect(await alice.nextOf("Result")).toEqual({
      type: "Result",
      requestId: useId,
      code: "permission.denied",
    });
    const sayId = nextRequestId++;
    alice.send(
      encodeMessage({
        type: "Chat",
        requestId: sayId,
        op: "say",
        channel: "world",
        text: "Hallo",
      }),
    );
    expect(await alice.nextOf("Result")).toEqual({
      type: "Result",
      requestId: sayId,
      code: "permission.denied",
    });
  });

  it("passes in-world control to the world's worker (#210)", async () => {
    const alice = await lobby("alice");
    const welcome = await enter(alice, "w1");
    const requestId = nextRequestId++;
    alice.send(encodeMessage({ type: "ReturnToSpawn", requestId }));
    await delay(20);
    const step = stepFrom(welcome);
    alice.send(move(step.x, step.z, step.y));

    // answered by the world: the move cancelled the wait
    expect(await alice.nextOf("Result")).toEqual({
      type: "Result",
      requestId,
      code: "move.cancelled",
    });
  });

  it("answers a move the check refuses with a correction (spec section 11)", async () => {
    const alice = await lobby("alice");
    const welcome = await enter(alice, "w1");
    alice.send(move(welcome.x + 40 * 256, welcome.z, welcome.y));

    expect(await alice.nextOf("PositionCorrection")).toEqual({
      type: "PositionCorrection",
      seq: 1,
      correction: 1,
      x: welcome.x,
      y: welcome.y,
      z: welcome.z,
    });
  });

  it.each<[string, Uint8Array]>([
    ["a truncated Move", new Uint8Array([0x41, 1, 2])],
    [
      "a message only the server sends",
      encodeMessage({ type: "PlayerLeft", playerId: 1 }),
    ],
  ])(
    "closes with Notice{protocol.malformed} for %s in a world",
    async (_case, frame) => {
      const alice = await lobby("alice");
      await enter(alice, "w1");
      alice.send(frame);

      expect(await alice.nextOf("Notice")).toEqual({
        type: "Notice",
        code: "protocol.malformed",
      });
      expect((await alice.closed).code).toBe(1002);
    },
  );

  it("passes a world's frames only to sessions still in that world", async () => {
    const alice = await lobby("alice"); // the Host's first session: id 1
    await enter(alice, "w1");
    alice.send(encodeMessage({ type: "LeaveWorld", requestId: 99 }));
    await alice.nextOf("Result");
    await enter(alice, "w2");

    // a frame w1's worker sent before it saw the leave
    host.deliver("w1", [1], encodeMessage({ type: "PlayerLeft", playerId: 7 }));
    host.deliver("w2", [1], encodeMessage({ type: "PlayerLeft", playerId: 8 }));

    expect(await alice.nextOf("PlayerLeft")).toEqual({
      type: "PlayerLeft",
      playerId: 8,
    });
  });

  it("closes with 1011 when the world's worker dies", async () => {
    const alice = await lobby("alice");
    await enter(alice, "w1");
    workers.crash(0);

    expect((await alice.closed).code).toBe(1011);
  });
});

describe("lobby", () => {
  it("answers lobby requests through the Lobby", async () => {
    const erin = await lobby("erin");
    const requestId = enterWorld(erin, "w1"); // private, erin is no member

    expect(await erin.nextMessage()).toEqual({
      type: "Result",
      requestId,
      code: "permission.denied",
    });
    expect(
      request(erin, {
        type: "ListWorlds",
        requestId: 50,
        scope: "public",
      }),
    ).toBe(50);
    expect(await erin.nextMessage()).toEqual({
      type: "WorldList",
      requestId: 50,
      scope: "public",
      worlds: [],
    });
  });

  it("sends nothing after Hello to a user with a display name", async () => {
    const alice = await lobby("alice");
    const requestId = enterWorld(alice, "w1");
    expect(await alice.nextMessage()).toMatchObject({ requestId, code: "ok" });
  });

  it("lets the worker of a loaded world write its changes (#175)", async () => {
    const alice = await lobby("alice");
    await enter(alice, "w1");

    for (const worldId of ["w1", "w2"]) {
      const requestId = request(alice, {
        type: "UpdateWorldSettings",
        requestId: nextRequestId++,
        worldId,
        changes: { maxPlayers: 10 },
      });
      expect(await alice.nextOf("Result")).toEqual({
        type: "Result",
        requestId,
        code: "ok",
      });
    }

    expect(workerWrites).toEqual(["w1: maxPlayers"]); // w2 is not loaded
    expect((await store.getWorld("w1"))?.maxPlayers).toBe(10);
    expect((await store.getWorld("w2"))?.maxPlayers).toBe(10);
  });

  it.each([
    ["Kick", "world.kicked"],
    ["Ban", "world.banned"],
  ] as const)(
    "takes a player hit by %s out of the world, back to the lobby (#187)",
    async (type, notice) => {
      const alice = await lobby("alice");
      const bob = await lobby("bob");
      await enter(alice, "w1");
      const bobWelcome = await enter(bob, "w1");

      const requestId = request(alice, {
        type,
        requestId: nextRequestId++,
        worldId: "w1",
        memberId: "m-bob",
      });
      expect(await alice.nextOf("Result")).toEqual({
        type: "Result",
        requestId,
        code: "ok",
      });
      expect(await bob.nextOf("Notice")).toEqual({
        type: "Notice",
        code: notice,
      });
      expect(await alice.nextOf("PlayerLeft")).toEqual({
        type: "PlayerLeft",
        playerId: bobWelcome.playerId,
      });

      // still connected, in the lobby, and no longer a member
      const listId = request(bob, {
        type: "ListWorlds",
        requestId: nextRequestId++,
        scope: "mine",
      });
      const list = await bob.nextOf("WorldList");
      expect(list.requestId).toBe(listId);
      expect(list.worlds.map((w) => w.worldId)).toEqual(["w2"]);
    },
  );

  it("takes everyone out of a deleted world (#187)", async () => {
    const alice = await lobby("alice");
    const bob = await lobby("bob");
    await enter(alice, "w1");
    await enter(bob, "w1");

    request(alice, {
      type: "DeleteWorld",
      requestId: nextRequestId++,
      worldId: "w1",
      confirmName: "One",
    });
    for (const peer of [alice, bob]) {
      expect(await peer.nextOf("Notice")).toEqual({
        type: "Notice",
        code: "world.deleted",
      });
    }
    expect(await alice.nextOf("Result")).toMatchObject({ code: "ok" });
    expect(pool.playerCount("w1")).toBe(0);
  });
});

describe("queued lobby requests", () => {
  // holds the store's profile reads, so requests queue behind the check for
  // a display name that follows Hello
  function holdProfiles(): () => void {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const read = store.getProfile.bind(store);
    jest.spyOn(store, "getProfile").mockImplementation(async (userId) => {
      await held;
      return read(userId);
    });
    return release;
  }

  function listWorlds(peer: Peer, requestId: number): void {
    request(peer, { type: "ListWorlds", requestId, scope: "public" });
  }

  it("answers rate.limited beyond 32 waiting requests, and runs the others", async () => {
    const release = holdProfiles();
    const erin = await lobby("erin"); // the display name check waits first

    for (let id = 1; id <= 33; id++) listWorlds(erin, id);

    for (const requestId of [32, 33]) {
      expect(await erin.nextMessage()).toEqual({
        type: "Result",
        requestId,
        code: "rate.limited",
      });
    }
    release();
    for (let requestId = 1; requestId <= 31; requestId++) {
      expect(await erin.nextMessage()).toMatchObject({
        type: "WorldList",
        requestId,
      });
    }
  });

  it("takes requests again once the waiting ones are done", async () => {
    const release = holdProfiles();
    const erin = await lobby("erin");
    for (let id = 1; id <= 32; id++) listWorlds(erin, id);
    expect(await erin.nextMessage()).toMatchObject({ code: "rate.limited" });
    release();
    for (let id = 1; id <= 31; id++) await erin.nextMessage();

    listWorlds(erin, 40);

    expect(await erin.nextMessage()).toMatchObject({
      type: "WorldList",
      requestId: 40,
    });
  });
});

describe("one session per user (#181)", () => {
  it("replaces the older session with Notice{session.replaced} and 4409", async () => {
    const first = await lobby("alice");
    const bob = await lobby("bob");
    const firstWelcome = await enter(first, "w1");
    await enter(bob, "w1");

    const second = await lobby("alice");
    expect(await first.nextOf("Notice")).toEqual({
      type: "Notice",
      code: "session.replaced",
    });
    expect((await first.closed).code).toBe(4409);
    expect(await bob.nextOf("PlayerLeft")).toEqual({
      type: "PlayerLeft",
      playerId: firstWelcome.playerId,
    });

    const secondWelcome = await enter(second, "w1");
    expect(await bob.nextOf("PlayerJoined")).toEqual({
      type: "PlayerJoined",
      playerId: secondWelcome.playerId,
      displayName: "Alice",
    });
  });
});

describe("shutdown", () => {
  it("closes every session with 1001", async () => {
    const alice = await lobby("alice");
    await enter(alice, "w1");
    const bob = await connect(null);
    await delay(10);
    host.closeAll();

    expect((await alice.closed).code).toBe(1001);
    expect((await bob.closed).code).toBe(1001);
  });
});
