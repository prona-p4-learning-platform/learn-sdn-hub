import WebSocket from "ws";
import type { TokenPayload } from "../authentication/AuthenticationMiddleware";
import type { AuthenticationProvider } from "../authentication/AuthenticationProvider";
import { canOpenGame } from "../game/gameAccess";

// Automata's game session (spec section 6, #162): the browser's WebSocket on
// /ws/game/:assignment is piped to the world server. The backend checks that
// the user may open the game assignment (review A4), sends the world server
// the internal hello with the identity from the verified JWT (never the JWT,
// never browser input) and then forwards frames unchanged both ways. It does
// not import automata-core: the Notice frames it writes itself are pinned by
// a core test (tag 0x02, then UTF-8 JSON { code }).
//
// Wire details (#180): the world server's endpoint is
// AUTOMATA_SERVER_URL + internal/session; the hello is its first frame, a
// text frame. Refusals send a Notice and close with 4403 (access.denied) or
// 1013 (server.unavailable); exceeded limits close both sides with 1009.
// When one side closes, the other closes with the same code if ws can send
// it, otherwise with 1000 (closed without a code) or 1011 (dropped).

// limits (review B8)
const MAX_FRAME_BYTES = 64 * 1024; // automata-core's MAX_FRAME_BYTES
const MAX_PENDING_BYTES = 64 * 1024; // browser frames held until the upstream opens
const MAX_BUFFERED_BYTES = 1024 * 1024; // unsent bytes on either socket

const CLOSE_NORMAL = 1000;
const CLOSE_TOO_BIG = 1009;
const CLOSE_INTERNAL_ERROR = 1011;
const CLOSE_TRY_AGAIN_LATER = 1013;
const CLOSE_ACCESS_DENIED = 4403;

const NOTICE_TAG = 0x02;

type RefusalCode = "access.denied" | "server.unavailable";

interface Frame {
  data: Buffer;
  isBinary: boolean;
}

