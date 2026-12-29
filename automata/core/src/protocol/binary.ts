// Binary messages: the frequent, in-world traffic (#166). Fields are
// little-endian; positions are i32 in 1/256 m, yaw is u16 (a full turn is
// 65 536); strings are a u8 byte length followed by UTF-8.

import {
  ITEM_IDS,
  type ItemId,
  isItemId,
  isSuit,
  stackSize,
} from "../catalog/items";
import { BUILDING_IDS } from "../catalog/shapes";
import { OBJECT_KINDS, objectId, parseObjectId } from "../gen/objects";
import { type Entity, entityProblem } from "../grid/entities";
import { HOTBAR_SLOTS, SUIT_SLOT } from "../items/inventory";
import {
  CONTAINER_ACCESS,
  type ContainerAccess,
  isContainerAccess,
} from "../rules/containers";
import { DEPOSIT_TARGET, parseTargetId, targetId } from "../rules/gathering";
import {
  MAX_HEALTH,
  RESPAWN_MS,
  SUIT_STATES,
  type SuitState,
} from "../rules/health";
import { parsePlantedId, plantedId } from "../rules/saplings";
import type { HazardZone } from "../terrain/zones";
import { decodeUtf8, encodeUtf8 } from "../util/utf8";
import { DAY_CYCLE_MS } from "../world/dayCycle";
import { EXPLORED_TILE_BYTES, type ExploredTile } from "../world/explored";
import { type WorldSettings, isWorldSettings } from "../world/settings";
import { REASON_CODES, type ReasonCode, isReasonCode } from "./codes";
import {
  I32_MAX,
  I32_MIN,
  U16_MAX,
  U32_MAX,
  U8_MAX,
  isId,
  isName,
} from "./fields";
import {
  MAX_FRAME_BYTES,
  ProtocolError,
  Tag,
  encodeFrame,
  messageTypeOf,
} from "./framing";

// server → client, once the player is in a world: the world's generation
// settings and generator version, so the client generates the same terrain
// (spec section 9, B5), the time of day (#100), where the player stands,
// their team (#29) and whether they may use the development commands
// (platform admins on a server with AUTOMATA_DEV_COMMANDS, #227)
export interface Welcome {
  type: "Welcome";
  protocolVersion: number;
  worldId: string;
  playerId: number;
  tick: number;
  settings: WorldSettings;
  generatorVersion: number;
  dayTimeMs: number; // into the day cycle when sent (#102)
  x: number; // the player's feet, 1/256 m
  y: number;
  z: number;
  yaw: number;
  teamId: number; // u32, per world
  devCommands: boolean;
}

// Welcome flags (u8)
const WELCOME_FLAGS = { devCommands: 1 } as const;

// Move and PlayerState flags (u8)
export const MOVE_FLAGS = {
  crouched: 1, // #208: the body is 1.2 m tall
  flying: 2, // #212: platform admins only; others' flag is ignored
} as const;
const ALL_MOVE_FLAGS = MOVE_FLAGS.crouched | MOVE_FLAGS.flying;

