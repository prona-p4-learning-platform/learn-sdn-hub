import {
  AUTOMATA_PROTOCOL_VERSION,
  type AddMapMarker,
  ExploredArea,
  HEIGHT,
  type InventoryRequest,
  MAX_HEALTH,
  MAX_MARKERS,
  type MapMarker,
  type Move,
  PhysicsWorld,
  type PlayerState,
  type ReasonCode,
  type RemoveMapMarker,
  type ReturnToSpawn,
  SWIM_LIMIT,
  type Terrain,
  type WorldSettings,
  bodyBlocked,
  createTerrain,
  dayTimeAt,
  decodeExplored,
  encodeExplored,
  encodeMessage,
  heldItems,
  isqrt,
  splitExploredTiles,
} from "@learn-sdn-hub/automata-core";

import type {
  PlayerRecord,
  TeamProgressRecord,
  TeamRecord,
} from "../store/Store";
import type { PlayerInfo } from "../worker/messages";
import { Batch } from "./Batch";
import {
  type HeldInventory,
  applyInventoryRequest,
  inventoryFromRecord,
  inventoryToRecord,
  inventoryView,
} from "./Inventories";
import { MovementCheck, type Pose } from "./MovementCheck";
import { Teams } from "./Teams";

// One loaded world (spec section 8.1): who is in the world, where they
// stand, a 20 Hz tick and PlayerStates at 10 Hz, on the world's terrain,
// generated from its stored settings and generator version (spec section
// 9, B5). Every move is checked against that terrain (spec section 11,
// MovementCheck). Players start where they left (#204), on their first
// visit at the spawn (#203). Later stages add simulation and the area of
// interest. Players are addressed by session; playerIds count up per load
// and are what other players see, with the display name (#108). Each
// player's explored area grows with their accepted moves, and they keep
// up to 100 map markers (Task 7a); both are part of their record, written
// on leave, every 30 s while it changed, and on unload.
// From Stage 3 on, every player is in a team (a solo team from their first
// visit, #29) and holds an inventory (Task 1). Inventory changes, new teams
// and newly obtained items (#74) are written through the world's batch, at
// most 2 s after the change (Batch). Platform admins give themselves items
// only while the server runs with AUTOMATA_DEV_COMMANDS (#227).

export const TICK_MS = 50; // 20 Hz
const TICKS_PER_STATES = 2; // PlayerStates at 10 Hz
const DENSITY_BLOCKS = 512; // cached per world (B7)
const CORRECTION_LOG_MS = 1000; // at most one log line per player and second
const UNIT = 256; // position units per metre
export const SAVE_INTERVAL_MS = 30_000; // a changed player record is written this often

// delivers one frame to several sessions of this world
export type Send = (sessionIds: number[], frame: Uint8Array) => void;

// writes a player's record while they are in the world
export type Save = (record: PlayerRecord) => void;

// what a world brings beyond its metadata: its stored teams and progress,
// where to write them, and the development flag
export interface RuntimeOptions {
  devCommands?: boolean; // AUTOMATA_DEV_COMMANDS (#227)
  teams?: readonly TeamRecord[];
  progress?: readonly TeamProgressRecord[];
  saveTeam?: (team: TeamRecord) => void;
  saveProgress?: (progress: TeamProgressRecord) => void;
}

interface Player {
  sessionId: number;
  playerId: number;
  info: PlayerInfo;
  motion: MovementCheck;
  loggedAt: number; // the last correction logged
  explored: ExploredArea;
  markers: MapMarker[];
  nextMarkerId: number;
  changed: boolean; // since the record was last written
  savedAt: number; // when the record was last written, or the join
  teamId: number;
  held: HeldInventory;
  health: number;
}

// what a runtime needs of the world's stored metadata
export interface RuntimeWorld {
  worldId: string;
  settings: WorldSettings;
  generatorVersion: number;
  createdAt: Date;
}

export class WorldRuntime {
  private readonly players = new Map<number, Player>(); // by session id
  private nextPlayerId = 1;
  private ticks = 0;
  private timer: NodeJS.Timeout | undefined;
  private lastLeftAt: Date | null = null;
  readonly worldId: string;
  readonly terrain: Terrain;
  readonly physics: PhysicsWorld;
  private readonly radius: number; // 1/256 m
  private readonly teams: Teams;
  private readonly batch = new Batch();
  private readonly devCommands: boolean;
  private readonly saveTeam: (team: TeamRecord) => void;
  private readonly saveProgress: (progress: TeamProgressRecord) => void;

