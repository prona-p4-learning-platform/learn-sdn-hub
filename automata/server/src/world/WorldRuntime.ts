import {
  AUTOMATA_PROTOCOL_VERSION,
  type AddMapMarker,
  type BuildRequest,
  type BuildingLimits,
  CRATE_KIND,
  type ChatRequest,
  type ContainerActor,
  type ContainerRequest,
  DEATH_CRATE_KIND,
  DEFAULT_BUILDING_LIMITS,
  DEFAULT_ITEMS_ON_DEATH,
  type CraftRequest,
  type Entity,
  ExploredArea,
  type GatherRequest,
  type GridCell,
  HEIGHT,
  type HazardZone,
  type HealthCause,
  INVITE_MS,
  type InventoryRequest,
  type ItemAmount,
  type ItemId,
  type ItemsOnDeath,
  type JsonValue,
  MOVE_FLAGS,
  MAX_HEALTH,
  MAX_MARKERS,
  MAX_SHOWN_CRATES,
  MAX_SHOWN_INVITED,
  MAX_SHOWN_INVITES,
  MAX_TEAM_MEMBERS,
  type MapCrate,
  type MapMarker,
  type Message,
  type Move,
  PILE_KIND,
  PLANT_KIND,
  PhysicsWorld,
  type PlacementBody,
  type PlayerRequest,
  type PlayerState,
  type Point,
  RESPAWN_MS,
  type ReasonCode,
  type RemoveMapMarker,
  type ReturnToSpawn,
  SUIT_SLOT,
  SWIM_LIMIT,
  type SubscribeRegions,
  type SuitState,
  USE_MS,
  type TeamNote,
  type TeamPreview,
  type TeamRequest,
  type TeamRole,
  type Vitals,
  accessConfig,
  accessRefusal,
  addAll,
  addItems,
  bodyInBox,
  cloneInventory,
  containerAccess,
  containerRights,
  containerType,
  cutRun,
  disbandBuildings,
  entityBox,
  entityCells,
  fallDamage,
  healed,
  hurt,
  isBound,
  isDeathCrate,
  isEmptySlots,
  isRunKind,
  isValidTeamName,
  joinPreview,
  leavePreview,
  limitRefusal,
  mayInvite,
  mayManageTeam,
  mayRemoveMember,
  openRefusal,
  passTime,
  pay,
  pileConfig,
  planDeathCrate,
  planDrop,
  refundOf,
  removesPrivate,
  riseOf,
  runConfig,
  runCost,
  runMetreCells,
  shownHealth,
  slotItems,
  stackAt,
  stacksOf,
  standingSpot,
  suitAgainst,
  takeAllStacks,
  takeCarried,
  takeRefusal,
  useRefusal,
  vitalsOf,
  type Terrain,
  type WorldObject,
  type WorldSettings,
  bodyBlocked,
  createTerrain,
  dayTimeAt,
  decodeExplored,
  encodeExplored,
  encodeMessage,
  entityRegion,
  eyeOf,
  gatherPlan,
  heldItems,
  isqrt,
  parseObjectId,
  pickUpYield,
  regionKey,
  regionOfCell,
  splitExploredTiles,
  spotBeside,
} from "@learn-sdn-hub/automata-core";

import type {
  BanRecord,
  ClearedRecord,
  EntityRecord,
  MuteRecord,
  PlayerRecord,
  TeamProgressRecord,
  TeamRecord,
  WorldChanges,
  WorldObjectRecord,
} from "../store/Store";
import { RateLimiter } from "../lobby/rateLimit";
import type { PlayerInfo } from "../worker/messages";
import { Batch } from "./Batch";
import {
  type BuildContext,
  type Builder,
  configureRefusal,
  countsFor,
  cutRefusal,
  planPlace,
  planPlant,
  planRun,
  removeRefusal,
} from "./Building";
import {
  type Contents,
  Viewers,
  closedView,
  containerInReach,
  containerView,
  moveStack,
} from "./Containers";
import { Chat } from "./Chat";
import { applyCraft } from "./Crafting";
import { Entities, type PlaceInput } from "./Entities";
import { type Gathering, findTarget, fits, remainingSteps } from "./Gathering";
import {
  type HeldInventory,
  applyInventoryRequest,
  inventoryFromRecord,
  inventoryToRecord,
  inventoryView,
} from "./Inventories";
import { MovementCheck, type Pose } from "./MovementCheck";
import { Regions } from "./Regions";
import { type TeamInvite, TeamInvites } from "./TeamInvites";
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
// Task 2 brings the world's entities and harvested objects (Entities),
// loaded with the world and written through the batch, and region
// subscriptions (Regions): a client gets a snapshot of each region it
// subscribes to, then the region's changes, and PlayerStates only of the
// players in its regions, so name labels no longer show from far away.
// Task 4 brings building (Build place, remove, configure; Building.ts):
// placement rules, costs and refunds with dismantle crates, protection of
// a team's buildings, the world owner's rights and the building limits,
// which the lobby may change while the world runs (updateWorld). Task 5
// adds belts: dragged with their supports in one step, and cut metre by
// metre. Platform
// admins still place and remove directly with the development flag
// (devPlace, devRemove).
// Task 6 brings containers (Containers.ts): chests, ground piles and
// crates hold items; players with one open get a ContainerView after every
// change. Dropped items and what a gathering step yields beyond the
// inventory's room (#240) go into ground piles. Saplings are planted with
// Build{plant} and become trees 10 minutes later (#41), felled like
// generated ones.
// Task 7 brings teams (Team, TeamView; Teams.ts, TeamInvites.ts): players
// invite each other from their solo teams, join, leave, and are removed;
// buildings stay with their team, and a disbanded team's go to their
// builders (#37, #86). A ban takes the player out of their team, and what
// they built for their solo team can be removed (#82); the lobby writes
// both into the world's metadata, and the world applies them when that
// changes or when it loads.
// Task 8 brings health (Player, Health): falls and hazard zones hurt,
// health comes back by itself or with a healing item in hand, and whoever
// dies is back at the spawn 5 s later, with what they had beyond the hotbar
// in a death crate, or all of it by the world's setting (#146). A dead
// player's requests are refused, their moves dropped, and the others do not
// see them.
// Task 9 brings the chat (Chat, ChatMessage; Chat.ts): team and world
// channel, the last 100 messages in memory, mutes and the owner's switch,
// which the lobby writes, and pings for the team. Platform admins go to a
// player (Player{goTo}, #228).
// Task 3 brings gathering and crafting (Gather, Craft): picked-up stones
// and branches, felled trees and emptied formations stay harvested (#20)
// and every subscriber of their region learns it (ObjectHarvested); a
// player holding the button gets GatherProgress, and the tick gives the
// items as each step completes, as long as the target stands, is in
// reach and the right tool is in hand. A team's unlocks go to its players
// after Welcome and whenever it obtains something new (#74). Gathering and
// crafting count towards 10 actions a second per player (#52), as
// building does.

export const TICK_MS = 50; // 20 Hz
const TICKS_PER_STATES = 2; // PlayerStates at 10 Hz
const DENSITY_BLOCKS = 512; // cached per world (B7)
const CORRECTION_LOG_MS = 1000; // at most one log line per player and second
const UNIT = 256; // position units per metre
export const SAVE_INTERVAL_MS = 30_000; // a changed player record is written this often
// build and interaction actions (#52): 10 at once, then one every 100 ms
const ACTIONS_AT_ONCE = 10;
const ACTION_REFILL_MS = 100;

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
  entities?: readonly EntityRecord[];
  worldObjects?: readonly WorldObjectRecord[];
  saveEntity?: (entity: EntityRecord) => void;
  deleteEntity?: (worldId: string, entityId: number) => void;
  saveWorldObject?: (object: WorldObjectRecord) => void;
  random?: () => number; // 0 to 1: which admin takes over a team (#33)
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
  gathering: Gathering | null; // holding the button on a target (Task 3)
  // health (Task 8)
  vitals: Vitals;
  vitalsAt: number; // the time vitals has counted up to
  dead: { at: number; crate: boolean } | null;
  using: { requestId: number; item: ItemId; startedAt: number } | null;
  shown: string; // the Health last sent, but for what changed it
}