// client → server, 20 Hz while moving: the predicted feet (spec section
// 11). seq lets the server's corrections refer to a move; correction
// echoes the last PositionCorrection the client received, so the server
// drops moves sent before it (no second correction).
export interface Move {
  type: "Move";
  seq: number;
  correction: number; // u8
  flags: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface PlayerState {
  playerId: number;
  flags: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  // the item in hand, which others see (Stage 3 Task 10); on the wire one
  // byte: 0 for none, else the item's index in ITEM_IDS plus 1
  held: ItemId | null;
}

// server → client, 10 Hz
export interface PlayerStates {
  type: "PlayerStates";
  tick: number;
  entries: PlayerState[];
}

// server → client; only the display name, never the username (#108)
export interface PlayerJoined {
  type: "PlayerJoined";
  playerId: number;
  displayName: string;
}

export interface PlayerLeft {
  type: "PlayerLeft";
  playerId: number;
}

// server → client: the move seq was refused (or the player was moved, as
// by ReturnToSpawn); the client continues from here, at rest, and echoes
// correction in its next moves
export interface PositionCorrection {
  type: "PositionCorrection";
  seq: number;
  correction: number; // u8
  x: number;
  y: number;
  z: number;
}

// server → client after Welcome (Task 7a): the player's explored area in
// this world, split over as many frames as it needs (splitExploredTiles);
// the client merges the tiles
export interface ExploredTiles {
  type: "ExploredTiles";
  tiles: ExploredTile[];
}

const EXPLORED_TILE_WIRE_BYTES = 2 + 2 + EXPLORED_TILE_BYTES;

// tiles per ExploredTiles frame: tag, u16 count, then the tiles
export const MAX_EXPLORED_TILES_PER_FRAME = Math.floor(
  (MAX_FRAME_BYTES - 1 - 2) / EXPLORED_TILE_WIRE_BYTES,
);

// one message per frame-full of tiles, none for no tiles; the bits are
// copied, so the area may change while the messages are sent
export function splitExploredTiles(tiles: ExploredTile[]): ExploredTiles[] {
  const messages: ExploredTiles[] = [];
  for (let i = 0; i < tiles.length; i += MAX_EXPLORED_TILES_PER_FRAME) {
    messages.push({
      type: "ExploredTiles",
      tiles: tiles
        .slice(i, i + MAX_EXPLORED_TILES_PER_FRAME)
        .map((tile) => ({ tx: tile.tx, tz: tile.tz, bits: tile.bits.slice() })),
    });
  }
  return messages;
}

// one slot of InventoryView: 0-39, or SUIT_SLOT
export interface InventorySlot {
  slot: number;
  item: ItemId;
  count: number;
}

// server → client after Welcome and after each change of the player's
// inventory (Stage 3 Task 1): the slots that hold something, in slot
// order, and the selected hotbar slot. Items go as their index in the
// catalogue's ITEM_IDS (u16).
export interface InventoryView {
  type: "InventoryView";
  selected: number; // 0-7
  slots: InventorySlot[];
}

const INVENTORY_SLOT_BYTES = 1 + 2 + 2;

// the slots in order, each once, stacks within their item's size, and
// only suits in the suit slot
function checkInventoryView(view: InventoryView): void {
  if (
    !Number.isInteger(view.selected) ||
    view.selected < 0 ||
    view.selected >= HOTBAR_SLOTS
  ) {
    throw new ProtocolError("InventoryView.selected out of range");
  }
  let last = -1;
  for (const { slot, item, count } of view.slots) {
    if (!Number.isInteger(slot) || slot <= last || slot > SUIT_SLOT) {
      throw new ProtocolError("InventoryView slots out of order or range");
    }
    last = slot;
    if (!isItemId(item)) {
      throw new ProtocolError("InventoryView has an unknown item");
    }
    if (!Number.isInteger(count) || count < 1 || count > stackSize(item)) {
      throw new ProtocolError(`InventoryView: ${count} ${item} in one slot`);
    }
    if (slot === SUIT_SLOT && !isSuit(item)) {
      throw new ProtocolError("InventoryView: no suit in the suit slot");
    }
  }
}

// --- regions and entities (Stage 3 Task 2) -----------------------------------

// a region by its coordinates (grid/cells.ts, 64 m squares)
export interface RegionCoords {
  rx: number;
  rz: number;
}

// the most regions one SubscribeRegions names: those within
// SUBSCRIPTION_DISTANCE, with room to spare
export const MAX_SUBSCRIBED_REGIONS = 1024;

// client → server whenever the set changes: every region the client wants
// the entities, harvested objects and players of, within
// SUBSCRIPTION_DISTANCE of the player (grid/cells.ts). The server sends a
// RegionSnapshot for each region new to the set, nearest first, then the
// region's changes; a region left out gets nothing more.
export interface SubscribeRegions {
  type: "SubscribeRegions";
  regions: RegionCoords[];
}

// server → client: what a subscribed region holds, split over parts under
// 64 KiB (splitRegionSnapshot). Part 0 replaces what the client knew of
// the region, the others add to it; all parts follow each other. Harvested
// objects are the generated objects of this generation region that no
// longer stand (#20, #205). Piles, crates and planted trees are entities.
export interface RegionSnapshot {
  type: "RegionSnapshot";
  rx: number;
  rz: number;
  part: number;
  parts: number;
  entities: Entity[];
  harvested: string[]; // object ids
}

// server → client: an entity placed in a subscribed region
export interface EntityAdded {
  type: "EntityAdded";
  entity: Entity;
}

// server → client: an entity of a subscribed region removed
export interface EntityRemoved {
  type: "EntityRemoved";
  entityId: number;
}

// server → client: an entity of a subscribed region changed (its
// configuration or team); the whole entity, replacing the old one
export interface EntityUpdated {
  type: "EntityUpdated";
  entity: Entity;
}

// the most bytes of an entity's configuration (its JSON)
export const MAX_CONFIG_BYTES = 1024;
const ENTITY_FIXED_BYTES = 4 + 1 + 4 + 2 + 4 + 1 + 1 + 4 + 2;
const HARVESTED_BYTES = 1 + 2;
const SNAPSHOT_HEADER_BYTES = 2 + 2 + 1 + 1 + 2 + 2;

// an empty configuration goes as no bytes
function configBytes(entity: Entity): Uint8Array {
  return Object.keys(entity.config).length === 0
    ? new Uint8Array(0)
    : encodeUtf8(JSON.stringify(entity.config));
}

function checkEntity(type: BinaryMessage["type"], entity: Entity): void {
  const problem = entityProblem(entity);
  if (problem !== null) {
    throw new ProtocolError(`${type}: invalid entity (${problem})`);
  }
}

// an entity's bytes on the wire
export function entityWireBytes(entity: Entity): number {
  return ENTITY_FIXED_BYTES + configBytes(entity).length;
}

// one message per frame-full of the region's entities and harvested
// objects; always at least one, so an empty region is sent too
export function splitRegionSnapshot(
  rx: number,
  rz: number,
  entities: readonly Entity[],
  harvested: readonly string[],
): RegionSnapshot[] {
  const budget = MAX_FRAME_BYTES - 1 - SNAPSHOT_HEADER_BYTES;
  const parts: { entities: Entity[]; harvested: string[] }[] = [];
  let current = { entities: [] as Entity[], harvested: [] as string[] };
  let used = 0;
  const room = (bytes: number) => {
    if (used + bytes > budget) {
      parts.push(current);
      current = { entities: [], harvested: [] };
      used = 0;
    }
    used += bytes;
  };
  for (const entity of entities) {
    room(entityWireBytes(entity));
    current.entities.push(entity);
  }
  for (const id of harvested) {
    room(HARVESTED_BYTES);
    current.harvested.push(id);
  }
  parts.push(current);
  if (parts.length > U8_MAX) {
    throw new ProtocolError(`region ${rx},${rz} needs ${parts.length} parts`);
  }
  return parts.map((part, index) => ({
    type: "RegionSnapshot",
    rx,
    rz,
    part: index,
    parts: parts.length,
    ...part,
  }));
}

// --- gathering (Stage 3 Task 3) -----------------------------------------------

// server → client, to the player holding the button on a target: sent
// when gathering starts, after each item, and when it stops. The client
// runs the bar from elapsedMs on. Felling a tree is one step of 6 s.
export interface GatherProgress {
  type: "GatherProgress";
  // an object, deposit or planted tree's id (rules/gathering.ts)
  target: string;
  working: boolean;
  stepMs: number; // the current step: one item, or the whole felling
  elapsedMs: number; // into the step when sent
  remaining: number | null; // steps the target still holds; null: endless
  code: ReasonCode; // why it stopped; ok while working and when done
}

// server → client: a generated object of a region the client has the
// snapshot of is gone for good (#20), as picked up, felled or mined out
export interface ObjectHarvested {
  type: "ObjectHarvested";
  objectId: string;
}

// one slot of a container that holds something
export interface ContainerSlot {
  slot: number;
  item: ItemId;
  count: number;
}

// server → client, to a player with the container open (Container{open}),
// then after every change until they close it or the server does: the
// container is gone, out of reach, or no longer theirs to open. rights are
// the player's own (rules/containers.ts). Only here do its items leave the
// server; its entity's configuration goes to everyone.
export interface ContainerView {
  type: "ContainerView";
  entityId: number;
  open: boolean; // false: closed by the server, with no slots
  take: boolean;
  put: boolean;
  configure: boolean;
  access: ContainerAccess;
  owner: string | null; // of a private container: their display name (#32)
  size: number; // slots
  slots: ContainerSlot[]; // in slot order
}

const CONTAINER_FLAGS = { open: 1, take: 2, put: 4, configure: 8 } as const;
const CONTAINER_SLOT_BYTES = 2 + 2 + 2;

function checkContainerView(view: ContainerView): void {
  let last = -1;
  for (const { slot, item, count } of view.slots) {
    if (!Number.isInteger(slot) || slot <= last || slot >= view.size) {
      throw new ProtocolError("ContainerView slots out of order or range");
    }
    last = slot;
    if (!isItemId(item)) {
      throw new ProtocolError("ContainerView has an unknown item");
    }
    if (!Number.isInteger(count) || count < 1 || count > stackSize(item)) {
      throw new ProtocolError(`ContainerView: ${count} ${item} in one slot`);
    }
  }
}

// what changed the player's health last, for the hurt and heal sounds
// (#147) and the death screen
export const HEALTH_CAUSES = ["fall", "heat", "cold", "heal"] as const;

export type HealthCause = (typeof HEALTH_CAUSES)[number];

// server → client, to the player themselves (Stage 3 Task 8, #147): after
// Welcome and whenever the whole HP, the hazard zone or the suit against it
// change, on death and on coming back
export interface Health {
  type: "Health";
  health: number; // 0-100 HP, rounded up; 0 only while dead
  zone: HazardZone | null; // the hazard zone the player is in
  suit: SuitState; // what the worn suit does against it; none outside
  cause: HealthCause | null; // null: regeneration, or not health at all
  // while dead: the time left until the player is back at the spawn, and
  // whether a death crate holds what they had beyond the hotbar (#146)
  dead: { respawnMs: number; crate: boolean } | null;
}

const ZONES: readonly (HazardZone | null)[] = [null, "heat", "cold"];
const CAUSES: readonly (HealthCause | null)[] = [null, ...HEALTH_CAUSES];
const DEAD_FLAGS = { dead: 1, crate: 2 } as const;

function checkHealth({ health, zone, suit, dead }: Health): void {
  if (!Number.isInteger(health) || health < 0 || health > MAX_HEALTH) {
    throw new ProtocolError(`Health.health out of range: ${health}`);
  }
  if ((health === 0) !== (dead !== null)) {
    throw new ProtocolError("Health: dead at 0 HP and only then");
  }
  if (dead !== null && (dead.respawnMs < 0 || dead.respawnMs > RESPAWN_MS)) {
    throw new ProtocolError("Health.respawnMs out of range");
  }
  if (zone === null && suit !== "none") {
    throw new ProtocolError("Health.suit without a hazard zone");
  }
}

// server → client, to the team of whoever pinged, them too (Stage 3 Task 9,
// #107): a spot to look at, shown for PING_SHOWN_MS (world/chat.ts)
export interface Ping {
  type: "Ping";
  playerId: number; // who pinged
  x: number; // 1/256 m
  y: number;
  z: number;
}

const ENDLESS = 0xffff; // GatherProgress.remaining of a deposit
// GatherProgress's target kind for a planted tree, whose entity id takes
// the place of region and index
const PLANTED_TARGET = DEPOSIT_TARGET + 1;
const GATHER_PROGRESS_BYTES = 1 + 1 + 2 + 2 + 2 + 2 + 2 + 2 + 1;

export type BinaryMessage =
  | Health
  | Ping
  | ContainerView
  | GatherProgress
  | ObjectHarvested
  | SubscribeRegions
  | RegionSnapshot
  | EntityAdded
  | EntityRemoved
  | EntityUpdated
  | InventoryView
  | ExploredTiles
  | Welcome
  | Move
  | PlayerStates
  | PlayerJoined
  | PlayerLeft
  | PositionCorrection;

const PLAYER_STATE_BYTES = 4 + 1 + 4 + 4 + 4 + 2 + 1;

function heldToWire(item: ItemId | null): number {
  if (item === null) return 0;
  if (!isItemId(item)) {
    throw new ProtocolError("PlayerStates has an unknown item in hand");
  }
  return ITEM_IDS.indexOf(item) + 1;
}

function heldFromWire(value: number): ItemId | null {
  if (value > ITEM_IDS.length) {
    throw new ProtocolError(`PlayerStates: unknown item in hand ${value}`);
  }
  return value === 0 ? null : ITEM_IDS[value - 1];
}

function checkFlags(type: BinaryMessage["type"], flags: number): void {
  if ((flags & ~ALL_MOVE_FLAGS) !== 0) {
    throw new ProtocolError(`${type}.flags has unknown bits: ${flags}`);
  }
}

class Writer {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private offset = 0;