  // throws for a generator version this server does not know
  constructor(
    private readonly world: RuntimeWorld,
    private readonly send: Send,
    private readonly now: () => number = Date.now,
    private readonly save: Save = () => {},
    options: RuntimeOptions = {},
  ) {
    this.worldId = world.worldId;
    this.terrain = createTerrain(world.settings, world.generatorVersion);
    this.physics = new PhysicsWorld(this.terrain, DENSITY_BLOCKS);
    this.radius = this.terrain.plan.radius * UNIT;
    this.devCommands = options.devCommands ?? false;
    this.teams = new Teams(
      world.worldId,
      options.teams ?? [],
      options.progress ?? [],
    );
    this.saveTeam = options.saveTeam ?? (() => {});
    this.saveProgress = options.saveProgress ?? (() => {});
  }

  get tick(): number {
    return this.ticks;
  }

  get playerCount(): number {
    return this.players.size;
  }

  // refused moves since the load, for the numbers
  get corrections(): number {
    let sum = 0;
    for (const player of this.players.values()) {
      sum += player.motion.corrections;
    }
    return sum;
  }

  start(): void {
    this.timer ??= setInterval(() => this.step(), TICK_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  // the joiner gets Welcome, their inventory and the players already here;
  // they get the joiner. A stored pose that no longer fits the world falls
  // back to the spawn; a player without a team gets their solo team (#29).
  join(sessionId: number, info: PlayerInfo, stored: PlayerRecord | null): void {
    const others = [...this.players.values()];
    const now = this.now();
    const pose = this.startPose(stored);
    const { team, created } = this.teams.ensureTeam(
      info.userId,
      info.displayName,
      new Date(now),
    );
    if (created) this.markTeam(team.teamId);
    const { dropped, ...held } = inventoryFromRecord(stored);
    const health = stored?.health;
    // an unreadable explored area starts over; markers came through the
    // store as written
    const explored =
      (stored?.explored && decodeExplored(stored.explored)) ??
      new ExploredArea();
    const markers = stored?.markers ?? [];
    const joined: Player = {
      sessionId,
      playerId: this.nextPlayerId++,
      info,
      motion: new MovementCheck(this.physics, this.radius, pose, this.now()),
      loggedAt: -Infinity,
      explored,
      markers,
      nextMarkerId: markers.reduce((max, m) => Math.max(max, m.id), 0) + 1,
      changed: explored.reveal(pose.x, pose.z),
      savedAt: now,
      teamId: team.teamId,
      held,
      health:
        health !== undefined &&
        Number.isInteger(health) &&
        health >= 0 &&
        health <= MAX_HEALTH
          ? health
          : MAX_HEALTH,
    };
    this.players.set(sessionId, joined);
    if (dropped > 0) {
      // without user names (#108)
      console.warn(
        `[automata] world ${this.worldId}: ${dropped} unreadable stack(s) of player ${joined.playerId} dropped`,
      );
    }
    this.recordObtained(joined);

    this.send(
      [sessionId],
      encodeMessage({
        type: "Welcome",
        protocolVersion: AUTOMATA_PROTOCOL_VERSION,
        worldId: this.worldId,
        playerId: joined.playerId,
        tick: this.ticks,
        settings: this.world.settings,
        generatorVersion: this.world.generatorVersion,
        dayTimeMs: dayTimeAt(this.world.createdAt.getTime(), this.now()),
        x: pose.x,
        y: pose.y,
        z: pose.z,
        yaw: pose.yaw,
        teamId: team.teamId,
        devCommands: this.mayUseDevCommands(info),
      }),
    );
    this.send([sessionId], encodeMessage(inventoryView(held)));
    this.sendMarkers(joined);
    for (const message of splitExploredTiles(explored.tiles())) {
      this.send([sessionId], encodeMessage(message));
    }
    for (const other of others) {
      this.send(
        [sessionId],
        encodeMessage({
          type: "PlayerJoined",
          playerId: other.playerId,
          displayName: other.info.displayName,
        }),
      );
    }
    if (others.length > 0) {
      this.send(
        others.map((other) => other.sessionId),
        encodeMessage({
          type: "PlayerJoined",
          playerId: joined.playerId,
          displayName: info.displayName,
        }),
      );
    }
  }

  // what the store keeps of the player who left (#204), or null
  leave(sessionId: number): PlayerRecord | null {
    const player = this.players.get(sessionId);
    if (!player) return null;
    this.players.delete(sessionId);
    this.batch.drop(playerKey(player));

    if (this.players.size === 0) {
      this.lastLeftAt = new Date(this.now());
    } else {
      this.send(
        [...this.players.keys()],
        encodeMessage({ type: "PlayerLeft", playerId: player.playerId }),
      );
    }
    return this.recordOf(player);
  }

  // the records of everyone still here, written on unload (#175)
  playerRecords(): PlayerRecord[] {
    return [...this.players.values()].map((player) => this.recordOf(player));
  }

  move(sessionId: number, move: Move): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    const outcome = player.motion.move(
      move,
      this.now(),
      player.info.platformAdmin,
    );
    if (outcome.kind === "dropped") return;
    // the pose the server now holds: the move, or where it was corrected to
    player.explored.reveal(player.motion.x, player.motion.z);
    player.changed = true;
    if (outcome.cancelled !== null) {
      this.answer(sessionId, outcome.cancelled, "move.cancelled");
    }
    if (outcome.kind === "corrected") {
      this.send([sessionId], encodeMessage(outcome.correction));
      this.logCorrection(player, move, outcome.reason);
    }
  }

  // ReturnToSpawn (#210): answered once the player stood still for 10 s
  returnToSpawn(sessionId: number, request: ReturnToSpawn): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    const earlier = player.motion.requestReturn(request.requestId, this.now());
    if (earlier !== null) this.answer(sessionId, earlier, "move.cancelled");
  }

