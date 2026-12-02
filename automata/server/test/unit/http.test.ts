import http from "node:http";
import type net from "node:net";
import { once } from "node:events";
import WebSocket from "ws";

import { createInternalServer } from "../../src/http";
import { Peer, listen } from "./helpers/sockets";

// spec section 8.5: the internal HTTP API needs the bearer token; the
// session WebSocket (#180) authenticates with its first frame instead

const TOKEN = "test-internal-token";

let server: http.Server;
let port: number;
let sockets: Set<net.Socket>;
let sessions: WebSocket[];
let clients: WebSocket[];

beforeEach(async () => {
  sessions = [];
  clients = [];
  server = createInternalServer({
    internalToken: TOKEN,
    onSession: (socket) => {
      socket.on("error", () => {}); // the Host attaches its own
      sessions.push(socket);
    },
  });
  ({ port, sockets } = await listen(server));
});

afterEach(async () => {
  for (const socket of [...clients, ...sessions]) socket.terminate();
  for (const socket of sockets) socket.destroy();
  await new Promise((resolve) => server.close(resolve));
});

function request(
  path: string,
  options: { method?: string; authorization?: string } = {},
): Promise<{
  status: number;
  body: string;
  headers: http.IncomingHttpHeaders;
}> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: options.method ?? "GET",
        headers:
          options.authorization === undefined
            ? {}
            : { authorization: options.authorization },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (body += chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, body, headers: res.headers }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("GET /internal/health", () => {
  it("answers 200 with the bearer token", async () => {
    const res = await request("/internal/health", {
      authorization: `Bearer ${TOKEN}`,
    });

    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ status: "ok" });
  });

  it.each([
    ["no", undefined],
    ["a wrong", "Bearer wrong-token"],
    ["a non-bearer", `Basic ${TOKEN}`],
    ["an empty bearer", "Bearer "],
  ])("answers 401 to %s Authorization header", async (_case, authorization) => {
    const res = await request("/internal/health", { authorization });

    expect(res.status).toBe(401);
    expect(res.headers["www-authenticate"]).toBe("Bearer");
  });

  it("answers 401 before it says whether a path exists", async () => {
    expect((await request("/internal/nothing")).status).toBe(401);
  });

  it("answers 404 for other paths and 405 for other methods", async () => {
    const authorization = `Bearer ${TOKEN}`;
    expect((await request("/internal/nothing", { authorization })).status).toBe(
      404,
    );
    expect(
      (await request("/internal/health", { authorization, method: "POST" }))
        .status,
    ).toBe(405);
  });
});

describe("WebSocket upgrades", () => {
  function open(path: string): WebSocket {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    socket.on("error", () => {}); // terminate() during the handshake
    clients.push(socket);
    return socket;
  }

  it("hands /internal/session to the session handler (#180)", async () => {
    const socket = open("/internal/session");
    await once(socket, "open");
    expect(sessions).toHaveLength(1);
  });

  it("refuses other paths with 404", async () => {
    const socket = open("/internal/other");
    const [, response] = (await once(socket, "unexpected-response")) as [
      unknown,
      http.IncomingMessage,
    ];
    expect(response.statusCode).toBe(404);
    expect(sessions).toHaveLength(0);
  });

  it("closes a frame above 64 KiB with 1009", async () => {
    const socket = open("/internal/session");
    const peer = new Peer(socket);
    await once(socket, "open");
    socket.send(Buffer.alloc(64 * 1024 + 1));

    expect((await peer.closed).code).toBe(1009);
  });
});