  constructor(
    private readonly type: BinaryMessage["type"],
    size: number,
  ) {
    this.bytes = new Uint8Array(size);
    this.view = new DataView(this.bytes.buffer);
  }

  // not isInteger: as a type guard it would narrow a failing number to never
  private check(field: string, value: number, min: number, max: number) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new ProtocolError(`${this.type}.${field} out of range: ${value}`);
    }
  }

  u8(field: string, value: number): this {
    this.check(field, value, 0, U8_MAX);
    this.view.setUint8(this.offset, value);
    this.offset += 1;
    return this;
  }

  u16(field: string, value: number): this {
    this.check(field, value, 0, U16_MAX);
    this.view.setUint16(this.offset, value, true);
    this.offset += 2;
    return this;
  }

  u32(field: string, value: number): this {
    this.check(field, value, 0, U32_MAX);
    this.view.setUint32(this.offset, value, true);
    this.offset += 4;
    return this;
  }

  i32(field: string, value: number): this {
    this.check(field, value, I32_MIN, I32_MAX);
    this.view.setInt32(this.offset, value, true);
    this.offset += 4;
    return this;
  }

  i16(field: string, value: number): this {
    this.check(field, value, -0x8000, 0x7fff);
    this.view.setInt16(this.offset, value, true);
    this.offset += 2;
    return this;
  }

  // a fixed number of raw bytes
  raw(field: string, value: Uint8Array, length: number): this {
    if (value.length !== length) {
      throw new ProtocolError(`${this.type}.${field} is not ${length} bytes`);
    }
    this.bytes.set(value, this.offset);
    this.offset += length;
    return this;
  }

  // an entity, checked by the caller (checkEntity)
  entity(entity: Entity): this {
    const config = configBytes(entity);
    if (config.length > MAX_CONFIG_BYTES) {
      throw new ProtocolError(`${this.type}: configuration too large`);
    }
    this.u32("entityId", entity.entityId)
      .u8("kind", BUILDING_IDS.indexOf(entity.kind))
      .i32("x", entity.cell.x)
      .i16("y", entity.cell.y)
      .i32("z", entity.cell.z)
      .u8("rotation", entity.rotation)
      .u8("height", entity.height)
      .u32("teamId", entity.teamId)
      .u16("config.length", config.length);
    this.bytes.set(config, this.offset);
    this.offset += config.length;
    return this;
  }

  // a string already encoded with encodeUtf8
  str8(field: string, encoded: Uint8Array): this {
    this.u8(`${field}.length`, encoded.length);
    this.bytes.set(encoded, this.offset);
    this.offset += encoded.length;
    return this;
  }

  frame(): Uint8Array {
    return encodeFrame(Tag[this.type], this.bytes);
  }
}

