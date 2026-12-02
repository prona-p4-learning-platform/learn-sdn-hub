import type WebSocket from "ws";
import {
  AUTOMATA_PROTOCOL_VERSION,
  type ControlMessage,
  type EnterWorld,
  type Message,
  ProtocolError,
  type ReasonCode,
  decodeMessage,
  encodeMessage,
  isClientMessage,
  isControlTag,
  isName,
} from "@learn-sdn-hub/automata-core";

import type { PoolSink, WorkerPool } from "./WorkerPool";
import type { Store } from "./store/Store";
import { tokenMatches } from "./token";

// The world server's main thread for game sessions (spec section 8.1).
//
// A session is one connection from the backend proxy (#180). Its first frame
// is the proxy's internal hello, a text frame { token, user: { id, username,
// role } }; it carries the only identity the server trusts. A missing, late,
// malformed or wrongly signed hello closes with 4401, without a Notice,
// since the peer is not authenticated. After it come the browser's frames,
// all binary: Hello first, then lobby requests, answered here, and in-world
// frames, passed undecoded to the world's worker.
//
// One session per user (#181): a newer session replaces the older one,
// which gets Notice{session.replaced} and closes with 4409.

const CLOSE_GOING_AWAY = 1001;
const CLOSE_PROTOCOL_ERROR = 1002;
const CLOSE_INTERNAL_ERROR = 1011;
const CLOSE_UNAUTHORIZED = 4401;
const CLOSE_REPLACED = 4409;

const DEFAULT_HELLO_TIMEOUT_MS = 10_000;
const MAX_USER_FIELD_LENGTH = 256;

export interface HostOptions {
  internalToken: string;
  store: Store;
  pool: WorkerPool;
  helloTimeoutMs?: number;
}

// the identity from the platform JWT, as the proxy sends it (#179)
export interface PlatformUser {
  id: string;
  username: string;
  role: string | null; // "admin" for platform admins
}

interface Session {
  id: number;
  socket: WebSocket;
  user: PlatformUser;
  greeted: boolean; // the browser's Hello arrived
  worldId: string | null;
  requests: Promise<void>; // lobby requests run one after another
  closed: boolean;
}

function isUserField(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_USER_FIELD_LENGTH
  );
}

function bytesOf(data: WebSocket.RawData): Uint8Array {
  if (Array.isArray(data)) return Buffer.concat(data);
  return data instanceof ArrayBuffer ? new Uint8Array(data) : data;
}

export class Host implements PoolSink {
  private readonly internalToken: string;
  private readonly store: Store;
  private readonly pool: WorkerPool;
  private readonly helloTimeoutMs: number;

  private nextSessionId = 1;
  private readonly sessions = new Map<number, Session>();
  private readonly sessionsByUser = new Map<string, Session>();
  private readonly unauthenticated = new Set<WebSocket>();

  constructor(options: HostOptions) {
    this.internalToken = options.internalToken;
    this.store = options.store;
    this.pool = options.pool;
    this.helloTimeoutMs = options.helloTimeoutMs ?? DEFAULT_HELLO_TIMEOUT_MS;
    this.pool.connect(this);
  }

  // a new connection on /internal/session
  accept(socket: WebSocket): void {
    this.unauthenticated.add(socket);
    socket.on("error", (err) =>
      console.warn("[automata] session connection error:", err.message),
    );

    const timer = setTimeout(() => {
      console.warn("[automata] no internal hello in time; closing");
      this.unauthenticated.delete(socket);
      socket.close(CLOSE_UNAUTHORIZED);
    }, this.helloTimeoutMs);

    socket.once("message", (data, isBinary) => {
      clearTimeout(timer);
      this.unauthenticated.delete(socket);
      const user = isBinary ? null : this.readHello(data);
      if (user === null) {
        console.warn("[automata] internal hello refused; closing");
        socket.close(CLOSE_UNAUTHORIZED);
        return;
      }
      this.open(socket, user);
    });
    socket.once("close", () => {
      clearTimeout(timer);
      this.unauthenticated.delete(socket);
    });
  }

  // closes every connection, for shutdown
  closeAll(): void {
    for (const socket of this.unauthenticated) socket.close(CLOSE_GOING_AWAY);
    this.unauthenticated.clear();
    for (const session of [...this.sessions.values()]) {
      this.end(session, CLOSE_GOING_AWAY);
    }
  }

  // --- PoolSink --------------------------------------------------------------

  // frames of a world reach only sessions still in that world, so a frame
  // sent before a session left can never show up in its next world
  deliver(
    worldId: string,
    sessionIds: readonly number[],
    frame: Uint8Array,
  ): void {
    for (const sessionId of sessionIds) {
      const session = this.sessions.get(sessionId);
      if (session?.worldId === worldId) session.socket.send(frame);
    }
  }

  malformed(worldId: string, sessionId: number): void {
    const session = this.sessions.get(sessionId);
    if (session?.worldId === worldId)
      this.refuse(session, "protocol.malformed");
  }

  lost(worldId: string, sessionIds: readonly number[]): void {
    for (const sessionId of sessionIds) {
      const session = this.sessions.get(sessionId);
      if (session?.worldId !== worldId) continue;
      session.worldId = null; // the world is gone; nothing to leave
      this.end(session, CLOSE_INTERNAL_ERROR);
    }
  }

  // --- sessions --------------------------------------------------------------

  private readHello(data: WebSocket.RawData): PlatformUser | null {
    let hello: unknown;
    try {
      hello = JSON.parse(Buffer.from(bytesOf(data)).toString("utf8"));
    } catch {
      return null;
    }
    if (typeof hello !== "object" || hello === null) return null;

    const { token, user } = hello as { token?: unknown; user?: unknown };
    if (typeof token !== "string" || !tokenMatches(token, this.internalToken)) {
      return null;
    }
    if (typeof user !== "object" || user === null) return null;

    const { id, username, role } = user as Partial<Record<string, unknown>>;
    if (!isUserField(id) || !isUserField(username)) return null;
    if (role !== null && !isUserField(role)) return null;
    return { id, username, role };
  }

