import {
  AUTOMATA_PROTOCOL_VERSION,
  type Message,
  encodeFrame,
} from "@learn-sdn-hub/automata-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ConnectionState,
  GameConnection,
  REQUEST_TIMEOUT_MS,
  RETRY_MAX_MS,
} from "../GameConnection";
import { FakeSocket } from "./fakeSocket";

const URL = "ws://localhost/ws/game/Automata";

function connection(token = "jwt-token"): GameConnection {
  return new GameConnection({
    url: URL,
    token: () => token,
    createSocket: (url) => new FakeSocket(url),
  });
}

// open the socket and answer the client's Hello
function greet(socket = FakeSocket.latest()): FakeSocket {
  socket.open();
  socket.receive({ type: "Hello", protocolVersion: AUTOMATA_PROTOCOL_VERSION });
  return socket;
}

function welcome(worldId: string, playerId = 7): Message {
  return {
    type: "Welcome",
    protocolVersion: AUTOMATA_PROTOCOL_VERSION,
    worldId,
    playerId,
    tick: 1,
    settings: {
      seed: 1,
      worldSize: 1,
      relief: 1,
      biomeSize: 1,
      deposits: 1,
      surfaceResources: 1,
    },
    generatorVersion: 1,
    dayTimeMs: 0,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    teamId: 1,
    devCommands: false,
  };
}

const states: Message = {
  type: "PlayerStates",
  tick: 2,
  entries: [{ playerId: 3, flags: 0, x: 256, y: 0, z: 0, yaw: 0, held: null }],
};

beforeEach(() => {
  FakeSocket.instances = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GameConnection handshake", () => {
  it("sends the auth text frame, then Hello, and is ready after the server's Hello", () => {
    const game = connection("abc.def");
    const seen: ConnectionState["status"][] = [];
    game.onState((state) => seen.push(state.status));
    game.connect();

    const socket = FakeSocket.latest();
    expect(socket.url).toBe(URL);
    socket.open();
    expect(socket.binaryType).toBe("arraybuffer");
    expect(socket.sent[0]).toBe("auth abc.def");
    expect(socket.messages()).toEqual([
      { type: "Hello", protocolVersion: AUTOMATA_PROTOCOL_VERSION },
    ]);
    expect(game.state.status).toBe("connecting");

    socket.receive({
      type: "Hello",
      protocolVersion: AUTOMATA_PROTOCOL_VERSION,
    });
    expect(game.state.status).toBe("ready");
    expect(seen).toEqual(["connecting", "ready"]);
  });

  it("passes Notices on, e.g. displayName.required right after Hello", () => {
    const game = connection();
    const notices: string[] = [];
    game.onNotice((code) => notices.push(code));
    game.connect();
    greet().receive({ type: "Notice", code: "displayName.required" });
    expect(notices).toEqual(["displayName.required"]);
  });
});

describe("GameConnection requests", () => {
  it("matches answers to requests by requestId, also out of order", async () => {
    const game = connection();
    game.connect();
    const socket = greet();

    const created = game.request({
      type: "CreateWorld",
      name: "Ölmühle",
      visibility: "private",
      settings: {},
    });
    const listed = game.request({ type: "ListWorlds", scope: "public" });
    const [create, list] = socket.messages().slice(1);
    if (create.type !== "CreateWorld" || list.type !== "ListWorlds") {
      throw new Error("unexpected requests");
    }
    expect(list.requestId).not.toBe(create.requestId);

    socket.receive({
      type: "WorldList",
      requestId: list.requestId,
      scope: "public",
      worlds: [],
    });
    socket.receive({
      type: "Result",
      requestId: create.requestId,
      code: "ok",
      data: { worldId: "w1" },
    });

    expect(await listed).toMatchObject({ type: "WorldList", worlds: [] });
    expect(await created).toMatchObject({
      type: "Result",
      code: "ok",
      data: { worldId: "w1" },
    });
  });

  it("answers client.disconnected for open requests when the socket closes", async () => {
    const game = connection();
    game.connect();
    const socket = greet();
    const pending = game.request({ type: "ListWorlds", scope: "mine" });
    socket.serverClose(1006);
    expect(await pending).toEqual({
      type: "Failed",
      code: "client.disconnected",
    });
  });

  it("answers client.timeout when the server never answers", async () => {
    const game = connection();
    game.connect();
    greet();
    const pending = game.request({ type: "ListWorlds", scope: "mine" });
    vi.advanceTimersByTime(REQUEST_TIMEOUT_MS);
    expect(await pending).toEqual({ type: "Failed", code: "client.timeout" });
  });

  it("answers client.disconnected at once while not connected", async () => {
    const game = connection();
    game.connect();
    expect(await game.request({ type: "ListWorlds", scope: "mine" })).toEqual({
      type: "Failed",
      code: "client.disconnected",
    });
  });
});