class Reader {
  private readonly view: DataView;
  private offset = 0;

  constructor(
    private readonly type: BinaryMessage["type"],
    private readonly bytes: Uint8Array,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private take(size: number): number {
    if (this.offset + size > this.bytes.length) {
      throw new ProtocolError(`truncated ${this.type}`);
    }
    const at = this.offset;
    this.offset += size;
    return at;
  }

  u8(): number {
    return this.view.getUint8(this.take(1));
  }

  u16(): number {
    return this.view.getUint16(this.take(2), true);
  }

  u32(): number {
    return this.view.getUint32(this.take(4), true);
  }

  i32(): number {
    return this.view.getInt32(this.take(4), true);
  }

  i16(): number {
    return this.view.getInt16(this.take(2), true);
  }

  // a copy, so the message does not keep the frame alive
  raw(length: number): Uint8Array {
    const at = this.take(length);
    return this.bytes.slice(at, at + length);
  }

  str8(field: string, valid: (value: string) => boolean): string {
    const length = this.u8();
    const at = this.take(length);
    let value: string;
    try {
      value = decodeUtf8(this.bytes.subarray(at, at + length));
    } catch {
      throw new ProtocolError(`invalid UTF-8 in ${this.type}.${field}`);
    }
    if (!valid(value)) {
      throw new ProtocolError(`invalid ${this.type}.${field}`);
    }
    return value;
  }

  entity(): Entity {
    const entityId = this.u32();
    const kindIndex = this.u8();
    if (kindIndex >= BUILDING_IDS.length) {
      throw new ProtocolError(`${this.type}: unknown kind ${kindIndex}`);
    }
    const x = this.i32();
    const y = this.i16();
    const z = this.i32();
    const rotation = this.u8();
    const height = this.u8();
    const teamId = this.u32();
    const length = this.u16();
    if (length > MAX_CONFIG_BYTES) {
      throw new ProtocolError(`${this.type}: configuration too large`);
    }
    const at = this.take(length);
    let config: unknown = {};
    if (length > 0) {
      try {
        config = JSON.parse(decodeUtf8(this.bytes.subarray(at, at + length)));
      } catch {
        throw new ProtocolError(`${this.type}: configuration is no JSON`);
      }
    }
    const entity = {
      entityId,
      kind: BUILDING_IDS[kindIndex],
      cell: { x, y, z },
      rotation,
      height,
      teamId,
      config,
    } as Entity;
    checkEntity(this.type, entity);
    return entity;
  }

  end(): void {
    if (this.offset !== this.bytes.length) {
      throw new ProtocolError(`trailing bytes after ${this.type}`);
    }
  }
}

function encodedString(
  type: BinaryMessage["type"],
  field: string,
  value: string,
  valid: (value: string) => boolean,
): Uint8Array {
  if (!valid(value)) {
    throw new ProtocolError(`invalid ${type}.${field}`);
  }
  return encodeUtf8(value);
}

export function encodeBinary(message: BinaryMessage): Uint8Array {
  switch (message.type) {
    case "Welcome": {
      const worldId = encodedString(
        "Welcome",
        "worldId",
        message.worldId,
        isId,
      );
      const { settings } = message;
      if (!isWorldSettings(settings)) {
        throw new ProtocolError("invalid Welcome.settings");
      }
      if (message.dayTimeMs >= DAY_CYCLE_MS) {
        throw new ProtocolError("Welcome.dayTimeMs out of range");
      }
      return new Writer(
        "Welcome",
        2 + 1 + worldId.length + 4 + 4 + 4 + 5 + 2 + 4 + 12 + 2 + 4 + 1,
      )
        .u16("protocolVersion", message.protocolVersion)
        .str8("worldId", worldId)
        .u32("playerId", message.playerId)
        .u32("tick", message.tick)
        .u32("settings.seed", settings.seed)
        .u8("settings.worldSize", settings.worldSize)
        .u8("settings.relief", settings.relief)
        .u8("settings.biomeSize", settings.biomeSize)
        .u8("settings.deposits", settings.deposits)
        .u8("settings.surfaceResources", settings.surfaceResources)
        .u16("generatorVersion", message.generatorVersion)
        .u32("dayTimeMs", message.dayTimeMs)
        .i32("x", message.x)
        .i32("y", message.y)
        .i32("z", message.z)
        .u16("yaw", message.yaw)
        .u32("teamId", message.teamId)
        .u8("flags", message.devCommands ? WELCOME_FLAGS.devCommands : 0)
        .frame();
    }
    case "InventoryView": {
      checkInventoryView(message);
      const writer = new Writer(
        "InventoryView",
        1 + 1 + message.slots.length * INVENTORY_SLOT_BYTES,
      )
        .u8("selected", message.selected)
        .u8("slots.length", message.slots.length);
      for (const { slot, item, count } of message.slots) {
        writer
          .u8("slot", slot)
          .u16("item", ITEM_IDS.indexOf(item))
          .u16("count", count);
      }
      return writer.frame();
    }
    case "Move":
      checkFlags("Move", message.flags);
      return new Writer("Move", 4 + 1 + 1 + 4 + 4 + 4 + 2)
        .u32("seq", message.seq)
        .u8("correction", message.correction)
        .u8("flags", message.flags)
        .i32("x", message.x)
        .i32("y", message.y)
        .i32("z", message.z)
        .u16("yaw", message.yaw)
        .frame();
    case "PlayerStates": {
      const { entries } = message;
      const writer = new Writer(
        "PlayerStates",
        4 + 2 + entries.length * PLAYER_STATE_BYTES,
      )
        .u32("tick", message.tick)
        .u16("entries.length", entries.length);
      for (const entry of entries) {
        checkFlags("PlayerStates", entry.flags);
        writer
          .u32("playerId", entry.playerId)
          .u8("flags", entry.flags)
          .i32("x", entry.x)
          .i32("y", entry.y)
          .i32("z", entry.z)
          .u16("yaw", entry.yaw)
          .u8("held", heldToWire(entry.held));
      }
      return writer.frame();
    }
    case "PlayerJoined": {
      const displayName = encodedString(
        "PlayerJoined",
        "displayName",
        message.displayName,
        isName,
      );
      return new Writer("PlayerJoined", 4 + 1 + displayName.length)
        .u32("playerId", message.playerId)
        .str8("displayName", displayName)
        .frame();
    }
    case "PlayerLeft":
      return new Writer("PlayerLeft", 4)
        .u32("playerId", message.playerId)
        .frame();
    case "ExploredTiles": {
      const { tiles } = message;
      const writer = new Writer(
        "ExploredTiles",
        2 + tiles.length * EXPLORED_TILE_WIRE_BYTES,
      ).u16("tiles.length", tiles.length);
      for (const tile of tiles) {
        writer
          .i16("tx", tile.tx)
          .i16("tz", tile.tz)
          .raw("bits", tile.bits, EXPLORED_TILE_BYTES);
      }
      return writer.frame();
    }
    case "SubscribeRegions": {
      const { regions } = message;
      if (regions.length > MAX_SUBSCRIBED_REGIONS) {
        throw new ProtocolError("SubscribeRegions: too many regions");
      }
      const writer = new Writer("SubscribeRegions", 2 + regions.length * 4).u16(
        "regions.length",
        regions.length,
      );
      for (const { rx, rz } of regions) writer.i16("rx", rx).i16("rz", rz);
      return writer.frame();
    }
    case "RegionSnapshot": {
      const { entities, harvested } = message;
      if (message.part >= message.parts) {
        throw new ProtocolError("RegionSnapshot.part out of range");
      }
      let size = SNAPSHOT_HEADER_BYTES + harvested.length * HARVESTED_BYTES;
      for (const entity of entities) {
        checkEntity("RegionSnapshot", entity);
        size += entityWireBytes(entity);
      }
      const writer = new Writer("RegionSnapshot", size)
        .i16("rx", message.rx)
        .i16("rz", message.rz)
        .u8("part", message.part)
        .u8("parts", message.parts)
        .u16("entities.length", entities.length);
      for (const entity of entities) writer.entity(entity);
      writer.u16("harvested.length", harvested.length);
      for (const id of harvested) {
        const parts = parseObjectId(id);
        if (
          parts === null ||
          parts.rx !== message.rx ||
          parts.rz !== message.rz
        ) {
          throw new ProtocolError(`RegionSnapshot: ${id} is no object of it`);
        }
        writer
          .u8("harvested.kind", parts.kind)
          .u16("harvested.index", parts.index);
      }
      return writer.frame();
    }
    case "EntityAdded":
    case "EntityUpdated":
      checkEntity(message.type, message.entity);
      return new Writer(message.type, entityWireBytes(message.entity))
        .entity(message.entity)
        .frame();
    case "EntityRemoved":
      return new Writer("EntityRemoved", 4)
        .u32("entityId", message.entityId)
        .frame();
    case "GatherProgress": {
      const planted = parsePlantedId(message.target);
      const parts = parseTargetId(message.target);
      if (parts === null && planted === null) {
        throw new ProtocolError("GatherProgress.target is no target");
      }
      if (!isReasonCode(message.code)) {
        throw new ProtocolError("GatherProgress.code is unknown");
      }
      if (message.elapsedMs > message.stepMs) {
        throw new ProtocolError("GatherProgress.elapsedMs past the step");
      }
      const writer = new Writer("GatherProgress", GATHER_PROGRESS_BYTES).u8(
        "flags",
        message.working ? 1 : 0,
      );
      if (parts !== null) {
        writer
          .u8("kind", parts.kind)
          .i16("rx", parts.rx)
          .i16("rz", parts.rz)
          .u16("index", parts.index);
      } else {
        writer
          .u8("kind", PLANTED_TARGET)
          .u32("entityId", planted ?? 0)
          .u16("unused", 0);
      }
      return writer
        .u16("stepMs", message.stepMs)
        .u16("elapsedMs", message.elapsedMs)
        .u16("remaining", message.remaining ?? ENDLESS)
        .u8("code", REASON_CODES.indexOf(message.code))
        .frame();
    }
    case "ContainerView": {
      checkContainerView(message);
      if (!isContainerAccess(message.access)) {
        throw new ProtocolError("ContainerView.access is unknown");
      }
      const owner =
        message.owner === null
          ? new Uint8Array(0)
          : encodedString("ContainerView", "owner", message.owner, isName);
      const { slots } = message;
      let flags = 0;
      for (const [name, bit] of Object.entries(CONTAINER_FLAGS)) {
        if (message[name as keyof typeof CONTAINER_FLAGS]) flags |= bit;
      }
      const writer = new Writer(
        "ContainerView",
        4 +
          1 +
          1 +
          1 +
          owner.length +
          2 +
          2 +
          slots.length * CONTAINER_SLOT_BYTES,
      )
        .u32("entityId", message.entityId)
        .u8("flags", flags)
        .u8("access", CONTAINER_ACCESS.indexOf(message.access))
        .str8("owner", owner)
        .u16("size", message.size)
        .u16("slots.length", slots.length);
      for (const { slot, item, count } of slots) {
        writer
          .u16("slot", slot)
          .u16("item", ITEM_IDS.indexOf(item))
          .u16("count", count);
      }
      return writer.frame();
    }
    case "Health": {
      checkHealth(message);
      const { health, zone, suit, cause, dead } = message;
      const crate = dead?.crate ? DEAD_FLAGS.crate : 0;
      return new Writer("Health", 1 + 1 + 1 + 1 + 1 + 2)
        .u8("health", health)
        .u8("zone", ZONES.indexOf(zone))
        .u8("suit", SUIT_STATES.indexOf(suit))
        .u8("cause", CAUSES.indexOf(cause))
        .u8("flags", dead === null ? 0 : DEAD_FLAGS.dead | crate)
        .u16("respawnMs", dead?.respawnMs ?? 0)
        .frame();
    }
    case "ObjectHarvested": {
      const parts = parseObjectId(message.objectId);
      if (parts === null) {
        throw new ProtocolError("ObjectHarvested.objectId is no object id");
      }
      return new Writer("ObjectHarvested", 1 + 2 + 2 + 2)
        .u8("kind", parts.kind)
        .i16("rx", parts.rx)
        .i16("rz", parts.rz)
        .u16("index", parts.index)
        .frame();
    }
    case "Ping":
      return new Writer("Ping", 4 + 4 + 4 + 4)
        .u32("playerId", message.playerId)
        .i32("x", message.x)
        .i32("y", message.y)
        .i32("z", message.z)
        .frame();
    case "PositionCorrection":
      return new Writer("PositionCorrection", 4 + 1 + 4 + 4 + 4)
        .u32("seq", message.seq)
        .u8("correction", message.correction)
        .i32("x", message.x)
        .i32("y", message.y)
        .i32("z", message.z)
        .frame();
  }
}

export function decodeBinary(tag: number, payload: Uint8Array): BinaryMessage {
  const type = messageTypeOf(tag);

  switch (type) {
    case "Welcome": {
      const reader = new Reader(type, payload);
      const message: Welcome = {
        type,
        protocolVersion: reader.u16(),
        worldId: reader.str8("worldId", isId),
        playerId: reader.u32(),
        tick: reader.u32(),
        settings: {
          seed: reader.u32(),
          worldSize: reader.u8(),
          relief: reader.u8(),
          biomeSize: reader.u8(),
          deposits: reader.u8(),
          surfaceResources: reader.u8(),
        },
        generatorVersion: reader.u16(),
        dayTimeMs: reader.u32(),
        x: reader.i32(),
        y: reader.i32(),
        z: reader.i32(),
        yaw: reader.u16(),
        teamId: reader.u32(),
        devCommands: false,
      };
      const flags = reader.u8();
      reader.end();
      if ((flags & ~WELCOME_FLAGS.devCommands) !== 0) {
        throw new ProtocolError(`Welcome.flags has unknown bits: ${flags}`);
      }
      message.devCommands = (flags & WELCOME_FLAGS.devCommands) !== 0;
      if (!isWorldSettings(message.settings)) {
        throw new ProtocolError("invalid Welcome.settings");
      }
      if (message.dayTimeMs >= DAY_CYCLE_MS) {
        throw new ProtocolError("Welcome.dayTimeMs out of range");
      }
      return message;
    }
    case "Move": {
      const reader = new Reader(type, payload);
      const message: Move = {
        type,
        seq: reader.u32(),
        correction: reader.u8(),
        flags: reader.u8(),
        x: reader.i32(),
        y: reader.i32(),
        z: reader.i32(),
        yaw: reader.u16(),
      };
      reader.end();
      checkFlags(type, message.flags);
      return message;
    }
    case "PlayerStates": {
      const reader = new Reader(type, payload);
      const tick = reader.u32();
      const count = reader.u16();
      const entries: PlayerState[] = [];
      for (let i = 0; i < count; i++) {
        const playerId = reader.u32();
        const flags = reader.u8();
        checkFlags(type, flags);
        entries.push({
          playerId,
          flags,
          x: reader.i32(),
          y: reader.i32(),
          z: reader.i32(),
          yaw: reader.u16(),
          held: heldFromWire(reader.u8()),
        });
      }
      reader.end();
      return { type, tick, entries };
    }
    case "PlayerJoined": {
      const reader = new Reader(type, payload);
      const message: PlayerJoined = {
        type,
        playerId: reader.u32(),
        displayName: reader.str8("displayName", isName),
      };
      reader.end();
      return message;
    }
    case "PlayerLeft": {
      const reader = new Reader(type, payload);
      const message: PlayerLeft = { type, playerId: reader.u32() };
      reader.end();
      return message;
    }
    case "PositionCorrection": {
      const reader = new Reader(type, payload);
      const message: PositionCorrection = {
        type,
        seq: reader.u32(),
        correction: reader.u8(),
        x: reader.i32(),
        y: reader.i32(),
        z: reader.i32(),
      };
      reader.end();
      return message;
    }
    case "InventoryView": {
      const reader = new Reader(type, payload);
      const selected = reader.u8();
      const count = reader.u8();
      const slots: InventorySlot[] = [];
      for (let i = 0; i < count; i++) {
        const slot = reader.u8();
        const index = reader.u16();
        if (index >= ITEM_IDS.length) {
          throw new ProtocolError(`InventoryView: unknown item ${index}`);
        }
        slots.push({ slot, item: ITEM_IDS[index], count: reader.u16() });
      }
      reader.end();
      const message: InventoryView = { type, selected, slots };
      checkInventoryView(message);
      return message;
    }
    case "ExploredTiles": {
      const reader = new Reader(type, payload);
      const count = reader.u16();
      const tiles: ExploredTile[] = [];
      for (let i = 0; i < count; i++) {
        tiles.push({
          tx: reader.i16(),
          tz: reader.i16(),
          bits: reader.raw(EXPLORED_TILE_BYTES),
        });
      }
      reader.end();
      return { type, tiles };
    }
    case "SubscribeRegions": {
      const reader = new Reader(type, payload);
      const count = reader.u16();
      if (count > MAX_SUBSCRIBED_REGIONS) {
        throw new ProtocolError("SubscribeRegions: too many regions");
      }
      const regions: RegionCoords[] = [];
      for (let i = 0; i < count; i++) {
        regions.push({ rx: reader.i16(), rz: reader.i16() });
      }
      reader.end();
      return { type, regions };
    }
    case "RegionSnapshot": {
      const reader = new Reader(type, payload);
      const rx = reader.i16();
      const rz = reader.i16();
      const part = reader.u8();
      const parts = reader.u8();
      if (part >= parts) {
        throw new ProtocolError("RegionSnapshot.part out of range");
      }
      const entityCount = reader.u16();
      const entities: Entity[] = [];
      for (let i = 0; i < entityCount; i++) entities.push(reader.entity());
      const harvestedCount = reader.u16();
      const harvested: string[] = [];
      for (let i = 0; i < harvestedCount; i++) {
        const kind = reader.u8();
        const index = reader.u16();
        if (kind >= OBJECT_KINDS.length) {
          throw new ProtocolError(
            `RegionSnapshot: unknown object kind ${kind}`,
          );
        }
        harvested.push(objectId(kind, rx, rz, index));
      }
      reader.end();
      return { type, rx, rz, part, parts, entities, harvested };
    }
    case "EntityAdded":
    case "EntityUpdated": {
      const reader = new Reader(type, payload);
      const entity = reader.entity();
      reader.end();
      return { type, entity };
    }
    case "EntityRemoved": {
      const reader = new Reader(type, payload);
      const entityId = reader.u32();
      reader.end();
      return { type, entityId };
    }
    case "GatherProgress": {
      const reader = new Reader(type, payload);
      const flags = reader.u8();
      const kind = reader.u8();
      if (kind > PLANTED_TARGET) {
        throw new ProtocolError(`GatherProgress: unknown target kind ${kind}`);
      }
      let target: string;
      if (kind === PLANTED_TARGET) {
        target = plantedId(reader.u32());
        if (reader.u16() !== 0 || parsePlantedId(target) === null) {
          throw new ProtocolError("GatherProgress.target is no target");
        }
      } else {
        const rx = reader.i16();
        const rz = reader.i16();
        target = targetId({ kind, rx, rz, index: reader.u16() });
      }
      const stepMs = reader.u16();
      const elapsedMs = reader.u16();
      const remaining = reader.u16();
      const code = reader.u8();
      reader.end();
      if (flags > 1) {
        throw new ProtocolError(
          `GatherProgress.flags has unknown bits: ${flags}`,
        );
      }
      if (code >= REASON_CODES.length) {
        throw new ProtocolError(`GatherProgress: unknown code ${code}`);
      }
      if (elapsedMs > stepMs) {
        throw new ProtocolError("GatherProgress.elapsedMs past the step");
      }
      return {
        type,
        target,
        working: flags === 1,
        stepMs,
        elapsedMs,
        remaining: remaining === ENDLESS ? null : remaining,
        code: REASON_CODES[code],
      };
    }
    case "ContainerView": {
      const reader = new Reader(type, payload);
      const entityId = reader.u32();
      const flags = reader.u8();
      const access = reader.u8();
      const owner = reader.str8(
        "owner",
        (value) => value === "" || isName(value),
      );
      const size = reader.u16();
      const count = reader.u16();
      if (flags > 15) {
        throw new ProtocolError(
          `ContainerView.flags has unknown bits: ${flags}`,
        );
      }
      if (access >= CONTAINER_ACCESS.length) {
        throw new ProtocolError(`ContainerView: unknown access ${access}`);
      }
      const slots: ContainerSlot[] = [];
      for (let i = 0; i < count; i++) {
        const slot = reader.u16();
        const index = reader.u16();
        if (index >= ITEM_IDS.length) {
          throw new ProtocolError(`ContainerView: unknown item ${index}`);
        }
        slots.push({ slot, item: ITEM_IDS[index], count: reader.u16() });
      }
      reader.end();
      const message: ContainerView = {
        type,
        entityId,
        open: (flags & CONTAINER_FLAGS.open) !== 0,
        take: (flags & CONTAINER_FLAGS.take) !== 0,
        put: (flags & CONTAINER_FLAGS.put) !== 0,
        configure: (flags & CONTAINER_FLAGS.configure) !== 0,
        access: CONTAINER_ACCESS[access],
        owner: owner === "" ? null : owner,
        size,
        slots,
      };
      checkContainerView(message);
      return message;
    }
    case "Health": {
      const reader = new Reader(type, payload);
      const health = reader.u8();
      const zone = reader.u8();
      const suit = reader.u8();
      const cause = reader.u8();
      const flags = reader.u8();
      const respawnMs = reader.u16();
      reader.end();
      const dead = (flags & DEAD_FLAGS.dead) !== 0;
      if (
        zone >= ZONES.length ||
        suit >= SUIT_STATES.length ||
        cause >= CAUSES.length ||
        flags > (dead ? DEAD_FLAGS.dead | DEAD_FLAGS.crate : 0) ||
        (!dead && respawnMs !== 0)
      ) {
        throw new ProtocolError("malformed Health");
      }
      const message: Health = {
        type,
        health,
        zone: ZONES[zone],
        suit: SUIT_STATES[suit],
        cause: CAUSES[cause],
        dead: dead
          ? { respawnMs, crate: (flags & DEAD_FLAGS.crate) !== 0 }
          : null,
      };
      checkHealth(message);
      return message;
    }
    case "Ping": {
      const reader = new Reader(type, payload);
      const message: Ping = {
        type,
        playerId: reader.u32(),
        x: reader.i32(),
        y: reader.i32(),
        z: reader.i32(),
      };
      reader.end();
      return message;
    }
    case "ObjectHarvested": {
      const reader = new Reader(type, payload);
      const kind = reader.u8();
      const rx = reader.i16();
      const rz = reader.i16();
      const index = reader.u16();
      reader.end();
      if (kind >= OBJECT_KINDS.length) {
        throw new ProtocolError(`ObjectHarvested: unknown object kind ${kind}`);
      }
      return { type, objectId: objectId(kind, rx, rz, index) };
    }
    default:
      throw new ProtocolError(`tag 0x${tag.toString(16)} is no binary message`);
  }
}
