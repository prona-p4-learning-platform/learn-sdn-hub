import {
  AUTOMATA_PROTOCOL_VERSION,
  type Move,
  type PlayerState,
  encodeMessage,
} from "@learn-sdn-hub/automata-core";

import type { PlayerInfo } from "../worker/messages";

// One loaded world (spec section 8.1). Stage 1 holds presence only: who is
// in the world, where they stand, a 20 Hz tick and PlayerStates at 10 Hz on
// a flat plane. Later stages add simulation, area of interest and
// persistence. Players are addressed by session; playerIds count up per
// load and are what other players see, with the display name (#108).

export const TICK_MS = 50; // 20 Hz
const TICKS_PER_STATES = 2; // PlayerStates at 10 Hz

// delivers one frame to several sessions of this world
export type Send = (sessionIds: number[], frame: Uint8Array) => void;

interface Player extends PlayerState {
  sessionId: number;
  displayName: string;
}

export class WorldRuntime {
  private readonly players = new Map<number, Player>(); // by session id
  private nextPlayerId = 1;
  private ticks = 0;
  private timer: NodeJS.Timeout | undefined;
  private lastLeftAt: Date | null = null;

  constructor(
    readonly worldId: string,
    private readonly send: Send,
  ) {}

  get tick(): number {
    return this.ticks;
  }

  get playerCount(): number {
    return this.players.size;
  }

  start(): void {
    this.timer ??= setInterval(() => this.step(), TICK_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  // the joiner gets Welcome and the players already here; they get the
  // joiner. Everyone starts at the origin of the placeholder plane.
  join(sessionId: number, player: PlayerInfo): void {
    const others = [...this.players.values()];
    const joined: Player = {
      sessionId,
      playerId: this.nextPlayerId++,
      displayName: player.displayName,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
    };
    this.players.set(sessionId, joined);

    this.send(
      [sessionId],
      encodeMessage({
        type: "Welcome",
        protocolVersion: AUTOMATA_PROTOCOL_VERSION,
        worldId: this.worldId,
        playerId: joined.playerId,
        tick: this.ticks,
      }),
    );
    for (const other of others) {
      this.send(
        [sessionId],
        encodeMessage({
          type: "PlayerJoined",
          playerId: other.playerId,
          displayName: other.displayName,
        }),
      );
    }
    if (others.length > 0) {
      this.send(
        others.map((other) => other.sessionId),
        encodeMessage({
          type: "PlayerJoined",
          playerId: joined.playerId,
          displayName: joined.displayName,
        }),
      );
    }
  }

  leave(sessionId: number): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    this.players.delete(sessionId);

    if (this.players.size === 0) {
      this.lastLeftAt = new Date();
    } else {
      this.send(
        [...this.players.keys()],
        encodeMessage({ type: "PlayerLeft", playerId: player.playerId }),
      );
    }
  }

  // Stage 1 accepts every position; the movement check comes with terrain
  // (Stage 2)
  move(sessionId: number, move: Move): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    player.x = move.x;
    player.y = move.y;
    player.z = move.z;
    player.yaw = move.yaw;
  }

  // one tick. PlayerStates lists every player, the receiver included, so
  // one encoded frame serves everyone; clients skip their own playerId.
  step(): void {
    this.ticks = (this.ticks + 1) >>> 0; // u32 on the wire
    if (this.ticks % TICKS_PER_STATES !== 0 || this.players.size === 0) return;

    const entries: PlayerState[] = [];
    for (const { playerId, x, y, z, yaw } of this.players.values()) {
      entries.push({ playerId, x, y, z, yaw });
    }
    this.send(
      [...this.players.keys()],
      encodeMessage({ type: "PlayerStates", tick: this.ticks, entries }),
    );
  }

  // what the world's metadata records on unload: now while players are in
  // it, else when the last one left; null if nobody played since the load
  lastActiveAt(): Date | null {
    return this.players.size > 0 ? new Date() : this.lastLeftAt;
  }
}