describe("GameConnection in-world frames", () => {
  it("drops in-world frames in the lobby", () => {
    const game = connection();
    const frames: Message[] = [];
    game.onWorldMessage((message) => frames.push(message));
    game.connect();
    greet().receive(states);
    expect(frames).toEqual([]);
  });

  it("ignores frames of an earlier stay between EnterWorld and the next Welcome", async () => {
    const game = connection();
    const frames: string[] = [];
    game.onWorldMessage((message) => frames.push(message.type));
    game.connect();
    const socket = greet();

    const entered = game.request({ type: "EnterWorld", worldId: "w1" });
    expect(game.phase).toBe("entering");
    const enter = socket.lastMessage();
    if (enter.type !== "EnterWorld") throw new Error("no EnterWorld");

    socket.receive(states); // before the Result
    socket.receive({ type: "Result", requestId: enter.requestId, code: "ok" });
    expect(await entered).toMatchObject({ code: "ok" });
    socket.receive(states); // between Result{ok} and Welcome
    socket.receive({ type: "PlayerLeft", playerId: 3 });
    expect(frames).toEqual([]);

    socket.receive(welcome("w1"));
    expect(game.phase).toBe("world");
    socket.receive(states);
    expect(frames).toEqual(["Welcome", "PlayerStates"]);
  });

  it("ignores a Welcome for another world", () => {
    const game = connection();
    const frames: string[] = [];
    game.onWorldMessage((message) => frames.push(message.type));
    game.connect();
    const socket = greet();
    void game.request({ type: "EnterWorld", worldId: "w1" });
    socket.receive(welcome("w2"));
    expect(game.phase).toBe("entering");
    expect(frames).toEqual([]);
  });

  it("returns to the lobby when EnterWorld is refused", async () => {
    const game = connection();
    game.connect();
    const socket = greet();
    const entered = game.request({ type: "EnterWorld", worldId: "w1" });
    const enter = socket.lastMessage();
    if (enter.type !== "EnterWorld") throw new Error("no EnterWorld");
    socket.receive({
      type: "Result",
      requestId: enter.requestId,
      code: "world.full",
    });
    expect(await entered).toMatchObject({ code: "world.full" });
    expect(game.phase).toBe("lobby");
  });

  it("drops in-world frames again after LeaveWorld", () => {
    const game = connection();
    const frames: string[] = [];
    game.onWorldMessage((message) => frames.push(message.type));
    game.connect();
    const socket = greet();
    void game.request({ type: "EnterWorld", worldId: "w1" });
    socket.receive(welcome("w1"));
    void game.request({ type: "LeaveWorld" });
    expect(game.phase).toBe("lobby");
    socket.receive(states);
    expect(frames).toEqual(["Welcome"]);
  });

  it.each(["world.kicked", "world.banned", "world.deleted"] as const)(
    "goes back to the lobby on an unrequested Notice{%s}",
    (code) => {
      const game = connection();
      const frames: string[] = [];
      const notices: string[] = [];
      game.onWorldMessage((message) => frames.push(message.type));
      game.onNotice((notice) => notices.push(notice));
      game.connect();
      const socket = greet();
      void game.request({ type: "EnterWorld", worldId: "w1" });
      socket.receive(welcome("w1"));

      socket.receive({ type: "Notice", code });
      expect(game.phase).toBe("lobby");
      expect(notices).toEqual([code]);
      socket.receive(states);
      expect(frames).toEqual(["Welcome"]);
      expect(game.state.status).toBe("ready");
    },
  );

  it("sends Move only while in a world, with a growing seq", () => {
    const game = connection();
    game.connect();
    const socket = greet();
    const at = (x: number) => ({
      correction: 0,
      flags: 0,
      x,
      y: 0,
      z: 0,
      yaw: 0,
    });
    game.sendMove(at(1));
    expect(socket.messages()).toHaveLength(1); // Hello only

    void game.request({ type: "EnterWorld", worldId: "w1" });
    socket.receive(welcome("w1"));
    game.sendMove(at(1));
    game.sendMove({ ...at(2), correction: 3, flags: 1 });
    const moves = socket.messages().filter((m) => m.type === "Move");
    expect(moves.map((m) => m.type === "Move" && m.seq)).toEqual([1, 2]);
    expect(moves[1]).toEqual(
      expect.objectContaining({ correction: 3, flags: 1, x: 2 }),
    );
  });

  it("passes PositionCorrection on only inside a world (spec section 11)", () => {
    const game = connection();
    const seen: string[] = [];
    game.onWorldMessage((message) => seen.push(message.type));
    game.connect();
    const socket = greet();
    const correction: Message = {
      type: "PositionCorrection",
      seq: 4,
      correction: 1,
      x: 0,
      y: 0,
      z: 0,
    };
    socket.receive(correction);
    void game.request({ type: "EnterWorld", worldId: "w1" });
    socket.receive(welcome("w1"));
    socket.receive(correction);
    expect(seen).toEqual(["Welcome", "PositionCorrection"]);
  });

  it("passes the map's messages and the inventory on only inside a world (Task 7a, Stage 3)", () => {
    const game = connection();
    const seen: string[] = [];
    game.onWorldMessage((message) => seen.push(message.type));
    game.connect();
    const socket = greet();
    const markers: Message = { type: "MapMarkers", markers: [] };
    const explored: Message = { type: "ExploredTiles", tiles: [] };
    const inventory: Message = {
      type: "InventoryView",
      selected: 0,
      slots: [{ slot: 0, item: "wood", count: 3 }],
    };
    socket.receive(markers);
    socket.receive(explored);
    socket.receive(inventory);
    void game.request({ type: "EnterWorld", worldId: "w1" });
    socket.receive(welcome("w1"));
    socket.receive(inventory);
    socket.receive(markers);
    socket.receive(explored);
    expect(seen).toEqual([
      "Welcome",
      "InventoryView",
      "MapMarkers",
      "ExploredTiles",
    ]);
  });

  it("passes gathering, unlocks, harvested objects, containers, teams and health on only inside a world (Tasks 3 and 6 to 8)", () => {
    const game = connection();
    const seen: string[] = [];
    game.onWorldMessage((message) => seen.push(message.type));
    game.connect();
    const socket = greet();
    const messages: Message[] = [
      { type: "Unlocks", tier: 1, obtained: ["wood"] },
      {
        type: "GatherProgress",
        target: "tree:0:0:0",
        working: true,
        stepMs: 6000,
        elapsedMs: 0,
        remaining: 1,
        code: "ok",
      },
      { type: "ObjectHarvested", objectId: "stone:0:0:1" },
      {
        type: "ContainerView",
        entityId: 4,
        open: true,
        take: true,
        put: false,
        configure: false,
        access: "team",
        owner: null,
        size: 2,
        slots: [{ slot: 1, item: "wood", count: 3 }],
      },
      {
        type: "TeamView",
        teamId: 1,
        name: "Ada",
        solo: true,
        you: 1,
        members: [{ memberId: 1, name: "Ada", role: "owner", playerId: 1 }],
        invited: [],
        invites: [],
        notes: [],
      },
      {
        type: "Health",
        health: 60,
        zone: null,
        suit: "none",
        cause: "fall",
        dead: null,
      },
      {
        type: "ChatMessage",
        channel: "team",
        from: "Ada",
        text: "Hallo",
        agoMs: 0,
      },
      { type: "Ping", playerId: 1, x: 0, y: 0, z: 0 },
    ];
    for (const message of messages) socket.receive(message);
    void game.request({ type: "EnterWorld", worldId: "w1" });
    socket.receive(welcome("w1"));
    for (const message of messages) socket.receive(message);
    expect(seen).toEqual([
      "Welcome",
      "Unlocks",
      "GatherProgress",
      "ObjectHarvested",
      "ContainerView",
      "TeamView",
      "Health",
      "ChatMessage",
      "Ping",
    ]);
  });

  it("sends inventory requests with a requestId (Stage 3 Task 1)", () => {
    const game = connection();
    game.connect();
    const socket = greet();
    void game.request({ type: "Inventory", op: "move", from: 0, to: 12 });
    void game.request({
      type: "Inventory",
      op: "give",
      item: "wood",
      count: 5,
    });
    expect(socket.messages().slice(1)).toEqual([
      { type: "Inventory", requestId: 1, op: "move", from: 0, to: 12 },
      { type: "Inventory", requestId: 2, op: "give", item: "wood", count: 5 },
    ]);
  });

  it("sends marker requests with a requestId", () => {
    const game = connection();
    game.connect();
    const socket = greet();
    void game.request({ type: "AddMapMarker", x: 256, z: -512, label: "A" });
    expect(socket.lastMessage()).toEqual({
      type: "AddMapMarker",
      requestId: expect.any(Number) as number,
      x: 256,
      z: -512,
      label: "A",
    });
  });
});

