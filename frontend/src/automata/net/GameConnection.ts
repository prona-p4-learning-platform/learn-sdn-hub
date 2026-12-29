// One WebSocket per game session (#162): the main menu's requests and, after
// entering a world, the world's frames. The browser opens
// /ws/game/:assignment, sends the platform's text handshake "auth <jwt>",
// then speaks core's protocol in binary frames only, starting with Hello
// (spec sections 6 and 7).
//
// - Requests carry a requestId; the answer is the Result (or WorldList) with
//   the same id. Every request resolves, with a client code if the
//   connection fails or the server does not answer in time.
// - In-world frames count only between the Welcome that answers this
//   session's EnterWorld and the next leave; frames of an earlier stay that
//   arrive in between are dropped (2026-12-02 Task 5 entry).
// - A dropped connection is retried with a growing delay. A close the user
//   or the deployment has to resolve is not: session.replaced (#181),
//   access.denied, protocol errors and a refused login.

import {
  AUTOMATA_PROTOCOL_VERSION,
  type ChatMessage,
  type ContainerView,
  type ControlMessage,
  type EntityAdded,
  type EntityRemoved,
  type EntityUpdated,
  type ExploredTiles,
  type GatherProgress,
  type Health,
  type Hello,
  type InventoryView,
  type MapMarkers,
  type Message,
  type Move,
  type Notice,
  type ObjectHarvested,
  type Ping,
  type PlayerJoined,
  type PlayerLeft,
  type PlayerStates,
  type PositionCorrection,
  ProtocolError,
  type ReasonCode,
  type RegionCoords,
  type RegionSnapshot,
  type Result,
  type TeamView,
  U32_MAX,
  type Unlocks,
  type Welcome,
  type WorldList,
  decodeMessage,
  encodeMessage,
  isServerMessage,
} from "@learn-sdn-hub/automata-core";

export const REQUEST_TIMEOUT_MS = 30_000;
export const RETRY_FIRST_MS = 1_000;
export const RETRY_MAX_MS = 30_000;

// the browser's WebSocket close codes the world server and the proxy use
// (#180, 2026-12-02 Task 5 entry)
const CLOSE_NORMAL = 1000;
const CLOSE_PROTOCOL_ERROR = 1002;
const CLOSE_TOO_BIG = 1009;
const CLOSE_TRY_AGAIN_LATER = 1013;
const CLOSE_UNAUTHORIZED = 4401; // the proxy's hello was refused: a deployment fault
const CLOSE_ACCESS_DENIED = 4403;
const CLOSE_REPLACED = 4409;

const SOCKET_OPEN = 1;

// what the client itself can tell, where no server code applies
export type ClientCode =
  | "client.timeout" // no answer within REQUEST_TIMEOUT_MS
  | "client.disconnected" // no connection when the request was made or answered
  | "client.connectionLost" // the connection dropped without a reason
  | "client.authFailed"; // the backend refused the login (expired token)

export type AnswerCode = ReasonCode | ClientCode;

// what the client sends with a requestId: every client control message but
// Hello; request() adds the id
type ClientRequest = Exclude<
  ControlMessage,
  | Hello
  | Notice
  | Result
  | WorldList
  | MapMarkers
  | Unlocks
  | TeamView
  | ChatMessage
>;
type WithoutRequestId<T> = T extends unknown ? Omit<T, "requestId"> : never;
export type RequestMessage = WithoutRequestId<ClientRequest>;

export interface Failed {
  type: "Failed";
  code: AnswerCode;
}

export type Reply = Result | WorldList | Failed;

export type WorldMessage =
  | Welcome
  | PlayerStates
  | PlayerJoined
  | PlayerLeft
  | PositionCorrection
  | MapMarkers
  | ExploredTiles
  | InventoryView
  | RegionSnapshot
  | EntityAdded
  | EntityRemoved
  | EntityUpdated
  | Unlocks
  | GatherProgress
  | ObjectHarvested
  | ContainerView
  | TeamView
  | Health
  | ChatMessage
  | Ping;