function toBuffer(data: WebSocket.RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

function noticeFrame(code: RefusalCode): Buffer {
  return Buffer.concat([
    Buffer.from([NOTICE_TAG]),
    Buffer.from(JSON.stringify({ code }), "utf8"),
  ]);
}

// the codes ws may send in a close frame
function isSendableCloseCode(code: number): boolean {
  return (
    (code >= 1000 &&
      code <= 1014 &&
      code !== 1004 &&
      code !== 1005 &&
      code !== 1006) ||
    (code >= 3000 && code <= 4999)
  );
}

// closes `target` the way the other side closed
function closeLike(target: WebSocket, code: number, reason: Buffer): void {
  if (isSendableCloseCode(code)) target.close(code, reason);
  else target.close(code === 1005 ? CLOSE_NORMAL : CLOSE_INTERNAL_ERROR);
}

// AUTOMATA_SERVER_URL may carry a path prefix; ws maps http(s) to ws(s)
function sessionUrl(serverUrl: string): URL {
  const base = serverUrl.endsWith("/") ? serverUrl : `${serverUrl}/`;
  return new URL("internal/session", base);
}

let warnedMissingToken = false;

export default function GameHandler(
  ws: WebSocket,
  user: TokenPayload,
  assignment: string,
  authProviders: AuthenticationProvider[],
): void {
  let upstream: WebSocket | undefined;
  let upstreamOpen = false;
  let closed = false;
  let pending: Frame[] = [];
  let pendingBytes = 0;

  const refuse = (code: RefusalCode, closeCode: number): void => {
    if (closed) return;
    closed = true;
    pending = [];
    ws.send(noticeFrame(code));
    ws.close(closeCode, code);
    upstream?.close(CLOSE_INTERNAL_ERROR);
  };

  const closeBoth = (code: number): void => {
    if (closed) return;
    closed = true;
    pending = [];
    ws.close(code);
    upstream?.close(code);
  };

  const forward = (target: WebSocket, frame: Frame): void => {
    target.send(frame.data, { binary: frame.isBinary });
    if (target.bufferedAmount > MAX_BUFFERED_BYTES) closeBoth(CLOSE_TOO_BIG);
  };

  // listen at once: frames that arrive during the access check are held
  ws.on("message", (data, isBinary) => {
    if (closed) return;

    const frame = { data: toBuffer(data), isBinary };
    if (frame.data.length > MAX_FRAME_BYTES) {
      closeBoth(CLOSE_TOO_BIG);
    } else if (upstream !== undefined && upstreamOpen) {
      forward(upstream, frame);
    } else {
      pendingBytes += frame.data.length;
      if (pendingBytes > MAX_PENDING_BYTES) closeBoth(CLOSE_TOO_BIG);
      else pending.push(frame);
    }
  });

  ws.on("close", (code, reason) => {
    if (closed) return;
    closed = true;
    pending = [];
    if (upstream !== undefined) closeLike(upstream, code, reason);
  });

  ws.on("error", (err) => {
    console.error("[GameHandler] browser connection error:", err.message);
  });

  const connect = (serverUrl: string, internalToken: string): void => {
    // ws refuses a longer frame by its announced length, before buffering it
    const socket = new WebSocket(sessionUrl(serverUrl), {
      maxPayload: MAX_FRAME_BYTES,
    });
    upstream = socket;

    socket.on("open", () => {
      if (closed) return;
      upstreamOpen = true;

      // #179: the platform JWT carries no user id, and the platform keys
      // users by username, so the username is the id
      socket.send(
        JSON.stringify({
          token: internalToken,
          user: {
            id: user.username,
            username: user.username,
            role: user.role ?? null,
          },
        }),
      );

      const held = pending;
      pending = [];
      pendingBytes = 0;
      for (const frame of held) {
        if (closed) break;
        forward(socket, frame);
      }
    });

    socket.on("message", (data, isBinary) => {
      if (closed) return;
      forward(ws, { data: toBuffer(data), isBinary });
    });

    socket.on("close", (code, reason) => {
      if (closed) return;
      if (!upstreamOpen) {
        refuse("server.unavailable", CLOSE_TRY_AGAIN_LATER);
        return;
      }
      closed = true;
      closeLike(ws, code, reason);
    });

    socket.on("error", (err: NodeJS.ErrnoException) => {
      if (closed) return;
      console.error(
        "[GameHandler] world server connection error:",
        err.message,
      );
      if (err.code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH") {
        closeBoth(CLOSE_TOO_BIG);
      }
    });
  };

  const start = async (): Promise<void> => {
    const allowed = await canOpenGame(user.username, assignment, authProviders);
    if (closed) return;
    if (!allowed) {
      refuse("access.denied", CLOSE_ACCESS_DENIED);
      return;
    }

    const serverUrl = process.env.AUTOMATA_SERVER_URL;
    const internalToken = process.env.AUTOMATA_INTERNAL_TOKEN;
    if (!serverUrl || !internalToken) {
      if (serverUrl && !warnedMissingToken) {
        warnedMissingToken = true;
        console.warn(
          "[GameHandler] AUTOMATA_SERVER_URL is set but AUTOMATA_INTERNAL_TOKEN is not; game sessions are refused",
        );
      }
      refuse("server.unavailable", CLOSE_TRY_AGAIN_LATER);
      return;
    }

    try {
      connect(serverUrl, internalToken);
    } catch (err) {
      // an AUTOMATA_SERVER_URL that is not a ws, wss, http or https URL
      console.error(
        "[GameHandler] cannot connect to AUTOMATA_SERVER_URL:",
        err instanceof Error ? err.message : err,
      );
      refuse("server.unavailable", CLOSE_TRY_AGAIN_LATER);
    }
  };

  start().catch((err: unknown) => {
    // the access check failed (e.g. the user database is unreachable)
    console.error(
      "[GameHandler] access check failed:",
      err instanceof Error ? err.message : err,
    );
    refuse("server.unavailable", CLOSE_INTERNAL_ERROR);
  });
}