  // AddMapMarker (Task 7a): Result data { markerId }, or marker.limit
  addMarker(sessionId: number, request: AddMapMarker): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    if (player.markers.length >= MAX_MARKERS) {
      this.answer(sessionId, request.requestId, "marker.limit");
      return;
    }
    const markerId = player.nextMarkerId++;
    player.markers.push({
      id: markerId,
      x: request.x,
      z: request.z,
      label: request.label,
    });
    player.changed = true;
    this.send(
      [sessionId],
      encodeMessage({
        type: "Result",
        requestId: request.requestId,
        code: "ok",
        data: { markerId },
      }),
    );
    this.sendMarkers(player);
  }

  // RemoveMapMarker (Task 7a): ok, or marker.notFound
  removeMarker(sessionId: number, request: RemoveMapMarker): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    const index = player.markers.findIndex((m) => m.id === request.markerId);
    if (index < 0) {
      this.answer(sessionId, request.requestId, "marker.notFound");
      return;
    }
    player.markers.splice(index, 1);
    player.changed = true;
    this.answer(sessionId, request.requestId, "ok");
    this.sendMarkers(player);
  }

  // Inventory (Stage 3 Task 1): answered with ok or a reason code; a change
  // sends the new InventoryView, records newly held items as obtained (#74)
  // and is written with the batch
  inventory(sessionId: number, request: InventoryRequest): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    const outcome = applyInventoryRequest(
      player.held,
      request,
      this.mayUseDevCommands(player.info),
    );
    this.send(
      [sessionId],
      encodeMessage({
        type: "Result",
        requestId: request.requestId,
        code: outcome.code,
        ...(outcome.added !== undefined
          ? { data: { added: outcome.added } }
          : {}),
      }),
    );
    if (outcome.code !== "ok") return;
    if (outcome.changed) {
      this.send([sessionId], encodeMessage(inventoryView(player.held)));
      this.recordObtained(player);
    }
    this.markPlayer(player);
  }

  // writes what the batch still holds (new teams, progress, changed
  // inventories) at once, as on unload
  flush(): void {
    this.batch.flush(this.now(), true);
  }

  // one tick: due returns to the spawn, records changed for 30 s, the
  // batch once due, and PlayerStates every second tick.
  // PlayerStates lists every player, the receiver included, so one encoded
  // frame serves everyone; clients skip their own playerId.
  step(): void {
    this.ticks = (this.ticks + 1) >>> 0; // u32 on the wire
    const now = this.now();
    for (const player of this.players.values()) {
      if (!player.motion.returnPending) continue;
      const due = player.motion.returnIfDue(now, this.terrain.spawn);
      if (due === null) continue;
      this.send([player.sessionId], encodeMessage(due.correction));
      this.answer(player.sessionId, due.requestId, "ok");
    }
    for (const player of this.players.values()) {
      if (!player.changed || now - player.savedAt < SAVE_INTERVAL_MS) continue;
      player.changed = false;
      player.savedAt = now;
      this.save(this.recordOf(player));
    }
    this.batch.flush(now);

    if (this.ticks % TICKS_PER_STATES !== 0 || this.players.size === 0) return;
    const entries: PlayerState[] = [];
    for (const { playerId, motion } of this.players.values()) {
      entries.push({
        playerId,
        flags: motion.flags,
        x: motion.x,
        y: motion.y,
        z: motion.z,
        yaw: motion.yaw,
      });
    }
    this.send(
      [...this.players.keys()],
      encodeMessage({ type: "PlayerStates", tick: this.ticks, entries }),
    );
  }

  // what the world's metadata records on unload: now while players are in
  // it, else when the last one left; null if nobody played since the load
  lastActiveAt(): Date | null {
    return this.players.size > 0 ? new Date(this.now()) : this.lastLeftAt;
  }

  // which rule refused a move, for tuning the tolerances and spotting
  // cheats; rate-limited, without user names (#108)
  private logCorrection(player: Player, move: Move, reason: string): void {
    const now = this.now();
    if (now - player.loggedAt < CORRECTION_LOG_MS) return;
    player.loggedAt = now;
    const at = [move.x, move.y, move.z].map((v) => (v / UNIT).toFixed(2));
    console.warn(
      `[automata] world ${this.worldId}: move ${move.seq} of player ${player.playerId} corrected (${reason}) at ${at.join(", ")}`,
    );
  }

  private answer(
    sessionId: number,
    requestId: number,
    code: Extract<
      ReasonCode,
      "ok" | "move.cancelled" | "marker.limit" | "marker.notFound"
    >,
  ): void {
    this.send([sessionId], encodeMessage({ type: "Result", requestId, code }));
  }

  private mayUseDevCommands(info: PlayerInfo): boolean {
    return this.devCommands && info.platformAdmin;
  }

  // the items the player holds count as obtained by their team (#74)
  private recordObtained(player: Player): void {
    if (
      this.teams.recordObtained(player.teamId, heldItems(player.held.inventory))
    ) {
      this.markProgress(player.teamId);
    }
  }

  private markPlayer(player: Player): void {
    this.batch.mark(
      playerKey(player),
      () => {
        if (this.players.get(player.sessionId) !== player) return;
        player.changed = false;
        player.savedAt = this.now();
        this.save(this.recordOf(player));
      },
      this.now(),
    );
  }

  private markTeam(teamId: number): void {
    this.batch.mark(
      `team\n${teamId}`,
      () => {
        const team = this.teams.get(teamId);
        if (!team) return;
        this.saveTeam({
          ...team,
          members: team.members.map((member) => ({ ...member })),
        });
      },
      this.now(),
    );
  }

  private markProgress(teamId: number): void {
    this.batch.mark(
      `progress\n${teamId}`,
      () => this.saveProgress(this.teams.progressRecord(teamId)),
      this.now(),
    );
  }

  private sendMarkers(player: Player): void {
    this.send(
      [player.sessionId],
      encodeMessage({ type: "MapMarkers", markers: player.markers }),
    );
  }

  private recordOf(player: Player): PlayerRecord {
    const { info, motion, explored, markers } = player;
    return {
      worldId: this.worldId,
      userId: info.userId,
      x: motion.x,
      y: motion.y,
      z: motion.z,
      yaw: motion.yaw,
      explored: encodeExplored(explored),
      markers: markers.map((marker) => ({ ...marker })),
      teamId: player.teamId,
      ...inventoryToRecord(player.held),
      health: player.health,
      updatedAt: new Date(this.now()),
    };
  }

  // the stored pose if it is still inside the world and not in rock
  private startPose(stored: PlayerRecord | null): Pose {
    const { spawn } = this.terrain;
    if (stored === null) return spawn;
    const fx = Math.floor(stored.x / 16);
    const fz = Math.floor(stored.z / 16);
    const inside =
      isqrt(fx * fx + fz * fz) * 16 <= this.radius + SWIM_LIMIT &&
      stored.y >= -160 * UNIT &&
      stored.y <= 192 * UNIT;
    if (
      !inside ||
      bodyBlocked(this.physics, stored.x, stored.y, stored.z, HEIGHT)
    ) {
      return spawn;
    }
    return { x: stored.x, y: stored.y, z: stored.z, yaw: stored.yaw };
  }
}

// the batch's key for a player's record; user ids never contain a line
// break, so it cannot meet a team's key
function playerKey(player: Player): string {
  return `player\n${player.info.userId}`;
}
