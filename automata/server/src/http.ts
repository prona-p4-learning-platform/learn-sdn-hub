import http from "node:http";
import WebSocket from "ws";
import { MAX_FRAME_BYTES } from "@learn-sdn-hub/automata-core";

import { tokenMatches } from "./token";

// The world server's internal HTTP server (spec section 8.5). Every HTTP
// route needs Authorization: Bearer $AUTOMATA_INTERNAL_TOKEN; the session
// WebSocket on /internal/session authenticates with its first frame instead
// (#180). Stage 6 adds the admin routes.

export const SESSION_PATH = "/internal/session";
const HEALTH_PATH = "/internal/health";

export interface InternalServerOptions {
  internalToken: string;
  onSession: (socket: WebSocket) => void;
}

function pathOf(url: string | undefined): string {
  return new URL(url ?? "/", "http://internal").pathname;
}

function json(res: http.ServerResponse, status: number, body: object): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

export function createInternalServer(
  options: InternalServerOptions,
): http.Server {
  // frames above the protocol's limit close with 1009, as at the proxy
  const sessions = new WebSocket.Server({
    noServer: true,
    maxPayload: MAX_FRAME_BYTES,
  });

  const server = http.createServer((req, res) => {
    const auth = req.headers.authorization ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (token === "" || !tokenMatches(token, options.internalToken)) {
      res.writeHead(401, { "www-authenticate": "Bearer" });
      res.end();
      return;
    }

    if (pathOf(req.url) !== HEALTH_PATH) {
      json(res, 404, { error: "not found" });
    } else if (req.method !== "GET") {
      res.setHeader("allow", "GET");
      json(res, 405, { error: "method not allowed" });
    } else {
      json(res, 200, { status: "ok" });
    }
  });

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    if (pathOf(req.url) !== SESSION_PATH) {
      socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      return;
    }
    sessions.handleUpgrade(req, socket, head, (ws) => options.onSession(ws));
  });

  return server;
}