describe("GameConnection closes and reconnects", () => {
  it("does not reconnect after session.replaced (#181)", () => {
    const game = connection();
    game.connect();
    const socket = greet();
    socket.receive({ type: "Notice", code: "session.replaced" });
    socket.serverClose(4409);

    expect(game.state).toEqual({
      status: "closed",
      reason: "session.replaced",
      retryAt: null,
    });
    vi.advanceTimersByTime(10 * RETRY_MAX_MS);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it.each([
    ["access.denied", 4403],
    ["protocol.version", 1002],
    ["protocol.malformed", 1002],
  ] as const)("does not reconnect after Notice{%s}", (code, closeCode) => {
    const game = connection();
    game.connect();
    const socket = greet();
    socket.receive({ type: "Notice", code });
    socket.serverClose(closeCode);
    expect(game.state).toMatchObject({ reason: code, retryAt: null });
    vi.advanceTimersByTime(10 * RETRY_MAX_MS);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("shows server.unavailable and retries with growing delays", () => {
    const game = connection();
    game.connect();
    let socket = FakeSocket.latest();
    socket.open();
    socket.receive({ type: "Notice", code: "server.unavailable" });
    socket.serverClose(1013);
    expect(game.state).toMatchObject({
      status: "closed",
      reason: "server.unavailable",
    });

    vi.advanceTimersByTime(999);
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(game.state.status).toBe("connecting");

    socket = FakeSocket.latest();
    socket.serverClose(1006); // the second try fails too
    vi.advanceTimersByTime(1999);
    expect(FakeSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(3);
  });

  it("treats a close with 4401 like server.unavailable", () => {
    const game = connection();
    game.connect();
    greet().serverClose(4401);
    expect(game.state).toMatchObject({ reason: "server.unavailable" });
    expect(game.state.status === "closed" && game.state.retryAt).not.toBe(null);
  });

  it("reconnects after a dropped connection and starts over after a good Hello", () => {
    const game = connection();
    game.connect();
    greet().serverClose(1006);
    expect(game.state).toMatchObject({ reason: "client.connectionLost" });

    vi.advanceTimersByTime(1000);
    greet().serverClose(1001); // the world server shut down
    vi.advanceTimersByTime(1000); // back to the first delay after a Hello
    expect(FakeSocket.instances).toHaveLength(3);
    expect(game.phase).toBe("lobby");
  });

  it("does not reconnect when the backend refuses the login", () => {
    const game = connection("expired");
    game.connect();
    const socket = FakeSocket.latest();
    socket.open();
    socket.receiveText("Could not authenticate with given credentials.");
    socket.serverClose(1005);
    expect(game.state).toMatchObject({
      reason: "client.authFailed",
      retryAt: null,
    });
    vi.advanceTimersByTime(10 * RETRY_MAX_MS);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("closes on a malformed frame from the server and does not reconnect", () => {
    const game = connection();
    game.connect();
    const socket = greet();
    socket.receiveBytes(encodeFrame(0x03, new Uint8Array([0x7b]))); // "{"
    expect(socket.closedWith).toBe(1002);
    expect(game.state).toMatchObject({
      reason: "protocol.malformed",
      retryAt: null,
    });
  });

  it("reconnects on request after a final close", () => {
    const game = connection();
    game.connect();
    const socket = greet();
    socket.receive({ type: "Notice", code: "session.replaced" });
    socket.serverClose(4409);
    game.retryNow();
    expect(FakeSocket.instances).toHaveLength(2);
    expect(game.state.status).toBe("connecting");
  });

  it("stays closed after close() without reconnecting", () => {
    const game = connection();
    game.connect();
    const socket = greet();
    game.close();
    expect(socket.closedWith).toBe(1000);
    vi.advanceTimersByTime(10 * RETRY_MAX_MS);
    expect(FakeSocket.instances).toHaveLength(1);
  });
});