export type ConnectionState =
  | { status: "connecting" }
  | { status: "ready" }
  // retryAt: when the next attempt starts (Date.now() time), null if the
  // connection waits for the user
  | { status: "closed"; reason: AnswerCode; retryAt: number | null };

// lobby: the main menu; entering: EnterWorld sent, waiting for Welcome
export type Phase = "lobby" | "entering" | "world";

// the part of the browser's WebSocket this class uses
export interface SocketLike {
  readonly readyState: number;
  binaryType: BinaryType;
  send(data: string | ArrayBufferLike | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
}

export interface GameConnectionOptions {
  url: string;
  token: () => string; // the platform JWT, read at every connect
  createSocket?: (url: string) => SocketLike;
}

// closes that wait for the user instead of retrying
const FINAL_REASONS: ReadonlySet<AnswerCode> = new Set<AnswerCode>([
  "session.replaced",
  "access.denied",
  "protocol.version",
  "protocol.malformed",
  "client.authFailed",
]);

// Notices that come right before the server closes the connection
const CLOSING_NOTICES: ReadonlySet<ReasonCode> = new Set<ReasonCode>([
  "session.replaced",
  "access.denied",
  "protocol.version",
  "protocol.malformed",
  "server.unavailable",
]);

// Notices that put the session back into the main menu (#187)
const REMOVAL_NOTICES: ReadonlySet<ReasonCode> = new Set<ReasonCode>([
  "world.kicked",
  "world.banned",
  "world.deleted",
]);

class Listeners<T> {
  private readonly listeners = new Set<(value: T) => void>();

  add(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(value: T): void {
    for (const listener of [...this.listeners]) listener(value);
  }
}

interface Pending {
  settle(reply: Reply): void;
}

export class GameConnection {
  private readonly url: string;
  private readonly token: () => string;
  private readonly createSocket: (url: string) => SocketLike;

  private socket: SocketLike | null = null;
  private wanted = false; // connect() was called and close() was not
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retryDelay = RETRY_FIRST_MS;

  // the current socket's story, for the reason when it closes
  private greeted = false;
  private notice: ReasonCode | null = null;
  private authFailed = false;

  private stateValue: ConnectionState = { status: "connecting" };
  private phaseValue: Phase = "lobby";
  private worldId: string | null = null; // of the last EnterWorld, until leaving

  private nextRequestId = 1;
  private nextMoveSeq = 1;
  private readonly pending = new Map<number, Pending>();

  private readonly stateListeners = new Listeners<ConnectionState>();
  private readonly phaseListeners = new Listeners<Phase>();
  private readonly noticeListeners = new Listeners<ReasonCode>();
  private readonly worldListeners = new Listeners<WorldMessage>();

  constructor(options: GameConnectionOptions) {
    this.url = options.url;
    this.token = options.token;
    this.createSocket =
      options.createSocket ?? ((url: string) => new WebSocket(url));
  }

  get state(): ConnectionState {
    return this.stateValue;
  }

  get phase(): Phase {
    return this.phaseValue;
  }

  onState(listener: (state: ConnectionState) => void): () => void {
    return this.stateListeners.add(listener);
  }

  onPhase(listener: (phase: Phase) => void): () => void {
    return this.phaseListeners.add(listener);
  }

  // every Notice, also those that end the connection (they show in state)
  onNotice(listener: (code: ReasonCode) => void): () => void {
    return this.noticeListeners.add(listener);
  }

  onWorldMessage(listener: (message: WorldMessage) => void): () => void {
    return this.worldListeners.add(listener);
  }

  connect(): void {
    this.wanted = true;
    if (this.socket !== null) return;
    this.cancelRetry();
    this.open();
  }

  // a new attempt now, also after a close that waits for the user
  retryNow(): void {
    if (this.stateValue.status !== "closed") return;
    this.connect();
  }

  close(): void {
    this.wanted = false;
    this.cancelRetry();
    const socket = this.socket;
    if (socket !== null) {
      socket.close(CLOSE_NORMAL);
      this.closed(socket, CLOSE_NORMAL);
    }
  }