  private open(socket: WebSocket, user: PlatformUser): void {
    const older = this.sessionsByUser.get(user.id);
    if (older !== undefined) {
      this.refuse(older, "session.replaced", CLOSE_REPLACED);
    }

    const session: Session = {
      id: this.nextSessionId++,
      socket,
      user,
      greeted: false,
      worldId: null,
      requests: Promise.resolve(),
      closed: false,
    };
    this.sessions.set(session.id, session);
    this.sessionsByUser.set(user.id, session);

    socket.on("message", (data, isBinary) =>
      this.receive(session, data, isBinary),
    );
    socket.once("close", () => this.detach(session));
  }

  // takes the session out of its world and the maps, once
  private detach(session: Session): void {
    if (session.closed) return;
    session.closed = true;
    this.sessions.delete(session.id);
    if (this.sessionsByUser.get(session.user.id) === session) {
      this.sessionsByUser.delete(session.user.id);
    }
    if (session.worldId !== null) {
      this.pool.leave(session.worldId, session.id);
      session.worldId = null;
    }
  }

  private end(session: Session, closeCode: number): void {
    this.detach(session);
    session.socket.close(closeCode);
  }

  // a Notice, then the close
  private refuse(
    session: Session,
    code: ReasonCode,
    closeCode = CLOSE_PROTOCOL_ERROR,
  ): void {
    if (session.closed) return;
    this.send(session, { type: "Notice", code });
    this.end(session, closeCode);
  }

  private send(session: Session, message: Message): void {
    if (!session.closed) session.socket.send(encodeMessage(message));
  }

  private result(session: Session, requestId: number, code: ReasonCode): void {
    this.send(session, { type: "Result", requestId, code });
  }

  // --- browser frames --------------------------------------------------------

  private receive(
    session: Session,
    data: WebSocket.RawData,
    isBinary: boolean,
  ): void {
    if (session.closed) return;
    const bytes = bytesOf(data);

    // in-world frames go to the world's worker undecoded; outside a world
    // they are late moves and dropped
    if (
      isBinary &&
      session.greeted &&
      bytes.length > 0 &&
      !isControlTag(bytes[0])
    ) {
      if (session.worldId !== null) {
        this.pool.forward(session.worldId, session.id, bytes);
      }
      return;
    }

    let message: Message;
    try {
      if (!isBinary) throw new ProtocolError("text frame");
      message = decodeMessage(bytes);
      if (!isClientMessage(message)) {
        throw new ProtocolError(`${message.type} comes from the server`);
      }
      if (!session.greeted && message.type !== "Hello") {
        throw new ProtocolError(`${message.type} before Hello`);
      }
      if (session.greeted && message.type === "Hello") {
        throw new ProtocolError("a second Hello");
      }
    } catch (err) {
      if (!(err instanceof ProtocolError)) throw err;
      this.refuse(session, "protocol.malformed");
      return;
    }

    if (message.type === "Hello") {
      if (message.protocolVersion !== AUTOMATA_PROTOCOL_VERSION) {
        this.refuse(session, "protocol.version");
        return;
      }
      session.greeted = true;
      this.send(session, {
        type: "Hello",
        protocolVersion: AUTOMATA_PROTOCOL_VERSION,
      });
      return;
    }

    // once greeted, only control tags get here: every one is a request
    const request = message as ControlMessage;
    session.requests = session.requests.then(() =>
      this.request(session, request).catch((err: unknown) => {
        console.error(
          `[automata] session ${session.id}: ${request.type} failed:`,
          err instanceof Error ? err.message : err,
        );
        if ("requestId" in request) {
          this.result(session, request.requestId, "server.unavailable");
        }
      }),
    );
  }

  // --- lobby -----------------------------------------------------------------

  private async request(
    session: Session,
    message: ControlMessage,
  ): Promise<void> {
    if (session.closed) return;

    switch (message.type) {
      case "EnterWorld":
        await this.enterWorld(session, message);
        return;
      case "LeaveWorld":
        this.leaveWorld(session);
        this.result(session, message.requestId, "ok");
        return;
      default:
        // the other lobby requests come with Stage 1 Task 6 (lobby/Lobby.ts);
        // until then they are refused
        if ("requestId" in message) {
          this.result(session, message.requestId, "permission.denied");
        }
    }
  }

  // Stage 1 Task 6 adds the entry rules: members only, platform admins
  // always, bans, world.full
  private async enterWorld(
    session: Session,
    message: EnterWorld,
  ): Promise<void> {
    const { requestId, worldId } = message;

    const world = await this.store.getWorld(worldId);
    if (world === null) {
      this.result(session, requestId, "world.notFound");
      return;
    }
    // #182: never a username in place of a display name (#108)
    const profile = await this.store.getProfile(session.user.id);
    if (profile === null || !isName(profile.displayName)) {
      this.result(session, requestId, "displayName.required");
      return;
    }
    if (session.closed) return;

    this.leaveWorld(session);
    const outcome = await this.pool.enter(worldId, session.id, {
      userId: session.user.id,
      displayName: profile.displayName,
    });
    if (outcome === "ok") {
      if (session.closed) {
        this.pool.leave(worldId, session.id);
        return;
      }
      session.worldId = worldId;
    }
    this.result(session, requestId, outcome);
  }

  private leaveWorld(session: Session): void {
    if (session.worldId === null) return;
    this.pool.leave(session.worldId, session.id);
    session.worldId = null;
  }
}
