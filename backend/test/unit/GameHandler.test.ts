import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import jwt from "jsonwebtoken";
import WebSocket from "ws";

import type { AuthenticationProvider } from "../../src/authentication/AuthenticationProvider";
import type { EnvironmentDescription } from "../../src/Environment";
import wrapWSWithExpressApp from "../../src/websocket";

// The game session proxy (spec section 6, #162, #179, #180): the browser
// connects to /ws/game/:assignment on the real WebSocket setup, the world
// server is a mocked ws server.

type AssignmentMap = Map<string, EnvironmentDescription>;
type Filter = (
  username: string,
  assignments: AssignmentMap,
) => Promise<AssignmentMap>;

interface Frame {
  data: Buffer;
  isBinary: boolean;
}

interface Closed {
  code: number;
  reason: string;
}

const INTERNAL_TOKEN = "test-internal-token";
const KiB = 1024;
const MiB = 1024 * KiB;

function toBuffer(data: WebSocket.RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

// the Notice frame of automata-core: tag 0x02, then UTF-8 JSON { code }
function notice(code: string): Buffer {
  return Buffer.concat([
    Buffer.from([0x02]),
    Buffer.from(JSON.stringify({ code })),
  ]);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// a promise the test resolves when it wants to; afterEach releases every
// gate, so a failing test leaves nothing held that keeps jest from exiting
let heldGates: (() => void)[] = [];

function gate(): { promise: Promise<void>; release: () => void } {
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  heldGates.push(release);
  return { promise, release };
}

// an HTTP server on a free loopback port whose sockets the test can destroy
async function listen(
  server: http.Server,
): Promise<{ port: number; sockets: Set<net.Socket> }> {
  const sockets = new Set<net.Socket>();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { port: (server.address() as AddressInfo).port, sockets };
}

// one end of a WebSocket as the test sees it: received frames and the close
class Peer {
  readonly frames: Frame[] = [];
  readonly closed: Promise<Closed>;
  private cursor = 0;
  private ended = false;
  private waiters: (() => void)[] = [];

  constructor(readonly socket: WebSocket) {
    socket.on("message", (data, isBinary) => {
      this.frames.push({ data: toBuffer(data), isBinary });
      this.wake();
    });
    socket.on("error", () => {}); // every error ends in "close"
    this.closed = new Promise((resolve) => {
      socket.on("close", (code, reason) => {
        this.ended = true;
        this.wake();
        resolve({ code, reason: reason.toString() });
      });
    });
  }

  async next(): Promise<Frame> {
    while (this.frames.length <= this.cursor) {
      if (this.ended) throw new Error("closed while waiting for a frame");
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    return this.frames[this.cursor++];
  }

  private wake(): void {
    for (const resolve of this.waiters.splice(0)) resolve();
  }
}

interface UpstreamSession {
  path: string;
  peer: Peer;
}

let proxy: http.Server;
let proxyPort: number;
let proxySockets: Set<net.Socket>;
let upstreamHttp: http.Server;
let upstreamSockets: Set<net.Socket>;
let upstream: WebSocket.Server;
let upstreamPort: number;
let upstreamAttempts: number;
let attemptWaiters: (() => void)[];
let upstreamGate: Promise<void>;
let upstreamRefuses: boolean;
let upstreamSessions: UpstreamSession[];
let upstreamWaiters: (() => void)[];
let filter: Filter;
let browsers: WebSocket[];

const savedEnv = {
  url: process.env.AUTOMATA_SERVER_URL,
  token: process.env.AUTOMATA_INTERNAL_TOKEN,
};

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

beforeEach(async () => {
  heldGates = [];
  upstreamAttempts = 0;
  attemptWaiters = [];
  upstreamGate = Promise.resolve();
  upstreamRefuses = false;
  upstreamSessions = [];
  upstreamWaiters = [];
  filter = (_username, assignments) => Promise.resolve(assignments);
  browsers = [];

  upstreamHttp = http.createServer();
  upstream = new WebSocket.Server({
    server: upstreamHttp,
    verifyClient: (_info, done) => {
      upstreamAttempts++;
      for (const resolve of attemptWaiters.splice(0)) resolve();
      if (upstreamRefuses) done(false, 503);
      else void upstreamGate.then(() => done(true));
    },
  });
  upstream.on("connection", (socket, request) => {
    upstreamSessions.push({ path: request.url ?? "", peer: new Peer(socket) });
    for (const resolve of upstreamWaiters.splice(0)) resolve();
  });
  ({ port: upstreamPort, sockets: upstreamSockets } =
    await listen(upstreamHttp));

  const authProviders: AuthenticationProvider[] = [
    {
      authenticateUser: () => Promise.reject(new Error("not used")),
      changePassword: () => Promise.reject(new Error("not used")),
      filterAssignmentList: (username, assignments) =>
        filter(username, assignments),
    },
  ];
  proxy = http.createServer();
  wrapWSWithExpressApp(proxy, authProviders);
  ({ port: proxyPort, sockets: proxySockets } = await listen(proxy));

  process.env.AUTOMATA_SERVER_URL = `http://127.0.0.1:${upstreamPort}`;
  process.env.AUTOMATA_INTERNAL_TOKEN = INTERNAL_TOKEN;
});

afterEach(async () => {
  jest.restoreAllMocks();
  restoreEnv("AUTOMATA_SERVER_URL", savedEnv.url);
  restoreEnv("AUTOMATA_INTERNAL_TOKEN", savedEnv.token);

  for (const release of heldGates) release();
  for (const browser of browsers) browser.terminate();
  for (const socket of [...proxySockets, ...upstreamSockets]) socket.destroy();
  await new Promise((resolve) => upstream.close(resolve));
  await new Promise((resolve) => upstreamHttp.close(resolve));
  await new Promise((resolve) => proxy.close(resolve));
});

function tokenFor(username: string, role?: string): string {
  return jwt.sign(
    { username, groupNumber: 7, sessionId: "session-1", role },
    process.env.JWT_TOKENSECRET ?? "some-secret",
  );
}

// a browser that opens the game and authenticates like the frontend does
async function openGame(
  options: { assignment?: string; token?: string } = {},
): Promise<Peer> {
  const assignment = options.assignment ?? "Automata";
  const socket = new WebSocket(
    `ws://127.0.0.1:${proxyPort}/ws/game/${assignment}`,
  );
  browsers.push(socket);
  const peer = new Peer(socket);
  await once(socket, "open");
  socket.send(`auth ${options.token ?? tokenFor("alice")}`);
  return peer;
}

async function nextUpstream(): Promise<UpstreamSession> {
  while (upstreamSessions.length === 0) {
    await new Promise<void>((resolve) => upstreamWaiters.push(resolve));
  }
  return upstreamSessions[0];
}

// a running session: the upstream has received the hello
async function openSession(): Promise<{
  browser: Peer;
  session: UpstreamSession;
}> {
  const browser = await openGame();
  const session = await nextUpstream();
  await session.peer.next(); // the hello
  return { browser, session };
}

// the upstream holds the WebSocket handshake until the test releases it
function holdUpstream(): () => void {
  const held = gate();
  upstreamGate = held.promise;
  return held.release;
}

async function upstreamAttempted(): Promise<void> {
  while (upstreamAttempts === 0) {
    await new Promise<void>((resolve) => attemptWaiters.push(resolve));
  }
}

describe("access (review A4)", () => {
  it.each<[string, string, Filter]>([
    [
      "a game assignment filtered out of the user's list",
      "Automata",
      (_username, assignments) =>
        Promise.resolve(
          new Map([...assignments].filter(([name]) => name !== "Automata")),
        ),
    ],
    [
      "a lab assignment",
      "Network-Basics",
      (_username, assignments) => Promise.resolve(assignments),
    ],
    [
      "an unknown assignment",
      "No-Such-Game",
      (_username, assignments) => Promise.resolve(assignments),
    ],
  ])(
    "refuses %s with access.denied and opens no upstream",
    async (_name, assignment, refusing) => {
      filter = refusing;

      const browser = await openGame({ assignment });

      expect(await browser.next()).toEqual({
        data: notice("access.denied"),
        isBinary: true,
      });
      expect(await browser.closed).toEqual({
        code: 4403,
        reason: "access.denied",
      });
      expect(upstreamAttempts).toBe(0);
    },
  );

  it("filters the list for the user of the verified JWT", async () => {
    const seen: string[] = [];
    filter = (username, assignments) => {
      seen.push(username);
      return Promise.resolve(assignments);
    };

    await openGame({ token: tokenFor("carol") });
    await nextUpstream();

    expect(seen).toEqual(["carol"]);
  });

  it("refuses a token that does not verify, before any check", async () => {
    const forged = jwt.sign(
      { username: "alice", groupNumber: 1, sessionId: "s" },
      "wrong-secret",
    );

    const browser = await openGame({ token: forged });

    expect((await browser.next()).data.toString()).toMatch(/authenticate/);
    await browser.closed;
    expect(upstreamAttempts).toBe(0);
  });
});

describe("internal hello (#179, #180)", () => {
  it.each<[string | undefined, string | null]>([
    [undefined, null],
    ["admin", "admin"],
  ])(
    "connects to /internal/session and sends the JWT identity only (role %s)",
    async (role, expectedRole) => {
      const token = tokenFor("alice", role);

      await openGame({ token });
      const session = await nextUpstream();
      const hello = await session.peer.next();

      expect(session.path).toBe("/internal/session");
      expect(hello.isBinary).toBe(false);
      expect(JSON.parse(hello.data.toString("utf8"))).toEqual({
        token: INTERNAL_TOKEN,
        user: { id: "alice", username: "alice", role: expectedRole },
      });
      expect(hello.data.toString("utf8")).not.toContain(token);
    },
  );

  it("keeps a path prefix of AUTOMATA_SERVER_URL", async () => {
    process.env.AUTOMATA_SERVER_URL = `http://127.0.0.1:${upstreamPort}/automata/`;

    await openGame();
    const session = await nextUpstream();

    expect(session.path).toBe("/automata/internal/session");
  });
});

describe("forwarding", () => {
  it("forwards frames byte-identically in both directions", async () => {
    const { browser, session } = await openSession();
    const up = Buffer.from([0x41, 0x00, 0xff, 0x80, 0x7f, 0x02]);
    const down = Buffer.from([0x42, 0x01, 0xfe, 0x00, 0xc3]);

    browser.socket.send(up);
    expect(await session.peer.next()).toEqual({ data: up, isBinary: true });

    session.peer.socket.send(down);
    expect(await browser.next()).toEqual({ data: down, isBinary: true });

    browser.socket.send("text stays text");
    expect(await session.peer.next()).toEqual({
      data: Buffer.from("text stays text"),
      isBinary: false,
    });
  });

  it("passes frames of exactly 64 KiB", async () => {
    const { browser, session } = await openSession();
    const up = Buffer.alloc(64 * KiB, 0x41);
    const down = Buffer.alloc(64 * KiB, 0x42);

    browser.socket.send(up);
    expect(await session.peer.next()).toEqual({ data: up, isBinary: true });

    session.peer.socket.send(down);
    expect(await browser.next()).toEqual({ data: down, isBinary: true });
  });

  it("delivers frames sent before the upstream opened, in order, after the hello", async () => {
    const release = holdUpstream();
    const browser = await openGame();
    const frames = [1, 2, 3, 4, 5].map((i) => Buffer.from([0x41, i]));

    for (const frame of frames) browser.socket.send(frame);
    await upstreamAttempted();
    await delay(20);
    release();

    const session = await nextUpstream();
    expect((await session.peer.next()).isBinary).toBe(false); // the hello
    for (const frame of frames) {
      expect(await session.peer.next()).toEqual({
        data: frame,
        isBinary: true,
      });
    }
  });
});

describe("limits (review B8)", () => {
  it("closes when more than 64 KiB wait for the access check", async () => {
    const check = gate();
    filter = async (_username, assignments) => {
      await check.promise;
      return assignments;
    };
    const browser = await openGame();

    browser.socket.send(Buffer.alloc(40 * KiB));
    browser.socket.send(Buffer.alloc(40 * KiB));

    expect(await browser.closed).toEqual({ code: 1009, reason: "" });
    check.release();
    await delay(50);
    expect(upstreamAttempts).toBe(0);
  });

  it("closes both sides when more than 64 KiB wait for the upstream to open", async () => {
    const release = holdUpstream();
    const browser = await openGame();
    await upstreamAttempted();

    browser.socket.send(Buffer.alloc(40 * KiB));
    browser.socket.send(Buffer.alloc(40 * KiB));

    expect(await browser.closed).toEqual({ code: 1009, reason: "" });
    await delay(50);
    release();
    await delay(50);
    // the proxy dropped the handshake: either no session came up, or it is closed
    for (const session of upstreamSessions) await session.peer.closed;
  });

  it("closes both sides on a browser frame over 64 KiB, without forwarding it", async () => {
    const { browser, session } = await openSession();

    browser.socket.send(Buffer.alloc(64 * KiB + 1));

    expect((await browser.closed).code).toBe(1009);
    expect((await session.peer.closed).code).toBe(1009);
    expect(session.peer.frames).toHaveLength(1); // the hello only
  });

  it("closes both sides on an upstream frame over 64 KiB, without forwarding it", async () => {
    const { browser, session } = await openSession();

    session.peer.socket.send(Buffer.alloc(64 * KiB + 1));

    expect((await browser.closed).code).toBe(1009);
    expect((await session.peer.closed).code).toBe(1009);
    expect(browser.frames).toHaveLength(0);
  });

  it("closes on the announced length of an upstream frame over 64 KiB, before it arrives", async () => {
    const { browser, session } = await openSession();
    // the header of a binary frame of 16 MiB, without its payload
    const header = Buffer.alloc(10);
    header[0] = 0x82;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(16 * MiB), 2);
    const { _socket: tcp } = session.peer.socket as unknown as {
      _socket: net.Socket;
    };

    tcp.write(header);

    expect((await browser.closed).code).toBe(1009);
    expect((await session.peer.closed).code).toBe(1009);
    expect(browser.frames).toHaveLength(0);
  });

  // bufferedAmount is simulated: loopback sockets drain too fast to fill
  // 1 MiB reliably. Only the proxy reads it.
  function simulateBacklog(isSlow: (socket: WebSocket) => boolean): void {
    jest
      .spyOn(WebSocket.prototype, "bufferedAmount", "get")
      .mockImplementation(function (this: WebSocket) {
        return isSlow(this) ? MiB + 1 : 0;
      });
  }

  it("closes both sides when the world server falls more than 1 MiB behind", async () => {
    const { browser, session } = await openSession();
    // the proxy's client socket to the world server
    simulateBacklog(
      (socket) =>
        typeof socket.url === "string" &&
        socket.url.endsWith("/internal/session"),
    );

    browser.socket.send(Buffer.from([0x41]));

    expect((await browser.closed).code).toBe(1009);
    expect((await session.peer.closed).code).toBe(1009);
  });

  it("closes both sides when the browser falls more than 1 MiB behind", async () => {
    const { browser, session } = await openSession();
    const worldServerSide = new Set<WebSocket>(upstream.clients);
    // the proxy's server-side socket to the browser: no URL, not the mock's
    simulateBacklog(
      (socket) => socket.url === undefined && !worldServerSide.has(socket),
    );

    session.peer.socket.send(Buffer.from([0x42]));

    expect((await browser.closed).code).toBe(1009);
    expect((await session.peer.closed).code).toBe(1009);
  });
});

describe("closing (#180)", () => {
  it("closes the upstream with the browser's code and reason", async () => {
    const { browser, session } = await openSession();

    browser.socket.close(4000, "left the game");

    expect(await session.peer.closed).toEqual({
      code: 4000,
      reason: "left the game",
    });
  });

  it("closes the upstream with 1000 when the browser closes without a code", async () => {
    const { browser, session } = await openSession();

    browser.socket.close();

    expect(await session.peer.closed).toEqual({ code: 1000, reason: "" });
  });

  it("closes the browser with the upstream's code and reason", async () => {
    const { browser, session } = await openSession();

    session.peer.socket.close(4401, "hello refused");

    expect(await browser.closed).toEqual({
      code: 4401,
      reason: "hello refused",
    });
  });

  it("closes the browser with 1011 when the upstream connection drops", async () => {
    const { browser, session } = await openSession();

    session.peer.socket.terminate();

    expect((await browser.closed).code).toBe(1011);
  });

  it("drops the upstream handshake when the browser leaves during it", async () => {
    const release = holdUpstream();
    const browser = await openGame();
    await upstreamAttempted();

    browser.socket.close();
    await browser.closed;
    await delay(50);
    release();
    await delay(50);

    for (const session of upstreamSessions) await session.peer.closed;
  });
});

describe("world server unavailable", () => {
  async function closedPort(): Promise<number> {
    const server = net.createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    await new Promise((resolve) => server.close(resolve));
    return port;
  }

  it.each<[string, () => Promise<void> | void]>([
    [
      "AUTOMATA_SERVER_URL is unset",
      () => {
        delete process.env.AUTOMATA_SERVER_URL;
      },
    ],
    [
      "AUTOMATA_INTERNAL_TOKEN is unset",
      () => {
        delete process.env.AUTOMATA_INTERNAL_TOKEN;
      },
    ],
    [
      "AUTOMATA_SERVER_URL is not a URL",
      () => {
        process.env.AUTOMATA_SERVER_URL = "not a url";
      },
    ],
    [
      "the world server is unreachable",
      async () => {
        process.env.AUTOMATA_SERVER_URL = `http://127.0.0.1:${await closedPort()}`;
      },
    ],
    [
      "the world server refuses the WebSocket handshake",
      () => {
        upstreamRefuses = true;
      },
    ],
  ])(
    "sends Notice{server.unavailable} and closes when %s",
    async (_name, setUp) => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      jest.spyOn(console, "warn").mockImplementation(() => {});
      await setUp();

      const browser = await openGame();

      expect(await browser.next()).toEqual({
        data: notice("server.unavailable"),
        isBinary: true,
      });
      expect(await browser.closed).toEqual({
        code: 1013,
        reason: "server.unavailable",
      });
    },
  );

  it("never logs the internal token", async () => {
    const lines: unknown[][] = [];
    for (const method of ["log", "info", "warn", "error"] as const) {
      jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args);
      });
    }

    // a normal session, then an unreachable world server
    const { browser } = await openSession();
    browser.socket.close();
    await browser.closed;
    process.env.AUTOMATA_SERVER_URL = `http://127.0.0.1:${await closedPort()}`;
    await (
      await openGame()
    ).closed;

    expect(lines.length).toBeGreaterThan(0); // the unreachable server is logged
    for (const args of lines) {
      expect(args.map((arg) => String(arg)).join(" ")).not.toContain(
        INTERNAL_TOKEN,
      );
    }
  });
});