  request(message: RequestMessage): Promise<Reply> {
    if (this.stateValue.status !== "ready") {
      return Promise.resolve({ type: "Failed", code: "client.disconnected" });
    }

    const requestId = this.nextRequestId;
    this.nextRequestId = requestId >= U32_MAX ? 1 : requestId + 1;
    let frame: Uint8Array;
    try {
      frame = encodeMessage({ ...message, requestId });
    } catch (err) {
      // the dialogs check their input; this is the guard's last word
      if (!(err instanceof ProtocolError)) throw err;
      return Promise.resolve({ type: "Failed", code: "protocol.malformed" });
    }

    if (message.type === "EnterWorld") {
      this.worldId = message.worldId;
      this.setPhase("entering");
    } else if (message.type === "LeaveWorld") {
      this.leave();
    }

    return new Promise<Reply>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.get(requestId)?.settle({
          type: "Failed",
          code: "client.timeout",
        });
      }, REQUEST_TIMEOUT_MS);

      this.pending.set(requestId, {
        settle: (reply) => {
          clearTimeout(timer);
          this.pending.delete(requestId);
          if (
            message.type === "EnterWorld" &&
            !(reply.type === "Result" && reply.code === "ok") &&
            this.phaseValue === "entering" &&
            this.worldId === message.worldId
          ) {
            this.leave(); // refused: back to the menu
          }
          resolve(reply);
        },
      });
      this.send(frame);
    });
  }

  // the regions whose entities and players the client wants (Stage 3 Task
  // 2), whenever they change; only inside a world
  sendSubscribe(regions: RegionCoords[]): void {
    if (this.phaseValue !== "world") return;
    try {
      this.send(encodeMessage({ type: "SubscribeRegions", regions }));
    } catch (err) {
      if (!(err instanceof ProtocolError)) throw err; // too many: dropped
    }
  }

  // 20 Hz while moving (Stage 1 Task 7 Step 3), with the last correction
  // seen and the body's flags (spec section 11); only inside a world
  sendMove(move: Omit<Move, "type" | "seq">): void {
    if (this.phaseValue !== "world") return;
    const seq = this.nextMoveSeq;
    this.nextMoveSeq = seq >= U32_MAX ? 1 : seq + 1;
    try {
      this.send(encodeMessage({ type: "Move", seq, ...move }));
    } catch (err) {
      if (!(err instanceof ProtocolError)) throw err; // out of range: dropped
    }
  }

  // --- socket ------------------------------------------------------------------

  private open(): void {
    const socket = this.createSocket(this.url);
    this.socket = socket;
    this.greeted = false;
    this.notice = null;
    this.authFailed = false;
    this.setState({ status: "connecting" });

    // events of a socket this class already gave up are ignored
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      if (this.socket !== socket) return;
      socket.send(`auth ${this.token()}`);
      this.send(
        encodeMessage({
          type: "Hello",
          protocolVersion: AUTOMATA_PROTOCOL_VERSION,
        }),
      );
    };
    socket.onmessage = (event) => {
      if (this.socket === socket) this.receive(event.data);
    };
    socket.onclose = (event) => {
      this.closed(socket, event.code);
    };
    socket.onerror = () => {
      // a close event follows
    };
  }

  private send(frame: Uint8Array): void {
    if (this.socket?.readyState === SOCKET_OPEN) this.socket.send(frame);
  }

  private receive(data: unknown): void {
    // the backend's handshake answers in text only when it refuses
    if (typeof data === "string") {
      if (!this.greeted) this.authFailed = true;
      return;
    }

    let message: Message;
    try {
      message = decodeMessage(new Uint8Array(data as ArrayBuffer));
      if (!isServerMessage(message)) {
        throw new ProtocolError(`${message.type} comes from the client`);
      }
    } catch (err) {
      if (!(err instanceof ProtocolError)) throw err;
      this.fail("protocol.malformed");
      return;
    }

    switch (message.type) {
      case "Hello":
        if (
          this.greeted ||
          message.protocolVersion !== AUTOMATA_PROTOCOL_VERSION
        ) {
          this.fail(this.greeted ? "protocol.malformed" : "protocol.version");
          return;
        }
        this.greeted = true;
        this.retryDelay = RETRY_FIRST_MS;
        this.setState({ status: "ready" });
        return;
      case "Notice":
        this.receiveNotice(message.code);
        return;
      case "Result":
      case "WorldList":
        this.pending.get(message.requestId)?.settle(message);
        return;
      case "Welcome":
        // the answer to this session's EnterWorld; a later Welcome for the
        // same world starts the stay over
        if (this.phaseValue !== "lobby" && message.worldId === this.worldId) {
          this.setPhase("world");
          this.worldListeners.emit(message);
        }
        return;
      case "PlayerStates":
      case "PlayerJoined":
      case "PlayerLeft":
      case "PositionCorrection":
      case "MapMarkers":
      case "ExploredTiles":
      case "InventoryView":
      case "RegionSnapshot":
      case "EntityAdded":
      case "EntityRemoved":
      case "EntityUpdated":
      case "Unlocks":
      case "GatherProgress":
      case "ObjectHarvested":
      case "ContainerView":
      case "TeamView":
      case "Health":
      case "ChatMessage":
      case "Ping":
        if (this.phaseValue === "world") this.worldListeners.emit(message);
        return;
      default:
        // Move is a client message; isServerMessage rejected it above
        return;
    }
  }

  private receiveNotice(code: ReasonCode): void {
    if (CLOSING_NOTICES.has(code)) this.notice = code;
    if (REMOVAL_NOTICES.has(code) && this.phaseValue !== "lobby") this.leave();
    this.noticeListeners.emit(code);
  }

  // the server broke the protocol: close and do not retry
  private fail(code: ReasonCode): void {
    const socket = this.socket;
    if (socket === null) return;
    this.notice = code;
    socket.close(CLOSE_PROTOCOL_ERROR);
    this.closed(socket, CLOSE_PROTOCOL_ERROR);
  }

  private closed(socket: SocketLike, code: number): void {
    if (this.socket !== socket) return;
    this.socket = null;

    for (const entry of [...this.pending.values()]) {
      entry.settle({ type: "Failed", code: "client.disconnected" });
    }
    this.leave();

    if (!this.wanted) {
      this.setState({
        status: "closed",
        reason: "client.disconnected",
        retryAt: null,
      });
      return;
    }

    const reason = this.reasonFor(code);
    if (FINAL_REASONS.has(reason)) {
      this.setState({ status: "closed", reason, retryAt: null });
      return;
    }

    const delay = this.retryDelay;
    this.retryDelay = Math.min(delay * 2, RETRY_MAX_MS);
    this.setState({ status: "closed", reason, retryAt: Date.now() + delay });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (this.wanted && this.socket === null) this.open();
    }, delay);
  }

  private reasonFor(code: number): AnswerCode {
    if (this.authFailed) return "client.authFailed";
    if (this.notice !== null) return this.notice;
    switch (code) {
      case CLOSE_TRY_AGAIN_LATER:
      case CLOSE_UNAUTHORIZED:
        return "server.unavailable";
      case CLOSE_PROTOCOL_ERROR:
      case CLOSE_TOO_BIG:
        return "protocol.malformed";
      case CLOSE_ACCESS_DENIED:
        return "access.denied";
      case CLOSE_REPLACED:
        return "session.replaced";
      default:
        return "client.connectionLost";
    }
  }

  private cancelRetry(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private leave(): void {
    this.worldId = null;
    this.setPhase("lobby");
  }

  private setState(state: ConnectionState): void {
    this.stateValue = state;
    this.stateListeners.emit(state);
  }

  private setPhase(phase: Phase): void {
    if (this.phaseValue === phase) return;
    this.phaseValue = phase;
    this.phaseListeners.emit(phase);
  }
}
