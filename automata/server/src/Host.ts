import type WebSocket from "ws";
import {
  AUTOMATA_PROTOCOL_VERSION,
  type ControlMessage,
  type Message,
  ProtocolError,
  type ReasonCode,
  decodeMessage,
  encodeMessage,
  isClientMessage,
  isControlTag,
  isName,
  isWorldControlTag,
} from "@learn-sdn-hub/automata-core";

import type { LobbyLimits } from "./config";
import {
  type Caller,
  Lobby,
  type LobbyRequest,
  type LobbySessions,
} from "./lobby/Lobby";
import type { KeyedSerial } from "./lobby/serial";
import type { EnterOutcome, PoolSink, WorkerPool } from "./WorkerPool";
import type { Store } from "./store/Store";
import type { PlayerInfo } from "./worker/messages";
import { tokenMatches } from "./token";

// The world server's main thread for game sessions (spec section 8.1).
//
// A session is one connection from the backend proxy (#180). Its first frame
// is the proxy's internal hello, a text frame { token, user: { id, username,
// role } }; it carries the only identity the server trusts. A missing, late,
// malformed or wrongly signed hello closes with 4401, without a Notice,
// since the peer is not authenticated. After it come the browser's frames,
// all binary: Hello first, then lobby requests, answered by the Lobby, and
// in-world frames (binary messages and in-world control, tags 0x30-0x3F),
// passed undecoded to the world's worker.
//
// One session per user (#181): a newer session replaces the older one,
// which gets Notice{session.replaced} and closes with 4409. A session that
// is kicked or banned from its world, or whose world is deleted, gets a
// Notice and is back in the lobby, still connected (#187).

const CLOSE_GOING_AWAY = 1001;
const CLOSE_PROTOCOL_ERROR = 1002;
const CLOSE_INTERNAL_ERROR = 1011;
const CLOSE_UNAUTHORIZED = 4401;
const CLOSE_REPLACED = 4409;

const DEFAULT_HELLO_TIMEOUT_MS = 10_000;
const MAX_USER_FIELD_LENGTH = 256;
// lobby requests of one session waiting or running at once; a client has a
// few open at most (Stage 1 review)
const MAX_QUEUED_REQUESTS = 32;

export interface HostOptions {
  internalToken: string;
  store: Store;
  pool: WorkerPool;
  limits: LobbyLimits;
  serial?: KeyedSerial; // shared with the purge job
  helloTimeoutMs?: number;
  now?: () => Date; // for the lobby's tests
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
  queued: number; // how many of them wait or run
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

export class Host implements PoolSink, LobbySessions {
  private readonly internalToken: string;
  private readonly store: Store;
  private readonly pool: WorkerPool;
  private readonly lobby: Lobby;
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
    this.lobby = new Lobby({
      store: options.store,
      worlds: options.pool,
      sessions: this,
      limits: options.limits,
      serial: options.serial,
      now: options.now,
    });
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

  // --- LobbySessions ----------------------------------------------------------

  playersIn(worldId: string, exceptSessionId: number): number {
    const self = this.sessions.get(exceptSessionId);
    return this.pool.playerCount(worldId) - (self?.worldId === worldId ? 1 : 0);
  }

  async enter(
    sessionId: number,
    worldId: string,
    player: PlayerInfo,
  ): Promise<EnterOutcome> {
    const session = this.sessions.get(sessionId);
    if (session === undefined || session.closed) return "server.unavailable";

    this.leaveWorld(session);
    const outcome = await this.pool.enter(worldId, session.id, player);
    if (outcome === "ok") {
      if (session.closed) this.pool.leave(worldId, session.id);
      else session.worldId = worldId;
    }
    return outcome;
  }

  remove(userId: string, worldId: string, notice: ReasonCode | null): void {
    const session = this.sessionsByUser.get(userId);
    if (session?.worldId !== worldId) return;
    this.leaveWorld(session);
    if (notice !== null) this.send(session, { type: "Notice", code: notice });
  }

  removeAll(worldId: string, notice: ReasonCode): void {
    for (const session of this.sessions.values()) {
      if (session.worldId !== worldId) continue;
      this.leaveWorld(session);
      this.send(session, { type: "Notice", code: notice });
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
      queued: 0,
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
    // binary ones are late moves and dropped, and in-world control is
    // decoded below and refused
    if (isBinary && session.greeted && bytes.length > 0) {
      const tag = bytes[0];
      if (!isControlTag(tag)) {
        if (session.worldId !== null) {
          this.pool.forward(session.worldId, session.id, bytes);
        }
        return;
      }
      if (isWorldControlTag(tag) && session.worldId !== null) {
        this.pool.forward(session.worldId, session.id, bytes);
        return;
      }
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
      this.queue(session, "display name check", () =>
        this.askForDisplayName(session),
      );
      return;
    }

    // once greeted, only control tags get here: every one is a request
    const request = message as ControlMessage;
    if (session.queued >= MAX_QUEUED_REQUESTS) {
      if ("requestId" in request) {
        this.result(session, request.requestId, "rate.limited");
      }
      return;
    }
    this.queue(session, request.type, () => this.request(session, request), {
      onError: () => {
        if ("requestId" in request) {
          this.result(session, request.requestId, "server.unavailable");
        }
      },
    });
  }

  // runs one after another per session; a failure is logged (and answered
  // by onError), never thrown
  private queue(
    session: Session,
    what: string,
    work: () => Promise<void>,
    { onError }: { onError?: () => void } = {},
  ): void {
    session.queued++;
    session.requests = session.requests.then(() =>
      work()
        .catch((err: unknown) => {
          console.error(
            `[automata] session ${session.id}: ${what} failed:`,
            err instanceof Error ? err.message : err,
          );
          onError?.();
        })
        .finally(() => {
          session.queued--;
        }),
    );
  }

  // the first start: the client asks for a display name when told it has
  // none (#108, #182)
  private async askForDisplayName(session: Session): Promise<void> {
    const profile = await this.store.getProfile(session.user.id);
    if (profile === null || !isName(profile.displayName)) {
      this.send(session, { type: "Notice", code: "displayName.required" });
    }
  }

  // --- lobby -----------------------------------------------------------------

  private async request(
    session: Session,
    message: ControlMessage,
  ): Promise<void> {
    if (session.closed) return;

    if (message.type === "LeaveWorld") {
      this.leaveWorld(session);
      this.result(session, message.requestId, "ok");
      return;
    }
    // in-world control outside a world (inside, it went to the worker)
    if (
      message.type === "ReturnToSpawn" ||
      message.type === "AddMapMarker" ||
      message.type === "RemoveMapMarker" ||
      message.type === "Inventory" ||
      message.type === "Build" ||
      message.type === "Container" ||
      message.type === "Gather" ||
      message.type === "Craft" ||
      message.type === "Team" ||
      message.type === "Chat" ||
      message.type === "Player"
    ) {
      this.result(session, message.requestId, "permission.denied");
      return;
    }
    const caller: Caller = {
      sessionId: session.id,
      userId: session.user.id,
      platformAdmin: session.user.role === "admin",
    };
    // the client messages left are the lobby's requests (isClientMessage)
    const answer = await this.lobby.handle(caller, message as LobbyRequest);
    this.send(session, answer);
  }

  private leaveWorld(session: Session): void {
    if (session.worldId === null) return;
    this.pool.leave(session.worldId, session.id);
    session.worldId = null;
  }
}