// what a runtime needs of the world's stored metadata
export interface RuntimeWorld {
  worldId: string;
  settings: WorldSettings;
  generatorVersion: number;
  createdAt: Date;
  // Task 4: who owns it (#24) and its building limits (#87); without
  // them nobody owns it and the defaults apply (#139)
  ownerId?: string;
  buildingLimits?: Required<BuildingLimits>;
  itemsOnDeath?: ItemsOnDeath; // Task 8 (#146); a death crate without it
  // Task 7: who is banned, and whose buildings are removed (#82)
  bans?: readonly BanRecord[];
  cleared?: readonly ClearedRecord[];
  // Task 9: who is muted (#250), and whether the world chat is on (#107)
  mutes?: readonly MuteRecord[];
  worldChat?: boolean;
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
  readonly entities: Entities;
  private readonly regions = new Regions();
  private readonly viewers = new Viewers(); // of open containers (Task 6)
  private readonly invites = new TeamInvites(); // Task 7
  private readonly chatLog: Chat; // Task 9
  private readonly random: () => number;
  private readonly saveEntity: (entity: EntityRecord) => void;
  private readonly deleteEntity: (worldId: string, entityId: number) => void;
  private readonly saveWorldObject: (object: WorldObjectRecord) => void;
  private readonly actions: RateLimiter;
  private ownerId: string | null;
  private limits: Required<BuildingLimits>;
  private itemsOnDeath: ItemsOnDeath;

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
    this.entities = new Entities(
      world.worldId,
      this.physics,
      options.entities,
      options.worldObjects,
    );
    if (this.entities.skipped > 0) {
      console.warn(
        `[automata] world ${this.worldId}: ${this.entities.skipped} stored entit${this.entities.skipped === 1 ? "y" : "ies"} left out (unknown or overlapping)`,
      );
    }
    this.saveEntity = options.saveEntity ?? (() => {});
    this.deleteEntity = options.deleteEntity ?? (() => {});
    this.saveWorldObject = options.saveWorldObject ?? (() => {});
    this.actions = new RateLimiter(ACTIONS_AT_ONCE, ACTION_REFILL_MS, now);
    this.chatLog = new Chat(now);
    this.chatLog.setMutes(world.mutes ?? []);
    this.chatLog.worldChat = world.worldChat ?? true;
    this.random = options.random ?? Math.random;
    this.ownerId = world.ownerId ?? null;
    this.limits = { ...(world.buildingLimits ?? DEFAULT_BUILDING_LIMITS) };
    this.itemsOnDeath = world.itemsOnDeath ?? DEFAULT_ITEMS_ON_DEATH;
    if (this.entities.droppedStacks > 0) {
      console.warn(
        `[automata] world ${this.worldId}: ${this.entities.droppedStacks} unreadable stack(s) in containers dropped`,
      );
    }
    this.growSaplings(now()); // those that grew while the world was unloaded
    this.finishDisbanding();
    // bans and removals since the world last ran (#82)
    this.applyBans(world.bans ?? []);
    this.applyCleared(world.cleared ?? []);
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
    const team = this.teams.ensureTeam(
      info.userId,
      info.displayName,
      new Date(now),
    );
    this.markTeams();
    const { dropped, ...held } = inventoryFromRecord(stored);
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
      gathering: null,
      vitals: vitalsOf(storedHealth(stored), now),
      vitalsAt: now,
      dead: null,
      using: null,
      shown: "",
    };
    this.players.set(sessionId, joined);
    if (dropped > 0) {
      // without user names (#108)
      console.warn(
        `[automata] world ${this.worldId}: ${dropped} unreadable stack(s) of player ${joined.playerId} dropped`,
      );
    }
    // the joiner learns their unlocks after Welcome, below
    this.recordObtained(joined, joined);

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
    this.showHealth(joined, null);
    this.send(
      [sessionId],
      encodeMessage(this.teams.unlocksMessage(team.teamId)),
    );
    this.tellTeams([team.teamId]); // the others see the joiner is here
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
    for (const line of this.chatLog.history(team.teamId)) {
      this.send([sessionId], encodeMessage(line));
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
    this.regions.drop(sessionId);
    this.viewers.drop(sessionId);

    if (this.players.size === 0) {
      this.lastLeftAt = new Date(this.now());
    } else {
      this.send(
        [...this.players.keys()],
        encodeMessage({ type: "PlayerLeft", playerId: player.playerId }),
      );
      this.endInvites();
      this.tellTeams([player.teamId]);
    }
    return this.recordOf(player);
  }

  // the records of everyone still here, written on unload (#175)
  playerRecords(): PlayerRecord[] {
    return [...this.players.values()].map((player) => this.recordOf(player));
  }

  // a dead player's moves were sent before they knew
  move(sessionId: number, move: Move): void {
    const player = this.players.get(sessionId);
    if (!player || player.dead !== null) return;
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
    } else if (outcome.fall !== null) {
      this.damage(player, fallDamage(outcome.fall), "fall");
    }
  }

  // ReturnToSpawn (#210): answered once the player stood still for 10 s
  returnToSpawn(sessionId: number, request: ReturnToSpawn): void {
    const player = this.livingPlayer(sessionId, request.requestId);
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
    const player = this.livingPlayer(sessionId, request.requestId);
    if (!player) return;
    if (request.op === "drop") {
      const code = this.actions.take(player.info.userId)
        ? this.dropStack(player, request.slot, request.count)
        : "rate.limited";
      this.answer(sessionId, request.requestId, code);
      return;
    }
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

  // Gather (Task 3): stop always succeeds; pickUp and start count as
  // actions (#52). A start on another target drops the progress so far.
  gather(sessionId: number, request: GatherRequest): void {
    const player = this.livingPlayer(sessionId, request.requestId);
    if (!player) return;
    if (request.op === "stop") {
      this.endGathering(player, "ok");
      this.answer(sessionId, request.requestId, "ok");
      return;
    }
    if (!this.actions.take(player.info.userId)) {
      this.answer(sessionId, request.requestId, "rate.limited");
      return;
    }
    if (request.op === "pickUp") {
      this.answer(
        sessionId,
        request.requestId,
        this.pickUp(player, request.target),
      );
      return;
    }
    if (player.gathering?.id === request.target) {
      this.answer(sessionId, request.requestId, "ok");
      return;
    }
    // another target: the progress so far is gone, and the client hears it
    // even if the new target is refused
    this.endGathering(player, "ok");
    const found = findTarget(
      this.terrain,
      this.entities,
      request.target,
      this.eyeOf(player),
      this.builderOf(player),
    );
    if (typeof found === "string") {
      this.answer(sessionId, request.requestId, found);
      return;
    }
    const plan = gatherPlan(
      found,
      this.heldItem(player),
      this.teams.tierOf(player.teamId),
    );
    if (typeof plan === "string") {
      this.answer(sessionId, request.requestId, plan);
      return;
    }
    if (!fits(player.held.inventory, plan.yields)) {
      this.answer(sessionId, request.requestId, "inventory.full");
      return;
    }
    player.gathering = {
      id: request.target,
      target: found,
      plan,
      stepStartedAt: this.now(),
    };
    this.answer(sessionId, request.requestId, "ok");
    this.sendProgress(player, player.gathering, true, "ok");
  }

  // Craft (Task 3): instant (#77), at the team's workbench for workbench
  // recipes (#110); counts as an action (#52)
  craft(sessionId: number, request: CraftRequest): void {
    const player = this.livingPlayer(sessionId, request.requestId);
    if (!player) return;
    if (!this.actions.take(player.info.userId)) {
      this.answer(sessionId, request.requestId, "rate.limited");
      return;
    }
    const code = applyCraft(
      player.held,
      request,
      this.teams.unlocksOf(player.teamId),
      this.entities.set,
      player.teamId,
      this.eyeOf(player),
    );
    this.answer(sessionId, request.requestId, code);
    if (code === "ok") this.inventoryChanged(player);
  }

  // SubscribeRegions (Task 2): the regions the client wants, as far as they
  // lie within reach of where the server has the player; their snapshots
  // follow at once and in the next ticks, nearest first
  subscribe(sessionId: number, message: SubscribeRegions): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    this.regions.subscribe(
      sessionId,
      message.regions,
      player.motion.x / UNIT,
      player.motion.z / UNIT,
    );
    this.sendSnapshots(player);
  }

  // Build (Tasks 4 and 5): place, drag, remove and configure with the
  // rules, costs, protection and limits (Building.ts); each counts as one
  // action, a whole drag too (#52).
  // devPlace and devRemove stay for platform admins with
  // AUTOMATA_DEV_COMMANDS (#227).
  build(sessionId: number, request: BuildRequest): void {
    const player = this.livingPlayer(sessionId, request.requestId);
    if (!player) return;
    if (request.op === "devPlace" || request.op === "devRemove") {
      this.devBuild(player, request);
      return;
    }
    if (!this.actions.take(player.info.userId)) {
      this.answer(sessionId, request.requestId, "rate.limited");
      return;
    }
    if (request.op === "place") this.placeBuilding(player, request);
    else if (request.op === "plant") this.plantSapling(player, request);
    else if (request.op === "drag") this.dragRun(player, request);
    else if (request.op === "configure") {
      this.configureBuilding(player, request);
    } else if (request.metre === undefined) {
      this.removeBuilding(player, request);
    } else this.cutBuilding(player, request, request.metre);
  }

  // Container (Task 6): chests, ground piles and crates within reach, by
  // the rights of core's rules/containers.ts; all but close count as
  // actions (#52)
  container(sessionId: number, request: ContainerRequest): void {
    const player = this.livingPlayer(sessionId, request.requestId);
    if (!player) return;
    const { requestId } = request;
    if (request.op === "close") {
      this.viewers.drop(sessionId);
      this.answer(sessionId, requestId, "ok");
      return;
    }
    if (!this.actions.take(player.info.userId)) {
      this.answer(sessionId, requestId, "rate.limited");
      return;
    }
    if (request.op === "takeAll") {
      this.takeAll(player, requestId, request.entityId);
      return;
    }
    const entity = this.entities.get(request.entityId);
    const contents = this.entities.contentsOf(request.entityId);
    if (entity === undefined || contents === null) {
      this.answer(sessionId, requestId, "container.notFound");
      return;
    }
    const actor = this.containerActor(player, entity, contents);
    const closed =
      openRefusal(actor, entity) ??
      (containerInReach(entity, this.eyeOf(player)) ? null : "container.reach");
    if (closed !== null) {
      this.answer(sessionId, requestId, closed);
      return;
    }
    if (request.op === "open") {
      this.viewers.add(sessionId, entity.entityId);
      this.sendContainer(player, entity, contents);
      this.answer(sessionId, requestId, "ok");
      return;
    }
    if (request.op === "setAccess") {
      const { access } = request;
      const refused = accessRefusal(actor, entity, access, contents.slots);
      if (refused === null && access !== containerAccess(entity)) {
        const { userId, displayName } = player.info;
        contents.owner =
          access === "private" ? { userId, name: displayName } : null;
        this.updateEntity({
          ...entity,
          config: accessConfig(entity.config, access),
        });
        this.showContainer(entity.entityId);
      }
      this.answer(sessionId, requestId, refused ?? "ok");
      return;
    }
    const { inventory } = player.held;
    const code = moveStack(request, actor, entity, contents.slots, inventory);
    if (code === "ok") {
      this.inventoryChanged(player);
      this.containerChanged(entity.entityId);
    }
    this.answer(sessionId, requestId, code);
  }

  // Team (Task 7): inviting, joining, leaving, removing and roles, with the
  // rights of core's rules/teams.ts; each counts as an action (#52)
  team(sessionId: number, request: TeamRequest): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    if (!this.actions.take(player.info.userId)) {
      this.answer(sessionId, request.requestId, "rate.limited");
      return;
    }
    const { code, preview } = this.teamRequest(player, request);
    this.answer(
      sessionId,
      request.requestId,
      code,
      preview === undefined ? undefined : { ...preview },
    );
  }

  // Chat (Task 9, #107): a line to the player's team or the world, or a ping
  // for the team; the dead write too
  chat(sessionId: number, request: ChatRequest): void {
    const player = this.players.get(sessionId);
    if (!player) return;
    const { userId, displayName } = player.info;
    const refused = this.chatLog.refusal(userId, request);
    this.answer(sessionId, request.requestId, refused ?? "ok");
    if (refused !== null) return;
    const team = [...this.players.values()]
      .filter((other) => other.teamId === player.teamId)
      .map((other) => other.sessionId);
    if (request.op === "ping") {
      const { playerId } = player;
      const { x, y, z } = request;
      this.send(team, encodeMessage({ type: "Ping", playerId, x, y, z }));
      return;
    }
    const { channel, text } = request;
    const line = this.chatLog.say(displayName, player.teamId, channel, text);
    this.send(
      channel === "team" ? team : [...this.players.keys()],
      encodeMessage(line),
    );
  }

  // Player: the healing item in hand (Task 8), used up and answered a second
  // later (#247), or going to a player (Task 9, #228); counts as an action
  // (#52)
  playerAction(sessionId: number, request: PlayerRequest): void {
    const { requestId } = request;
    const player = this.livingPlayer(sessionId, requestId);
    if (!player) return;
    if (!this.actions.take(player.info.userId)) {
      this.answer(sessionId, requestId, "rate.limited");
      return;
    }
    if (request.op === "goTo") {
      this.answer(sessionId, requestId, this.goTo(player, request.playerId));
      return;
    }
    const item = this.heldItem(player);
    const tier = this.teams.tierOf(player.teamId);
    const refused = useRefusal(item, tier, player.vitals);
    if (refused !== null || item === null) {
      this.answer(sessionId, requestId, refused ?? "use.nothing");
      return;
    }
    this.stopUsing(player);
    player.using = { requestId, item, startedAt: this.now() };
  }

  // puts a platform admin beside another player (#228): on the nearest free
  // spot, or where they stand in a narrow place. Flying goes on.
  private goTo(player: Player, playerId: number): ReasonCode {
    if (!player.info.platformAdmin) return "permission.denied";
    const target = [...this.players.values()].find(
      (other) => other.playerId === playerId && other !== player,
    );
    if (target === undefined) return "player.notFound";
    const { x, y, z } = target.motion;
    const spot = spotBeside(this.physics, { x, y, z });
    if (spot === null) return "player.noRoom";
    const { motion, sessionId } = player;
    const returning = motion.cancelReturn();
    if (returning !== null) {
      this.answer(sessionId, returning, "move.cancelled");
    }
    const { yaw, flags } = motion;
    const correction = motion.moveTo(this.now(), { ...spot, yaw });
    motion.flags = flags;
    player.explored.reveal(spot.x, spot.z);
    player.changed = true;
    this.send([sessionId], encodeMessage(correction));
    return "ok";
  }

  // the session's player for a request that a dead player may not make,
  // which is answered here
  private livingPlayer(
    sessionId: number,
    requestId: number,
  ): Player | undefined {
    const player = this.players.get(sessionId);
    if (player === undefined || player.dead === null) return player;
    this.answer(sessionId, requestId, "player.dead");
    return undefined;
  }

  // a lobby change of the running world (#175): a new owner, new
  // building limits (a lower limit removes nothing, #87), what happens to
  // items on death (#149), bans and the removal of a banned player's
  // buildings (#82), mutes (#250) and the world chat (#107)
  updateWorld(changes: WorldChanges): void {
    if (changes.ownerId !== undefined) this.ownerId = changes.ownerId;
    if (changes.buildingLimits !== undefined) {
      this.limits = { ...changes.buildingLimits };
    }
    this.itemsOnDeath = changes.itemsOnDeath ?? this.itemsOnDeath;
    if (changes.bans !== undefined) this.applyBans(changes.bans);
    if (changes.cleared !== undefined) this.applyCleared(changes.cleared);
    if (changes.mutes !== undefined) this.chatLog.setMutes(changes.mutes);
    this.chatLog.worldChat = changes.worldChat ?? this.chatLog.worldChat;
  }

  private devBuild(
    player: Player,
    request: Extract<BuildRequest, { op: "devPlace" | "devRemove" }>,
  ): void {
    const { sessionId } = player;
    if (!this.mayUseDevCommands(player.info)) {
      this.answer(sessionId, request.requestId, "permission.denied");
      return;
    }
    if (request.op === "devRemove") {
      const removed = this.removeEntity(request.entityId);
      this.answer(
        sessionId,
        request.requestId,
        removed === null ? "build.notFound" : "ok",
      );
      return;
    }
    const entity = this.placeEntity({
      kind: request.kind,
      cell: { x: request.x, y: request.y, z: request.z },
      rotation: request.rotation,
      height: request.height,
      teamId: player.teamId,
      builder: player.info.userId,
    });
    if (entity === null) {
      this.answer(sessionId, request.requestId, "build.occupied");
      return;
    }
    this.answerData(sessionId, request.requestId, {
      entityId: entity.entityId,
    });
  }

  // --- building (Task 4) -----------------------------------------------------

  private builderOf(player: Player): Builder {
    return {
      userId: player.info.userId,
      teamId: player.teamId,
      worldOwner: player.info.userId === this.ownerId,
      eye: this.eyeOf(player),
      tier: this.teams.tierOf(player.teamId),
      inventory: player.held.inventory,
    };
  }

  // every living player's body: nothing is placed where one stands (#104)
  private bodies(): PlacementBody[] {
    return [...this.players.values()]
      .filter(({ dead }) => dead === null)
      .map(({ motion }) => ({
        x: motion.x,
        y: motion.y,
        z: motion.z,
        crouched: (motion.flags & MOVE_FLAGS.crouched) !== 0,
      }));
  }

  // pays the cost, places the building and collects the loose stones and
  // branches in its footprint in one step; what does not fit of those is
  // voided (#99)
  private placeBuilding(
    player: Player,
    request: Extract<BuildRequest, { op: "place" }>,
  ): void {
    const plan = planPlace(
      request,
      this.builderOf(player),
      this.buildContext(),
    );
    if (plan.code !== "ok") {
      this.answer(player.sessionId, request.requestId, plan.code);
      return;
    }
    const { inventory } = player.held;
    if (!pay(inventory, plan.cost)) {
      this.answer(player.sessionId, request.requestId, "build.cost");
      return;
    }
    const entity = this.placeEntity({
      kind: request.kind,
      cell: plan.cell,
      rotation: request.rotation,
      height: request.height,
      teamId: player.teamId,
      builder: player.info.userId,
      config: plan.config,
    });
    if (entity === null) {
      // no entity id left: the cost goes back
      addAll(inventory, plan.cost);
      this.answer(player.sessionId, request.requestId, "build.occupied");
      return;
    }
    const voided = this.collect(player, plan.collected);
    this.inventoryChanged(player);
    this.answerData(player.sessionId, request.requestId, {
      entityId: entity.entityId,
      voided,
    });
  }

  private buildContext(): BuildContext {
    return {
      terrain: this.terrain,
      entities: this.entities,
      bodies: this.bodies(),
      limits: this.limits,
    };
  }

  // loose stones and branches under something new go into the inventory;
  // returns how many did not fit and are gone (#99)
  private collect(player: Player, objects: readonly WorldObject[]): number {
    let voided = 0;
    for (const object of objects) {
      if (!this.harvestObject(object.id)) continue;
      const amount = pickUpYield(object);
      if (amount !== null) {
        voided += addItems(player.held.inventory, amount.item, amount.count);
      }
    }
    return voided;
  }

  // a belt with its supports (Task 5): paid and placed in one step, all of
  // it or nothing (#61)
  private dragRun(
    player: Player,
    request: Extract<BuildRequest, { op: "drag" }>,
  ): void {
    const { sessionId } = player;
    const plan = planRun(request, this.builderOf(player), this.buildContext());
    if (plan.code !== "ok") {
      this.answer(sessionId, request.requestId, plan.code);
      return;
    }
    const { inventory } = player.held;
    if (!pay(inventory, plan.cost)) {
      this.answer(sessionId, request.requestId, "build.cost");
      return;
    }
    const entityIds: number[] = [];
    for (const piece of plan.pieces) {
      const entity = this.placeEntity({
        ...piece,
        teamId: player.teamId,
        builder: player.info.userId,
      });
      if (entity === null) {
        // no entity id left: everything goes back
        for (const entityId of entityIds) this.removeEntity(entityId);
        addAll(inventory, plan.cost);
        this.answer(sessionId, request.requestId, "build.occupied");
        return;
      }
      entityIds.push(entity.entityId);
    }
    const voided = this.collect(player, plan.collected);
    this.inventoryChanged(player);
    this.answerData(sessionId, request.requestId, { entityIds, voided });
  }

  // gives the whole cost and what it held back (#4, #75); what does not fit
  // goes into a dismantle crate of the remover's team at the building's
  // cell (#89, #94). A crate or a ground pile is emptied instead. Another
  // player's private container goes with its contents, once confirmed (#32).
  private removeBuilding(
    player: Player,
    { requestId, entityId, destroy }: Extract<BuildRequest, { op: "remove" }>,
  ): void {
    const { sessionId } = player;
    const entity = this.entities.get(entityId);
    if (entity === undefined) {
      this.answer(sessionId, requestId, "build.notFound");
      return;
    }
    const contents = this.entities.contentsOf(entityId);
    const type = containerType(entity.kind);
    if (type === "crate" || type === "pile") {
      this.takeAll(player, requestId, entityId);
      return;
    }
    const refused = removeRefusal(entity, this.builderOf(player));
    if (refused !== null) {
      this.answer(sessionId, requestId, refused);
      return;
    }
    let items: ItemAmount[] = [];
    if (contents !== null) {
      const removal = removesPrivate(
        this.containerActor(player, entity, contents),
        entity,
      );
      if (!removal.ok) {
        this.answer(sessionId, requestId, removal.code);
        return;
      }
      if (!removal.destroys) items = slotItems(contents.slots);
      else if (destroy !== true) {
        const owner = contents.owner?.name ?? "";
        this.answer(sessionId, requestId, "container.confirm", { owner });
        return;
      }
    }
    this.removeEntity(entityId);
    // a run's cell may be one that was cut out: its first metre instead
    const cell = isRunKind(entity.kind) ? entityCells(entity)[0] : entity.cell;
    this.giveBack(
      player,
      requestId,
      entityId,
      [...refundOf(entity), ...items],
      cell,
    );
  }

  // cuts a metre out of a run (Task 5, #75, #238): its cost comes back, and
  // what is left stays as one or two runs, for the same builder. The cut is
  // never refused for a limit, as no removal is.
  private cutBuilding(
    player: Player,
    { requestId, entityId }: Extract<BuildRequest, { op: "remove" }>,
    metre: number,
  ): void {
    const run = this.entities.get(entityId);
    const refused =
      run === undefined
        ? "build.notFound"
        : cutRefusal(run, metre, this.builderOf(player));
    if (refused !== null || run === undefined || !isRunKind(run.kind)) {
      this.answer(player.sessionId, requestId, refused ?? "build.notFound");
      return;
    }
    const builder = this.entities.builderOf(entityId) ?? player.info.userId;
    const [first, second] = cutRun(run, metre) ?? [];
    if (first === undefined) this.removeEntity(entityId);
    else this.updateEntity({ ...run, config: runConfig(first) });
    if (second !== undefined) {
      const { kind, cell, rotation, height, teamId } = run;
      const config = runConfig(second);
      this.placeEntity({
        kind,
        cell,
        rotation,
        height,
        teamId,
        builder,
        config,
      });
    }
    this.giveBack(
      player,
      requestId,
      entityId,
      runCost(run.kind, 1),
      runMetreCells(run, metre)[0],
    );
  }

  // a refund into the inventory; what does not fit goes into a dismantle
  // crate of the remover's team at the cell (#89, #94). Answers the
  // removal.
  private giveBack(
    player: Player,
    requestId: number,
    entityId: number,
    items: readonly ItemAmount[],
    cell: GridCell,
  ): void {
    const rest = addAll(player.held.inventory, items);
    const crateId = this.leaveCrate(rest, cell, entityId, {
      teamId: player.teamId,
      builder: player.info.userId,
    });
    this.inventoryChanged(player);
    this.answerData(
      player.sessionId,
      requestId,
      crateId === null ? {} : { crateId },
    );
  }

  // a dismantle crate with what did not fit of a removed entity (#89), or
  // null if nothing is left over
  private leaveCrate(
    rest: readonly ItemAmount[],
    cell: GridCell,
    entityId: number,
    owner: { teamId: number; builder: string },
  ): number | null {
    if (rest.length === 0) return null;
    const crate = this.placeEntity({
      kind: CRATE_KIND,
      cell,
      rotation: 0,
      ...owner,
      slots: stacksOf(rest),
    });
    if (crate !== null) return crate.entityId;
    console.warn(
      `[automata] world ${this.worldId}: no dismantle crate for entity ${entityId}; its rest is lost`,
    );
    return null;
  }

  private configureBuilding(
    player: Player,
    request: Extract<BuildRequest, { op: "configure" }>,
  ): void {
    const entity = this.entities.get(request.entityId);
    if (entity === undefined) {
      this.answer(player.sessionId, request.requestId, "build.notFound");
      return;
    }
    const refused = configureRefusal(
      entity,
      request.config,
      this.builderOf(player),
    );
    if (refused !== null) {
      this.answer(player.sessionId, request.requestId, refused);
      return;
    }
    if (Object.keys(request.config).length > 0) {
      this.updateEntity({
        ...entity,
        config: { ...entity.config, ...request.config },
      });
    }
    this.answer(player.sessionId, request.requestId, "ok");
  }

  // --- containers, piles and saplings (Task 6) -------------------------------

  private containerActor(
    player: Player,
    entity: Entity,
    { owner }: Contents,
  ): ContainerActor & { teamAdmin: boolean } {
    const { userId, platformAdmin } = player.info;
    const role = this.roleOf(player);
    return {
      teamId: player.teamId,
      worldOwner: userId === this.ownerId,
      platformAdmin,
      // a private container without a recorded owner is its builder's
      owner:
        userId === (owner?.userId ?? this.entities.builderOf(entity.entityId)),
      teamAdmin: role === "owner" || role === "admin",
    };
  }

  // everything that fits from a container into the inventory; Result data
  // { left }, the stacks that stay
  private takeAll(player: Player, requestId: number, entityId: number): void {
    const { sessionId } = player;
    const entity = this.entities.get(entityId);
    const contents = this.entities.contentsOf(entityId);
    if (entity === undefined || contents === null) {
      this.answer(sessionId, requestId, "container.notFound");
      return;
    }
    const refused =
      takeRefusal(this.containerActor(player, entity, contents), entity) ??
      (containerInReach(entity, this.eyeOf(player)) ? null : "container.reach");
    if (refused !== null) {
      this.answer(sessionId, requestId, refused);
      return;
    }
    const held = !isEmptySlots(contents.slots);
    const { moved, left } = takeAllStacks(
      contents.slots,
      player.held.inventory,
    );
    if (held && moved === 0) {
      this.answer(sessionId, requestId, "inventory.full");
      return;
    }
    this.inventoryChanged(player);
    this.containerChanged(entityId);
    this.answer(sessionId, requestId, "ok", { left });
  }

  // after a container's slots changed: an empty pile or crate goes, a pile
  // shows what it holds, the record is written and the viewers told
  private containerChanged(entityId: number): void {
    const entity = this.entities.get(entityId);
    const contents = this.entities.contentsOf(entityId);
    if (entity === undefined || contents === null) return;
    const type = containerType(entity.kind);
    if (type !== "chest" && isEmptySlots(contents.slots)) {
      this.removeEntity(entityId);
      return;
    }
    if (type === "pile") {
      const config = pileConfig(contents.slots, riseOf(entity.config));
      const shown = JSON.stringify(entity.config.items);
      if (JSON.stringify(config.items) !== shown) {
        this.updateEntity({ ...entity, config });
      }
    }
    this.markEntity(entityId);
    this.showContainer(entityId);
  }

  // the container to everyone who has it open, or its end to those who may
  // not open it any more
  private showContainer(entityId: number): void {
    const entity = this.entities.get(entityId);
    const contents = this.entities.contentsOf(entityId);
    if (entity === undefined || contents === null) return;
    for (const sessionId of this.viewers.of(entityId)) {
      const player = this.players.get(sessionId);
      if (player) this.sendContainer(player, entity, contents);
    }
  }

  private sendContainer(
    player: Player,
    entity: Entity,
    contents: Contents,
  ): void {
    const actor = this.containerActor(player, entity, contents);
    const rights = containerRights(actor, entity);
    if (!rights.open) this.closeContainer(player.sessionId, entity.entityId);
    else {
      this.send(
        [player.sessionId],
        encodeMessage(containerView(entity, contents, rights)),
      );
    }
  }

  private closeContainer(sessionId: number, entityId: number): void {
    this.viewers.drop(sessionId);
    this.send([sessionId], encodeMessage(closedView(entityId)));
  }

  // a stack, or part of it, into a pile at the player's feet (#140)
  private dropStack(player: Player, slot: number, count?: number): ReasonCode {
    const { inventory } = player.held;
    const stack = stackAt(inventory, slot);
    if (stack === null) return "inventory.empty";
    const dropped = count ?? stack.count;
    if (dropped > stack.count) return "inventory.count";
    if (isBound(stack.item)) return "container.bound";
    const code = this.dropItems(player, [{ item: stack.item, count: dropped }]);
    if (code !== "ok") return code;
    const left =
      dropped === stack.count
        ? null
        : { item: stack.item, count: stack.count - dropped };
    if (slot === SUIT_SLOT) inventory.suit = left;
    else inventory.slots[slot] = left;
    this.inventoryChanged(player);
    return "ok";
  }

  // items into the pile at the player's feet and new ones beside it (#148),
  // all of them or none; new piles count towards the limits (#140)
  private dropItems(player: Player, items: readonly ItemAmount[]): ReasonCode {
    const { x, y, z } = player.motion;
    const plan = planDrop(items, {
      physics: this.physics,
      entities: this.entities.set,
      feet: { x, y, z },
      slotsOf: (id) => this.entities.contentsOf(id)?.slots ?? null,
    });
    if (!plan.ok) return plan.code;
    if (plan.start.length > 0) {
      const limit = limitRefusal(
        countsFor(this.builderOf(player), this.entities),
        this.limits,
        plan.start.length,
      );
      if (limit !== null) return limit;
    }
    for (const { entityId, slots } of plan.into) {
      const contents = this.entities.contentsOf(entityId);
      if (contents === null) continue;
      contents.slots = slots;
      this.containerChanged(entityId);
    }
    for (const { cell, rise, slots } of plan.start) {
      const pile = this.placeEntity({
        kind: PILE_KIND,
        cell,
        rotation: 0,
        teamId: player.teamId,
        builder: player.info.userId,
        config: pileConfig(slots, rise),
        slots,
      });
      if (pile === null) {
        console.warn(
          `[automata] world ${this.worldId}: no ground pile for dropped items; they are lost`,
        );
      }
    }
    return "ok";
  }

  private plantSapling(
    player: Player,
    request: Extract<BuildRequest, { op: "plant" }>,
  ): void {
    const { sessionId } = player;
    const { requestId } = request;
    const plan = planPlant(
      request,
      this.builderOf(player),
      this.buildContext(),
    );
    if (plan.code !== "ok") {
      this.answer(sessionId, requestId, plan.code);
      return;
    }
    const { inventory } = player.held;
    if (!pay(inventory, plan.cost)) {
      this.answer(sessionId, requestId, "build.cost");
      return;
    }
    const sapling = this.placeEntity({
      kind: PLANT_KIND,
      cell: plan.cell,
      rotation: 0,
      teamId: player.teamId,
      builder: player.info.userId,
      config: plan.config,
    });
    if (sapling === null) {
      // no entity id left: the sapling goes back
      addAll(inventory, plan.cost);
      this.answer(sessionId, requestId, "build.occupied");
      return;
    }
    const voided = this.collect(player, plan.collected);
    this.inventoryChanged(player);
    this.answerData(sessionId, requestId, {
      entityId: sapling.entityId,
      voided,
    });
  }

  // saplings planted 10 minutes ago become trees (#41), unless someone
  // stands where the trunk will be: then as soon as they leave
  private growSaplings(now: number): void {
    const due = this.entities.dueSaplings(now);
    if (due.length === 0) return;
    const bodies = this.bodies();
    for (const sapling of due) {
      const config = { ...sapling.config, grown: true };
      const tree: Entity = { ...sapling, config };
      const trunk = entityBox(tree);
      if (bodies.some((body) => bodyInBox(body, trunk))) continue;
      this.updateEntity(tree);
    }
  }

  // --- teams (Task 7) ---------------------------------------------------------

  private roleOf(player: Player): TeamRole {
    const { userId } = player.info;
    return this.teams.member(player.teamId, userId)?.role ?? "member";
  }

  private playerOf(userId: string): Player | undefined {
    for (const player of this.players.values()) {
      if (player.info.userId === userId) return player;
    }
    return undefined;
  }

  // answers a Team request and applies it
  private teamRequest(
    player: Player,
    request: TeamRequest,
  ): { code: ReasonCode; preview?: TeamPreview } {
    const { userId, displayName } = player.info;
    const team = this.teams.get(player.teamId);
    if (team === undefined) return { code: "team.notFound" };
    const { teamId } = team;
    const role = this.roleOf(player);
    switch (request.op) {
      case "rename":
        if (!mayManageTeam(role)) return { code: "permission.denied" };
        if (!isValidTeamName(request.name)) return { code: "name.invalid" };
        this.teams.rename(teamId, request.name);
        this.markTeams();
        this.tellTeams([teamId]);
        return { code: "ok" };
      case "invite": {
        if (!mayInvite(role)) return { code: "permission.denied" };
        const guest = [...this.players.values()].find(
          (other) => other.playerId === request.playerId,
        );
        if (guest === undefined) return { code: "team.notFound" };
        if (guest.teamId === teamId) return { code: "team.member" };
        if (!this.inSoloTeam(guest)) return { code: "team.inTeam" };
        if (team.members.length >= MAX_TEAM_MEMBERS) {
          return { code: "team.full" };
        }
        this.invites.add({
          teamId,
          userId: guest.info.userId,
          by: userId,
          from: displayName,
          expiresAt: this.now() + INVITE_MS,
        });
        this.tellTeams([teamId]);
        return { code: "ok" };
      }
      case "accept": {
        this.endInvites();
        const host = this.teams.get(request.teamId);
        const invite = this.invites.find(request.teamId, userId);
        if (host === undefined || invite === undefined) {
          return { code: "team.noInvite" };
        }
        if (host.members.length >= MAX_TEAM_MEMBERS) {
          return { code: "team.full" };
        }
        if (request.confirm !== true) {
          const preview = joinPreview(
            this.teams.stateOf(host),
            this.teams.stateOf(team),
            this.entities.ofTeam(teamId),
          );
          return { code: "team.confirm", preview };
        }
        const notes = new Map<string, TeamNote[]>(
          host.members.map((member) => [
            member.userId,
            [{ code: "team.joined", name: displayName }],
          ]),
        );
        this.teams.join(host.teamId, userId, new Date(this.now()));
        this.teamsChanged(notes);
        return { code: "ok" };
      }
      case "decline": {
        const declined = this.invites.remove(
          (invite) =>
            invite.teamId === request.teamId && invite.userId === userId,
        );
        if (declined.length === 0) return { code: "team.noInvite" };
        this.tellInvited(declined);
        return { code: "ok" };
      }
      case "leave": {
        if (team.solo) return { code: "team.solo" };
        let successor: string | null = null;
        if (role === "owner" && request.successor !== undefined) {
          successor = this.teams.userOf(request.successor) ?? null;
          const heir =
            successor === null
              ? undefined
              : this.teams.member(teamId, successor);
          if (heir?.role !== "admin") return { code: "team.notAdmin" };
        }
        if (request.confirm !== true) {
          return { code: "team.confirm", preview: this.previewLeaving(player) };
        }
        this.leaveTeam(userId, successor, "left");
        return { code: "ok" };
      }
      case "remove": {
        const target = this.teams.userOf(request.memberId);
        const member =
          target === undefined ? undefined : this.teams.member(teamId, target);
        if (member === undefined) return { code: "team.notFound" };
        if (!mayRemoveMember(role, member.role)) {
          return { code: "permission.denied" };
        }
        this.leaveTeam(member.userId, null, "removed");
        return { code: "ok" };
      }
      case "setRole": {
        if (!mayManageTeam(role)) return { code: "permission.denied" };
        const target = this.teams.userOf(request.memberId);
        const member =
          target === undefined ? undefined : this.teams.member(teamId, target);
        if (member === undefined) return { code: "team.notFound" };
        // the owner's role goes only to a successor (#33)
        if (member.role === "owner") return { code: "permission.denied" };
        this.teams.setRole(teamId, member.userId, request.role);
        this.markTeams();
        this.endInvites();
        this.tellTeams([teamId]);
        return { code: "ok" };
      }
    }
  }

  private inSoloTeam(player: Player): boolean {
    return this.teams.get(player.teamId)?.solo === true;
  }

  private previewLeaving(player: Player): TeamPreview {
    const { userId } = player.info;
    const team = this.teams.get(player.teamId) as TeamRecord;
    const solo = this.teams.soloOf(userId) ?? team;
    const buildings = [...this.entities.set.values()]
      .filter((entity) => entity.teamId === team.teamId)
      .map((entity) => ({
        builder: this.entities.builderOf(entity.entityId) ?? "",
        privateTo: this.privateTo(entity),
      }));
    return leavePreview(
      this.teams.stateOf(team),
      userId,
      this.teams.stateOf(solo),
      buildings,
    );
  }

  // whose private container it is (#28), or null
  private privateTo(entity: Entity): string | null {
    const contents = this.entities.contentsOf(entity.entityId);
    if (contents === null || containerAccess(entity) !== "private") return null;
    return contents.owner?.userId ?? this.entities.builderOf(entity.entityId);
  }

  // a member leaves their shared team, by choice, removed (#97) or banned
  // (#82); what it means for the others follows core's rules
  private leaveTeam(
    userId: string,
    successor: string | null,
    how: "left" | "removed" | "banned",
  ): void {
    const members = [...(this.teams.teamOf(userId)?.members ?? [])];
    const outcome = this.teams.leave(
      userId,
      successor,
      new Date(this.now()),
      (count) => Math.min(count - 1, Math.floor(this.random() * count)),
    );
    if (outcome === null) return;
    const { team, disbanded, newOwner } = outcome;
    const nameOf = (id: string | null): string =>
      members.find((member) => member.userId === id)?.name ?? team.name;
    const news: TeamNote[] = disbanded
      ? [{ code: "team.disbanded", name: team.name }]
      : [{ code: "team.left", name: nameOf(userId) }];
    if (newOwner !== null) {
      news.push({ code: "team.owner", name: nameOf(newOwner) });
    }
    const notes = new Map(
      members.map((member) => [member.userId, news] as const),
    );
    if (how === "removed") {
      notes.set(userId, [{ code: "team.removed", name: team.name }]);
    } else notes.delete(userId);
    this.teamsChanged(notes, disbanded ? team.teamId : null);
  }

  // after players changed teams: the records are written, players in the
  // world learn their team, its unlocks and what happened (notes, by user),
  // and containers that are no longer theirs close. A disbanded team's
  // buildings move first.
  private teamsChanged(
    notes: ReadonlyMap<string, TeamNote[]>,
    disbanded: number | null = null,
  ): void {
    const changed = this.markTeams();
    for (const player of this.players.values()) {
      const team = this.teams.teamOf(player.info.userId);
      if (team === undefined || team.teamId === player.teamId) continue;
      player.teamId = team.teamId;
      this.markPlayer(player);
    }
    if (disbanded !== null) this.moveBuildings(disbanded);
    this.endInvites();
    for (const player of this.players.values()) {
      if (!changed.includes(player.teamId)) continue;
      this.send(
        [player.sessionId],
        encodeMessage(this.teams.unlocksMessage(player.teamId)),
      );
    }
    this.tellTeams(changed, notes);
    const open = this.viewers.entries().map(([, entityId]) => entityId);
    for (const entityId of new Set(open)) this.showContainer(entityId);
  }

  // a disbanded team's buildings go to their builders' solo teams (#37); a
  // second engine link of one is dismantled for its builder (#86, #89)
  private moveBuildings(teamId: number): void {
    const linked = new Set<number>();
    const buildings = [];
    for (const entity of this.entities.set.values()) {
      if (entity.teamId === teamId) {
        const builder = this.entities.builderOf(entity.entityId) ?? "";
        buildings.push({
          entityId: entity.entityId,
          kind: entity.kind,
          builder,
        });
      } else if (entity.kind === "engineLink") linked.add(entity.teamId);
    }
    const soloOf = (userId: string): number =>
      this.teams.ensureSolo(userId, "", new Date(this.now())).teamId;
    for (const { entityId, userId, dismantled } of disbandBuildings(
      buildings,
      (userId) => linked.has(soloOf(userId)),
    )) {
      const entity = this.entities.get(entityId);
      if (entity === undefined) continue;
      const solo = soloOf(userId);
      if (dismantled) this.dismantle(entity, userId, solo);
      else this.updateEntity({ ...entity, teamId: solo });
    }
    this.markTeams();
  }

  // the buildings that a crash left with a disbanded team, whose record has
  // no members any more
  private finishDisbanding(): void {
    const teamIds = new Set(
      [...this.entities.set.values()].map((entity) => entity.teamId),
    );
    for (const teamId of teamIds) {
      if (this.teams.get(teamId)?.members.length === 0) {
        this.moveBuildings(teamId);
      }
    }
  }

  // removes a building for its builder: the refund goes into their
  // inventory while they are in the world, the rest into a crate of theirs
  private dismantle(entity: Entity, builder: string, teamId: number): void {
    const { entityId, cell } = entity;
    const items = refundOf(entity);
    this.removeEntity(entityId);
    const player = this.playerOf(builder);
    const rest = player ? addAll(player.held.inventory, items) : items;
    this.leaveCrate(rest, cell, entityId, { teamId, builder });
    if (player) this.inventoryChanged(player);
  }

  // Banned players leave their team as on a normal leave (#82). Applied
  // again on every load, it finds nothing more to do: a platform admin may
  // enter despite a ban (#184) and join a team after it.
  private applyBans(bans: readonly BanRecord[]): void {
    for (const { userId, bannedAt } of bans) {
      const team = this.teams.teamOf(userId);
      if (team === undefined || team.solo) continue;
      const member = this.teams.member(team.teamId, userId);
      if (member === undefined || member.joinedAt > bannedAt) continue;
      this.leaveTeam(userId, null, "banned");
    }
  }

  // Removes what a banned player built for their solo team up to the given
  // time, without refund (#82), but for chests that another player keeps
  // private (#245)
  private applyCleared(cleared: readonly ClearedRecord[]): void {
    for (const { userId, at } of cleared) {
      const solo = this.teams.soloOf(userId);
      if (solo === undefined || this.entities.builtBy(userId) === 0) continue;
      for (const entity of [...this.entities.set.values()]) {
        const { entityId, teamId } = entity;
        const placedAt = this.entities.placedAt(entityId);
        if (
          teamId !== solo.teamId ||
          this.entities.builderOf(entityId) !== userId ||
          placedAt === null ||
          placedAt > at
        ) {
          continue;
        }
        const owner = this.privateTo(entity);
        if (owner === null || owner === userId) this.removeEntity(entityId);
      }
    }
  }

  // ends the invitations that ran out, whose players are not both here any
  // more, whose sender may no longer invite, or whose guest joined a team
  private endInvites(): void {
    const now = this.now();
    this.tellInvited(
      this.invites.remove(({ teamId, userId, by, expiresAt }) => {
        const sender = this.playerOf(by);
        const guest = this.playerOf(userId);
        return (
          expiresAt <= now ||
          sender === undefined ||
          sender.teamId !== teamId ||
          !mayInvite(this.roleOf(sender)) ||
          guest === undefined ||
          !this.inSoloTeam(guest)
        );
      }),
    );
  }

  // after invitations ended: their guests and the teams that sent them
  private tellInvited(ended: readonly TeamInvite[]): void {
    if (ended.length === 0) return;
    const guests = new Set(ended.map((invite) => invite.userId));
    const teams = new Set(ended.map((invite) => invite.teamId));
    for (const player of this.players.values()) {
      if (guests.has(player.info.userId) || teams.has(player.teamId)) {
        this.sendTeam(player, []);
      }
    }
  }

  // TeamView to the teams' players in the world and to those they invited,
  // with what happened to each (by user)
  private tellTeams(
    teamIds: readonly number[],
    notes: ReadonlyMap<string, TeamNote[]> = new Map(),
  ): void {
    const guests = new Set(
      teamIds.flatMap((teamId) =>
        this.invites.ofTeam(teamId).map((invite) => invite.userId),
      ),
    );
    for (const player of this.players.values()) {
      const { userId } = player.info;
      if (teamIds.includes(player.teamId) || guests.has(userId)) {
        this.sendTeam(player, notes.get(userId) ?? []);
      }
    }
  }

  private sendTeam(player: Player, notes: TeamNote[]): void {
    const team = this.teams.get(player.teamId);
    if (team === undefined) return;
    const now = this.now();
    const { userId } = player.info;
    const here = new Map(
      [...this.players.values()].map((p) => [p.info.userId, p.playerId]),
    );
    const left = (invite: TeamInvite) => Math.max(0, invite.expiresAt - now);
    const invited = mayInvite(this.roleOf(player))
      ? this.invites.ofTeam(team.teamId).slice(0, MAX_SHOWN_INVITED)
      : [];
    this.send(
      [player.sessionId],
      encodeMessage({
        type: "TeamView",
        teamId: team.teamId,
        name: team.name,
        solo: team.solo,
        you: this.teams.memberIdOf(userId),
        members: team.members.map((member) => {
          const playerId = here.get(member.userId);
          return {
            memberId: this.teams.memberIdOf(member.userId),
            name: member.name ?? team.name,
            role: member.role,
            ...(playerId === undefined ? {} : { playerId }),
          };
        }),
        invited: invited.flatMap((invite) => {
          const playerId = here.get(invite.userId);
          return playerId === undefined
            ? []
            : [{ playerId, expiresInMs: left(invite) }];
        }),
        invites: this.invites
          .ofUser(userId)
          .slice(0, MAX_SHOWN_INVITES)
          .map((invite) => ({
            teamId: invite.teamId,
            team: this.teams.get(invite.teamId)?.name ?? invite.from,
            from: invite.from,
            expiresInMs: left(invite),
          })),
        notes,
      }),
    );
  }

  // --- the entity layer (Task 2): every change of entities goes through
  // these, which write it with the batch and tell the region's listeners;
  // tests call them directly ----------------------------------------------

  // the new entity, or null if a cell is taken
  placeEntity(input: PlaceInput): Entity | null {
    const entity = this.entities.place(input, new Date(this.now()));
    if (entity === null) return null;
    this.markEntity(entity.entityId);
    this.tellRegion(entityRegion(entity), { type: "EntityAdded", entity });
    return entity;
  }

  // the removed entity, or null if there was none
  removeEntity(entityId: number): Entity | null {
    const builder = this.entities.builderOf(entityId);
    const entity = this.entities.remove(entityId);
    if (entity === null) return null;
    if (isDeathCrate(entity) && builder !== null) {
      const player = this.playerOf(builder);
      if (player) this.sendMarkers(player); // off their map
    }
    this.markEntity(entityId);
    this.tellRegion(entityRegion(entity), { type: "EntityRemoved", entityId });
    for (const sessionId of this.viewers.of(entityId)) {
      this.closeContainer(sessionId, entityId);
    }
    return entity;
  }

  // replaces an entity of the same id (configuration, team, place); false
  // if there is none or the new cells are taken
  updateEntity(entity: Entity): boolean {
    const old = this.entities.replace(entity);
    if (old === null) return false;
    this.markEntity(entity.entityId);
    const before = entityRegion(old);
    const after = entityRegion(entity);
    if (before === after) {
      this.tellRegion(after, { type: "EntityUpdated", entity });
    } else {
      this.tellRegion(before, {
        type: "EntityRemoved",
        entityId: entity.entityId,
      });
      this.tellRegion(after, { type: "EntityAdded", entity });
    }
    return true;
  }

  // marks a generated object harvested, writes it and tells its region's
  // listeners (#20)
  harvestObject(objectId: string): boolean {
    if (!this.entities.harvest(objectId, new Date(this.now()))) return false;
    this.objectChanged(objectId, true);
    return true;
  }

  // writes what the batch still holds (new teams, progress, changed
  // inventories) at once, as on unload
  flush(): void {
    this.batch.flush(this.now(), true);
  }

  // one tick: due returns to the spawn, health, records changed for 30 s,
  // the batch once due, waiting region snapshots, and PlayerStates every
  // second tick. Each session's PlayerStates lists the other players
  // standing in the regions it subscribed to (Task 2), with what each
  // holds (Task 10).
  step(): void {
    this.ticks = (this.ticks + 1) >>> 0; // u32 on the wire
    const now = this.now();
    for (const player of this.players.values()) {
      if (!player.motion.returnPending) continue;
      const due = player.motion.returnIfDue(now, this.spawnPose());
      if (due === null) continue;
      this.send([player.sessionId], encodeMessage(due.correction));
      this.answer(player.sessionId, due.requestId, "ok");
    }
    for (const player of this.players.values()) {
      this.advanceHealth(player, now);
    }
    for (const player of this.players.values()) {
      if (!player.changed || now - player.savedAt < SAVE_INTERVAL_MS) continue;
      player.changed = false;
      player.savedAt = now;
      this.save(this.recordOf(player));
    }
    for (const player of this.players.values()) {
      if (player.gathering !== null) this.advanceGathering(player, now);
    }
    this.growSaplings(now);
    this.endInvites();
    // who walked away from a container closes it
    for (const [sessionId, entityId] of this.viewers.entries()) {
      const player = this.players.get(sessionId);
      const entity = this.entities.get(entityId);
      if (!player || !entity) continue;
      if (!containerInReach(entity, this.eyeOf(player))) {
        this.closeContainer(sessionId, entityId);
      }
    }
    this.batch.flush(now);
    for (const player of this.players.values()) this.sendSnapshots(player);

    if (this.ticks % TICKS_PER_STATES !== 0 || this.players.size === 0) return;
    const states: { sessionId: number; region: number; entry: PlayerState }[] =
      [];
    for (const player of this.players.values()) {
      const { sessionId, playerId, motion } = player;
      if (player.dead !== null) continue;
      states.push({
        sessionId,
        region: regionOfCell({
          x: Math.floor(motion.x / UNIT),
          z: Math.floor(motion.z / UNIT),
        }),
        entry: {
          playerId,
          flags: motion.flags,
          x: motion.x,
          y: motion.y,
          z: motion.z,
          yaw: motion.yaw,
          held: this.heldItem(player),
        },
      });
    }
    for (const sessionId of this.players.keys()) {
      const entries = states
        .filter(
          (state) =>
            state.sessionId !== sessionId &&
            this.regions.wants(sessionId, state.region),
        )
        .map((state) => state.entry);
      this.send(
        [sessionId],
        encodeMessage({ type: "PlayerStates", tick: this.ticks, entries }),
      );
    }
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
    code: ReasonCode,
    data?: { [key: string]: JsonValue },
  ): void {
    this.send(
      [sessionId],
      encodeMessage({
        type: "Result",
        requestId,
        code,
        ...(data === undefined ? {} : { data }),
      }),
    );
  }

  private answerData(
    sessionId: number,
    requestId: number,
    data: { [key: string]: JsonValue },
  ): void {
    this.answer(sessionId, requestId, "ok", data);
  }

  private mayUseDevCommands(info: PlayerInfo): boolean {
    return this.devCommands && info.platformAdmin;
  }

  // the items the player holds count as obtained by their team (#74);
  // something new goes to the team's players here, but quiet
  private recordObtained(player: Player, quiet?: Player): void {
    if (
      !this.teams.recordObtained(
        player.teamId,
        heldItems(player.held.inventory),
      )
    ) {
      return;
    }
    this.markProgress(player.teamId);
    const sessions = [...this.players.values()]
      .filter((other) => other.teamId === player.teamId && other !== quiet)
      .map((other) => other.sessionId);
    if (sessions.length > 0) {
      this.send(
        sessions,
        encodeMessage(this.teams.unlocksMessage(player.teamId)),
      );
    }
  }

  // after the server changed the inventory: the view, the unlocks, the
  // record
  private inventoryChanged(player: Player): void {
    this.send([player.sessionId], encodeMessage(inventoryView(player.held)));
    this.recordObtained(player);
    this.markPlayer(player);
  }

  // --- health (Task 8) -------------------------------------------------------

  // the hazard zone the player is in, if any, and what their suit does
  // against it; platform admins fly through unharmed
  private hazardOf({ motion, info, held, teamId }: Player): {
    zone: HazardZone | null;
    suit: SuitState;
  } {
    const flying =
      info.platformAdmin && (motion.flags & MOVE_FLAGS.flying) !== 0;
    const [x, y, z] = [motion.x, motion.y, motion.z].map((v) =>
      Math.floor(v / UNIT),
    );
    const zone = flying ? null : this.terrain.hazardZone(x, y, z);
    if (zone === null) return { zone, suit: "none" };
    const worn = held.inventory.suit?.item ?? null;
    return { zone, suit: suitAgainst(zone, worn, this.teams.tierOf(teamId)) };
  }

  // one tick of a player's health: a dead one comes back once it is time, a
  // living one is hurt by a hazard zone, regenerates or heals
  private advanceHealth(player: Player, now: number): void {
    if (player.dead !== null) {
      if (now - player.dead.at >= RESPAWN_MS) this.respawn(player, now);
      return;
    }
    const { zone, suit } = this.hazardOf(player);
    const hurting = zone !== null && suit !== "protects";
    const before = player.vitals;
    player.vitals = passTime(before, player.vitalsAt, now, hurting);
    player.vitalsAt = now;
    if (player.vitals.units !== before.units) player.changed = true;
    if (player.vitals.units === 0) {
      this.die(player, zone);
      return;
    }
    this.showHealth(player, hurting ? zone : null);
    this.advanceUse(player, now);
  }

  private damage(player: Player, units: number, cause: HealthCause): void {
    if (units === 0) return;
    player.vitals = hurt(player.vitals, units, this.now());
    if (player.vitals.units === 0) this.die(player, cause);
    else {
      this.markPlayer(player);
      this.showHealth(player, cause);
    }
  }

  // Health to the player if what it shows changed, with what changed it
  private showHealth(player: Player, cause: HealthCause | null): void {
    const { dead, vitals } = player;
    const shown = {
      health: shownHealth(vitals),
      ...(dead === null
        ? this.hazardOf(player)
        : { zone: null, suit: "none" as const }),
    };
    const key = JSON.stringify(shown);
    if (key === player.shown) return;
    player.shown = key;
    const respawnMs = RESPAWN_MS - (this.now() - (dead?.at ?? 0));
    this.send(
      [player.sessionId],
      encodeMessage({
        type: "Health",
        ...shown,
        cause,
        dead: dead && { respawnMs, crate: dead.crate },
      }),
    );
  }

  // the item is used up once the second is over, if it is still in hand
  private advanceUse(player: Player, now: number): void {
    const { using, held } = player;
    if (using === null) return;
    const stack = held.inventory.slots[held.selected];
    if (stack?.item !== using.item) {
      this.stopUsing(player);
      return;
    }
    if (now - using.startedAt < USE_MS) return;
    player.using = null;
    const tier = this.teams.tierOf(player.teamId);
    const refused = useRefusal(using.item, tier, player.vitals);
    if (refused === null) {
      stack.count--;
      if (stack.count === 0) held.inventory.slots[held.selected] = null;
      player.vitals = healed(player.vitals, using.item);
      this.inventoryChanged(player);
      this.showHealth(player, "heal");
    }
    this.answer(player.sessionId, using.requestId, refused ?? "ok");
  }

  private stopUsing(player: Player): void {
    if (player.using === null) return;
    this.answer(player.sessionId, player.using.requestId, "use.stopped");
    player.using = null;
  }

  // ends what the player was doing; the way back starts at once (#246)
  private die(player: Player, cause: HealthCause | null): void {
    const { sessionId, motion } = player;
    this.endGathering(player, "player.dead");
    this.stopUsing(player);
    const returning = motion.cancelReturn();
    if (returning !== null) {
      this.answer(sessionId, returning, "player.dead");
    }
    const open = this.viewers.entries().find(([id]) => id === sessionId);
    if (open !== undefined) this.closeContainer(...open);
    const crate =
      this.itemsOnDeath === "deathCrate" && this.leaveDeathCrate(player);
    player.dead = { at: this.now(), crate };
    this.markPlayer(player);
    this.showHealth(player, cause);
  }

  // what the player had beyond the hotbar goes into a crate where they died
  // (#146), whatever the building limits say; false if there was nothing, or
  // no place for it: then they keep it
  private leaveDeathCrate(player: Player): boolean {
    const { x, y, z } = player.motion;
    const spot = planDeathCrate({
      physics: this.physics,
      entities: this.entities.set,
      feet: { x, y, z },
    });
    const after = cloneInventory(player.held.inventory);
    const slots = takeCarried(after);
    if (slots.length === 0 || spot === null) return false;
    const crate = this.placeEntity({
      kind: DEATH_CRATE_KIND,
      cell: spot.cell,
      rotation: 0,
      teamId: player.teamId,
      builder: player.info.userId,
      config: { rise: spot.rise },
      slots,
    });
    if (crate === null) return false;
    player.held.inventory = after;
    this.inventoryChanged(player);
    this.sendMarkers(player);
    return true;
  }

  // back at the spawn with full health; Stage 4 brings the engine link
  private respawn(player: Player, now: number): void {
    const pose = this.spawnPose();
    player.dead = null;
    player.vitals = vitalsOf(MAX_HEALTH, now);
    player.vitalsAt = now;
    const correction = player.motion.moveTo(now, pose);
    player.explored.reveal(pose.x, pose.z);
    this.markPlayer(player);
    this.send([player.sessionId], encodeMessage(correction));
    this.showHealth(player, null);
  }

  // the spawn, or beside it while something built there is in the way
  private spawnPose(): Pose {
    const { spawn } = this.terrain;
    return { ...spawn, ...standingSpot(this.physics, spawn) };
  }

  // --- gathering (Task 3) ----------------------------------------------------

  private eyeOf(player: Player): Point {
    const { x, y, z, flags } = player.motion;
    return eyeOf(x, y, z, (flags & MOVE_FLAGS.crouched) !== 0);
  }

  private heldItem(player: Player): ItemId | null {
    const { inventory, selected } = player.held;
    return inventory.slots[selected]?.item ?? null;
  }

  // adds every amount, or nothing if they do not all fit
  private give(player: Player, amounts: readonly ItemAmount[]): boolean {
    if (!fits(player.held.inventory, amounts)) return false;
    for (const { item, count } of amounts) {
      addItems(player.held.inventory, item, count);
    }
    return true;
  }

  // a loose stone or branch into the inventory (#13)
  private pickUp(player: Player, objectId: string): ReasonCode {
    const found = findTarget(
      this.terrain,
      this.entities,
      objectId,
      this.eyeOf(player),
      this.builderOf(player),
    );
    if (typeof found === "string") return found;
    const amount = found.kind === "object" ? pickUpYield(found.object) : null;
    if (amount === null) return "gather.notFound";
    if (!this.give(player, [amount])) return "inventory.full";
    this.harvestObject(objectId);
    this.inventoryChanged(player);
    return "ok";
  }

  // the held progress: checks the target, reach and tool, then completes
  // every step that is due. What a step yields beyond the inventory's room
  // drops into a pile at the player's feet, and gathering stops (#240);
  // where no pile can lie, the step is lost.
  private advanceGathering(player: Player, now: number): void {
    const gathering = player.gathering;
    if (gathering === null) return;
    const found = findTarget(
      this.terrain,
      this.entities,
      gathering.id,
      this.eyeOf(player),
      this.builderOf(player),
    );
    if (typeof found === "string") {
      this.endGathering(player, found);
      return;
    }
    const plan = gatherPlan(
      found,
      this.heldItem(player),
      this.teams.tierOf(player.teamId),
    );
    if (typeof plan === "string") {
      this.endGathering(player, plan);
      return;
    }
    gathering.plan = plan;
    let changed = false;
    let done = false;
    while (!done && now - gathering.stepStartedAt >= plan.stepMs) {
      const inventory = cloneInventory(player.held.inventory);
      const rest = addAll(inventory, plan.yields);
      const dropped = rest.length > 0 ? this.dropItems(player, rest) : "ok";
      if (dropped !== "ok") {
        if (changed) this.inventoryChanged(player);
        this.endGathering(player, dropped);
        return;
      }
      player.held.inventory = inventory;
      changed = true;
      gathering.stepStartedAt += plan.stepMs;
      done = this.completeStep(gathering);
      if (rest.length > 0) {
        this.inventoryChanged(player);
        this.endGathering(player, "inventory.full");
        return;
      }
    }
    if (!changed) return;
    this.inventoryChanged(player);
    if (done) this.endGathering(player, "ok");
    else this.sendProgress(player, gathering, true, "ok");
  }

  // a step's mark on the target; true once the target is used up
  private completeStep(gathering: Gathering): boolean {
    const { target, plan, id } = gathering;
    if (target.kind === "deposit" || plan.total === null) return false;
    if (target.kind === "planted") {
      this.removeEntity(target.entity.entityId);
      return true;
    }
    if (plan.action === "fell") return this.harvestObject(id) || true;
    const emptied = this.entities.mine(id, plan.total, new Date(this.now()));
    this.objectChanged(id, emptied);
    return emptied;
  }

  // ends the player's gathering, if any, and tells them why
  private endGathering(player: Player, code: ReasonCode): void {
    const gathering = player.gathering;
    if (gathering === null) return;
    player.gathering = null;
    this.sendProgress(player, gathering, false, code);
  }

  private sendProgress(
    player: Player,
    gathering: Gathering,
    working: boolean,
    code: ReasonCode,
  ): void {
    const { stepMs } = gathering.plan;
    const elapsed = Math.max(0, this.now() - gathering.stepStartedAt);
    this.send(
      [player.sessionId],
      encodeMessage({
        type: "GatherProgress",
        target: gathering.id,
        working,
        stepMs,
        elapsedMs: Math.min(elapsed, stepMs),
        remaining: remainingSteps(gathering, this.entities),
        code,
      }),
    );
  }

  // writes a changed object with the batch; a harvested one goes to its
  // region's listeners
  private objectChanged(objectId: string, harvested: boolean): void {
    this.batch.mark(
      `object\n${objectId}`,
      () => {
        const record = this.entities.objectRecord(objectId);
        if (record !== null) this.saveWorldObject(record);
      },
      this.now(),
    );
    const parts = parseObjectId(objectId);
    if (harvested && parts !== null) {
      this.tellRegion(regionKey(parts.rx, parts.rz), {
        type: "ObjectHarvested",
        objectId,
      });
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

  // writes the teams that changed, and their progress; returns their ids
  private markTeams(): number[] {
    const changed = this.teams.takeChanged();
    for (const teamId of changed) {
      this.markTeam(teamId);
      this.markProgress(teamId);
    }
    return changed;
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

  // the region's waiting snapshots, paced (Regions.drain)
  private sendSnapshots(player: Player): void {
    this.regions.drain(player.sessionId, (key) => {
      let bytes = 0;
      for (const message of this.entities.snapshot(key)) {
        const frame = encodeMessage(message);
        bytes += frame.length; // before send hands the buffer on
        this.send([player.sessionId], frame);
      }
      return bytes;
    });
  }

  // a change of a region to the sessions that have its snapshot
  private tellRegion(key: number, message: Message): void {
    const sessions = this.regions.listenersOf(key);
    if (sessions.length > 0) this.send(sessions, encodeMessage(message));
  }

  // an entity's record, written with the batch: stored, or deleted once
  // it is gone
  private markEntity(entityId: number): void {
    this.batch.mark(
      `entity\n${entityId}`,
      () => {
        const record = this.entities.record(entityId);
        if (record !== null) this.saveEntity(record);
        else this.deleteEntity(this.worldId, entityId);
      },
      this.now(),
    );
  }

  // the player's markers and the death crates they have not emptied (#146)
  private sendMarkers({ sessionId, info, markers }: Player): void {
    const crates: MapCrate[] = [];
    for (const entity of this.entities.set.values()) {
      const { entityId, cell } = entity;
      if (!isDeathCrate(entity)) continue;
      if (this.entities.builderOf(entityId) !== info.userId) continue;
      const middle = (metre: number) => metre * UNIT + UNIT / 2;
      crates.push({ entityId, x: middle(cell.x), z: middle(cell.z) });
    }
    crates.sort((a, b) => b.entityId - a.entityId); // the newest first
    this.send(
      [sessionId],
      encodeMessage({
        type: "MapMarkers",
        markers,
        ...(crates.length === 0
          ? {}
          : { crates: crates.slice(0, MAX_SHOWN_CRATES) }),
      }),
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
      health: shownHealth(player.vitals),
      updatedAt: new Date(this.now()),
    };
  }

  // the stored pose if it is still inside the world and not in rock; who
  // left while dead is back at the spawn
  private startPose(stored: PlayerRecord | null): Pose {
    const spawn = this.spawnPose();
    if (stored === null || stored.health === 0) return spawn;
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

// the HP a player enters with: full on a first visit, after dying (#246), or
// if the record's cannot be read
function storedHealth(stored: PlayerRecord | null): number {
  const health = stored?.health ?? MAX_HEALTH;
  return Number.isInteger(health) && health > 0 && health <= MAX_HEALTH
    ? health
    : MAX_HEALTH;
}

// the batch's key for a player's record; user ids never contain a line
// break, so it cannot meet a team's key
function playerKey(player: Player): string {
  return `player\n${player.info.userId}`;
}
