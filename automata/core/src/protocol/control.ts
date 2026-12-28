// Control messages: the rare, varied traffic (session, main menu, later
// building and chat), a UTF-8 JSON object per frame (#166). The tag names the
// message, so the JSON carries only its fields. Guards check every field and
// build a fresh object, so unknown fields never reach the receiver.
// Every request carries a requestId; the server answers it with a Result (or,
// for ListWorlds, a WorldList) carrying the same requestId.

import { ITEM_IDS, MAX_STACK, type ItemId, isItemId } from "../catalog/items";
import { type RecipeId, isRecipeId } from "../catalog/recipes";
import { type BuildingId, isBuildingId } from "../catalog/shapes";
import {
  GRID_MAX_Y,
  GRID_MIN_Y,
  type GridCell,
  type Rotation,
  isRotation,
  isValidHeight,
} from "../grid/cells";
import type { DragRequest } from "../grid/drag";
import { MAX_GRID_COORDINATE } from "../grid/entities";
import { MAX_RUN_CELLS, isRunKind } from "../grid/runs";
import { HOTBAR_SLOTS, INVENTORY_SLOTS, SUIT_SLOT } from "../items/inventory";
import { MAX_CRAFT_COUNT } from "../rules/crafting";
import { type ContainerAccess, isContainerAccess } from "../rules/containers";
import { isPickUpKind, parseTargetId } from "../rules/gathering";
import { parsePlantedId } from "../rules/saplings";
import {
  INVITE_MS,
  MAX_TEAM_MEMBERS,
  TEAM_ROLES,
  type TeamRole,
} from "../rules/teams";
import { decodeUtf8, encodeUtf8 } from "../util/utf8";
import { type ChatChannel, isChatChannel, isChatText } from "../world/chat";
import {
  type MapCrate,
  MAX_MARKERS,
  MAX_SHOWN_CRATES,
  type MapMarker,
  isMapMarker,
  isMarkerLabel,
} from "../world/markers";
import { type PresetLabel, isPresetLabel } from "../world/presets";
import { type WorldSettingsInput, settingsInput } from "../world/settings";
import { type UserSettings, userSettings } from "../world/userSettings";
import { MAX_CONFIG_BYTES } from "./binary";
import { type ReasonCode, isReasonCode } from "./codes";
import {
  I32_MAX,
  I32_MIN,
  U16_MAX,
  U32_MAX,
  isId,
  isInteger,
  isInviteCode,
  isName,
  isRecord,
  isRequestId,
} from "./fields";
import {
  type MessageType,
  ProtocolError,
  Tag,
  encodeFrame,
  isControlTag,
  messageTypeOf,
} from "./framing";

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type WorldRole = "owner" | "admin" | "player";
export type Visibility = "public" | "private";
export type ItemsOnDeath = "deathCrate" | "keepEverything"; // #146
export type WorldListScope = "mine" | "public"; // #42

// --- session ---------------------------------------------------------------

// client → server first; the server answers with its own Hello, or with
// Notice{protocol.version} and closes on a mismatch
export interface Hello {
  type: "Hello";
  protocolVersion: number;
}

// server → client, unrequested (also written by the backend proxy, see Tag)
export interface Notice {
  type: "Notice";
  code: ReasonCode;
}

// server → client, the answer to a request; data depends on the request
export interface Result {
  type: "Result";
  requestId: number;
  code: ReasonCode;
  data?: { [key: string]: JsonValue };
}

// --- lobby -----------------------------------------------------------------

// public lists show no usernames (#42); role only in the "mine" list, and
// purgeAt (ms since the epoch) only there for a deleted world, which its
// members see until the purge and its owner can restore (#44, #188). A list
// holds at most 100 worlds (#191).
export interface WorldSummary {
  worldId: string;
  name: string;
  playerCount: number;
  maxPlayers: number;
  preset: PresetLabel;
  role?: WorldRole;
  purgeAt?: number;
}

export interface ListWorlds {
  type: "ListWorlds";
  requestId: number;
  scope: WorldListScope;
}

export interface WorldList {
  type: "WorldList";
  requestId: number;
  scope: WorldListScope;
  worlds: WorldSummary[];
}

// the generation settings of #45, checked against core's bounds
// (world/settings.ts); the server applies its own caps
export interface CreateWorld {
  type: "CreateWorld";
  requestId: number;
  name: string;
  visibility: Visibility;
  settings: WorldSettingsInput;
}

export interface JoinWithCode {
  type: "JoinWithCode";
  requestId: number;
  code: string;
}

export interface EnterWorld {
  type: "EnterWorld";
  requestId: number;
  worldId: string;
}

export interface LeaveWorld {
  type: "LeaveWorld";
  requestId: number;
}

// #87, #139: the server applies its caps
export interface BuildingLimits {
  perPlayer?: number;
  perTeam?: number;
  perWorld?: number;
}

// the settings the owner may change after creation; at least one
export interface WorldSettingsChanges {
  name?: string;
  visibility?: Visibility;
  maxPlayers?: number;
  buildingLimits?: BuildingLimits;
  itemsOnDeath?: ItemsOnDeath;
  worldChat?: boolean; // #107
}

export interface UpdateWorldSettings {
  type: "UpdateWorldSettings";
  requestId: number;
  worldId: string;
  changes: WorldSettingsChanges;
}

export interface CreateInvite {
  type: "CreateInvite";
  requestId: number;
  worldId: string;
  expiresInHours: number;
}

export interface RevokeInvite {
  type: "RevokeInvite";
  requestId: number;
  worldId: string;
  code: string;
}

export interface ListInvites {
  type: "ListInvites";
  requestId: number;
  worldId: string;
}

// members and banned users, 100 per page from offset (#191)
export interface ListMembers {
  type: "ListMembers";
  requestId: number;
  worldId: string;
  offset?: number;
}

// members are addressed by their world-scoped member id, never by the
// platform user id (#177); the owner role changes only by transfer
export interface SetWorldRole {
  type: "SetWorldRole";
  requestId: number;
  worldId: string;
  memberId: string;
  role: "admin" | "player";
}

export interface Kick {
  type: "Kick";
  requestId: number;
  worldId: string;
  memberId: string;
}

export interface Ban {
  type: "Ban";
  requestId: number;
  worldId: string;
  memberId: string;
}

export interface Unban {
  type: "Unban";
  requestId: number;
  worldId: string;
  memberId: string;
}

// removes everything a banned user built for their solo team, without
// refund, but for chests another player keeps private (#82, #245); in a
// world that is not loaded, when it next loads. member.notFound for a user
// who is not banned.
export interface RemoveBuildings {
  type: "RemoveBuildings";
  requestId: number;
  worldId: string;
  memberId: string;
}

// a muted member reads the chat, but writes and pings nowhere in the world
// until someone who may mute them lifts it (#107, #250); by the ranks of
// Kick and Ban. Either is ok if nothing changes.
export interface Mute {
  type: "Mute";
  requestId: number;
  worldId: string;
  memberId: string;
}

export interface Unmute {
  type: "Unmute";
  requestId: number;
  worldId: string;
  memberId: string;
}

export interface TransferOwnership {
  type: "TransferOwnership";
  requestId: number;
  worldId: string;
  memberId: string;
}

// the world name typed as confirmation (#44)
export interface DeleteWorld {
  type: "DeleteWorld";
  requestId: number;
  worldId: string;
  confirmName: string;
}

export interface RestoreWorld {
  type: "RestoreWorld";
  requestId: number;
  worldId: string;
}

// length here; the character rules (world/names.ts) are the lobby's, which
// answers name.invalid (#108, #190); the same for world names
export interface SetDisplayName {
  type: "SetDisplayName";
  requestId: number;
  name: string;
}

// ends the caller's own membership; the owner must transfer first (#186)
export interface QuitWorld {
  type: "QuitWorld";
  requestId: number;
  worldId: string;
}

// a world's details for its members (settings dialog); Result data is
// WorldDetails (lobbyData.ts)
export interface GetWorld {
  type: "GetWorld";
  requestId: number;
  worldId: string;
}

// the caller's display name, if any, and synced settings (#138); Result
// data is ProfileData (lobbyData.ts), the defaults if nothing is stored
export interface GetProfile {
  type: "GetProfile";
  requestId: number;
}

// stores the caller's synced settings; the guard fills missing fields with
// the defaults, so the settings sent are always complete
export interface SaveSettings {
  type: "SaveSettings";
  requestId: number;
  settings: UserSettings;
}

// --- in world -----------------------------------------------------------------

// asks to be moved to the spawn (#210); the server answers ok once the
// player has stood still for 10 s and moves them with a PositionCorrection,
// or move.cancelled if they move before
export interface ReturnToSpawn {
  type: "ReturnToSpawn";
  requestId: number;
}

// adds a marker to the player's map (Task 7a); Result data { markerId },
// or marker.limit at 100 markers. x and z are 1/256 m.
export interface AddMapMarker {
  type: "AddMapMarker";
  requestId: number;
  x: number;
  z: number;
  label: string;
}

// answered ok, or marker.notFound
export interface RemoveMapMarker {
  type: "RemoveMapMarker";
  requestId: number;
  markerId: number;
}

// server → client: all of the player's markers in this world, and their
// death crates (Stage 3 Task 8, #146), after Welcome and after each change
export interface MapMarkers {
  type: "MapMarkers";
  markers: MapMarker[];
  crates?: MapCrate[]; // missing without any
}

// the most a give request asks for: a full inventory of an S100 item
export const MAX_GIVE_COUNT = INVENTORY_SLOTS * MAX_STACK;

// Inventory (Stage 3 Task 1): one request per subject with an op. Slots are
// 0-39 and the suit slot (SUIT_SLOT); the server answers ok or a reason
// code and sends InventoryView after a change.
// - move: the whole stack, merged onto the same item or swapped with
//   another (items/inventory.ts, moveItems)
// - split: count items, into an empty slot or onto the same item
// - select: the hotbar slot in hand; answered, no InventoryView
// - give: platform admins, only with AUTOMATA_DEV_COMMANDS (#227); Result
//   data { added }, inventory.full if nothing fits
// - drop (Task 6, #140): a stack, or count items of it, into a ground pile
//   at the player's feet (rules/piles.ts); container.bound for engine parts
//   (#141), container.noRoom, limit.* if it would start a pile beyond the
//   building limits. Counts towards the 10 actions a second (#52).
export type InventoryOp =
  | { op: "move"; from: number; to: number }
  | { op: "split"; from: number; to: number; count: number }
  | { op: "drop"; slot: number; count?: number }
  | { op: "select"; slot: number }
  | { op: "give"; item: ItemId; count: number };

export type InventoryRequest = {
  type: "Inventory";
  requestId: number;
} & InventoryOp;

// Build (Stage 3 Task 2 on): one request per subject with an op. Every
// op but configure counts towards the 10 actions a second (#52).
// - place (Task 4): a building at a cell (the footprint's lowest corner
//   after rotation, grid/cells.ts) for the caller's team, height for
//   pieces of adjustable height (the shape's own if left out). The server
//   decides with grid/placement.ts and may snap the cell to the ground or
//   a deposit; it checks the tier (build.locked), the limits (limit.*)
//   and pays the cost (build.cost) in the same step. Result data
//   { entityId, voided }: the loose stones and branches in the footprint
//   go into the inventory, voided counts those that did not fit (#99).
// - drag (Task 5): a belt between two cells at the level it passes, with
//   its supports and at most one corner, after following the axis first
//   (grid/drag.ts, #236); paid in full or refused (#61). Result data
//   { entityIds, voided }.
// - remove (Task 4): an entity of the caller's team, or any as the world
//   owner (protected otherwise), within the build reach; its cost goes
//   back into the inventory, the rest into a dismantle crate (#89, #94).
//   Result data { crateId } when a crate was left. On a crate or a ground
//   pile: takes what fits, as Container{takeAll}. With metre, only that
//   metre of a run, counted along its flow (Task 5, #238); build.notFound
//   if it is gone. What a container holds goes with the refund (Task 6,
//   #75); another player's private one is removed by the world owner and
//   the team's owner and admins only, with its contents (#32):
//   container.confirm with data { owner }, their display name, until the
//   request has destroy. A sapling comes back as an item; a grown tree is
//   felled (plant.grown).
// - plant (Task 6, #41): a sapling from the inventory in the column (x, z)
//   within the interaction reach (rules/planting.ts). Result data
//   { entityId, voided } as place.
// - configure (Task 4): settings of an entity, merged into its
//   configuration; protected as remove; build.config for a setting the
//   kind does not have (none has one yet; a chest's access has its own
//   request, Container{setAccess})
// - devPlace, devRemove: platform admins, only with AUTOMATA_DEV_COMMANDS
//   (#227): place without rules or cost (Result data { entityId }, or
//   build.occupied) and remove any entity without refund (ok or
//   build.notFound)
export interface PlaceFields {
  kind: BuildingId;
  x: number;
  y: number;
  z: number;
  rotation: Rotation;
  height?: number;
}

export type BuildOp =
  | ({ op: "place" } & PlaceFields)
  | ({ op: "drag" } & DragRequest)
  | { op: "remove"; entityId: number; metre?: number; destroy?: true }
  | { op: "plant"; x: number; z: number }
  | { op: "configure"; entityId: number; config: { [key: string]: JsonValue } }
  | ({ op: "devPlace" } & PlaceFields)
  | { op: "devRemove"; entityId: number };

export type BuildRequest = {
  type: "Build";
  requestId: number;
} & BuildOp;

// Container (Stage 3 Tasks 4 and 6): chests, ground piles and dismantle
// crates within the interaction reach, with the rights of
// rules/containers.ts; one request per subject with an op. All but close
// count towards the 10 actions a second (#52). Refused with
// container.notFound, container.reach, protected or container.private;
// piles and crates that become empty are removed.
// - open: ContainerView follows, now and after every change by anyone,
//   until close, another open, or the server ends it (out of reach, the
//   container gone or closed to the player). One at a time.
// - close: always ok
// - take, put: a stack, or count items of it, from a slot of the container
//   or the inventory to a slot of the other, or wherever it fits without
//   to; a whole stack swaps with another item. container.readOnly,
//   container.takeOnly, container.bound (#141), container.full and the
//   inventory's codes.
// - takeAll: everything that fits; Result data { left }, the stacks that
//   stay; inventory.full if nothing fits
// - setAccess: team, private (to the caller, a member of its team) or
//   public (#28, #133), a chest's only
export type ContainerOp =
  | { op: "open"; entityId: number }
  | { op: "close" }
  | {
      op: "take" | "put";
      entityId: number;
      from: number;
      to?: number;
      count?: number;
    }
  | { op: "takeAll"; entityId: number }
  | { op: "setAccess"; entityId: number; access: ContainerAccess };

export type ContainerRequest = {
  type: "Container";
  requestId: number;
} & ContainerOp;

// Gather (Stage 3 Task 3): targets are generated objects and deposits by
// id (gen/objects.ts, gen/deposits.ts), within the wire's range (i16
// regions, u16 indices). The server answers ok or a reason code.
// - pickUp: a loose stone or branch (#13), with E; the item goes into the
//   inventory, inventory.full if it does not fit
// - start: a tree, planted ones too (rules/saplings.ts plantedId), a rock
//   or wall formation, or a solid deposit, while the button is held; GatherProgress follows until it stops. Starting on
//   another target drops the progress (2026-12-10 refinement entry).
// - stop: the button was released; always ok
export type GatherOp =
  | { op: "pickUp"; target: string }
  | { op: "start"; target: string }
  | { op: "stop" };

export type GatherRequest = {
  type: "Gather";
  requestId: number;
} & GatherOp;

// Craft (Task 3): count times, instantly (#77), all or nothing; ok or
// craft.locked, craft.station, craft.inputs, inventory.full
export interface CraftRequest {
  type: "Craft";
  requestId: number;
  recipe: RecipeId;
  count: number; // 1 to MAX_CRAFT_COUNT
}

// Team (Stage 3 Task 7): one request per subject with an op; each counts
// towards the 10 actions a second (#52). Members go by the number TeamView
// gives them, players in the world by their player id.
// - rename: the team's owner; name.invalid (#190)
// - invite: the owner and admins, a player who is in the world and not in
//   another shared team (#46, #243): team.notFound, team.member,
//   team.inTeam, team.full. Valid for INVITE_MS while both stay in the
//   world; inviting again renews it.
// - accept, decline: an invitation of TeamView, by its team;
//   team.noInvite once it has ended. Joining turns a solo team that
//   invited into the shared team (#242).
// - leave: back to the solo team; an owner may name an admin as successor
//   (team.notAdmin), else one is picked at random, and without admins the
//   team is disbanded (#33, #37). team.solo in one's solo team.
// - remove: a member of lower rank (#97)
// - setRole: the owner makes a member an admin or an admin a member
// accept and leave are answered team.confirm with a TeamPreview
// (rules/teamChanges.ts) as data until the request has confirm (#68).
export type TeamOp =
  | { op: "rename"; name: string }
  | { op: "invite"; playerId: number }
  | { op: "accept"; teamId: number; confirm?: true }
  | { op: "decline"; teamId: number }
  | { op: "leave"; successor?: number; confirm?: true }
  | { op: "remove"; memberId: number }
  | { op: "setRole"; memberId: number; role: "admin" | "member" };

export type TeamRequest = {
  type: "Team";
  requestId: number;
} & TeamOp;

// a member of the player's team, in the order they joined; memberId is the
// world server's number for them until the world unloads
export interface TeamMemberView {
  memberId: number;
  name: string; // the display name of their last visit
  role: TeamRole;
  playerId?: number; // while they are in the world
}

// something that happened to the player's team, or to them; the name of
// the player or team it is about
export interface TeamNote {
  code: ReasonCode; // team.joined, .left, .owner, .removed or .disbanded
  name: string;
}

export const MAX_SHOWN_INVITED = 64;
export const MAX_SHOWN_INVITES = 16;
export const MAX_TEAM_NOTES = 4;

// server → client after Welcome and after every change (Task 7): the
// player's team and the invitations that concern them. invited: the
// players the team has invited, to its owner and admins; invites: the
// player's own open invitations, newest first.
export interface TeamView {
  type: "TeamView";
  teamId: number;
  name: string;
  solo: boolean;
  you: number; // the player's own memberId
  members: TeamMemberView[];
  invited: { playerId: number; expiresInMs: number }[];
  invites: {
    teamId: number;
    team: string;
    from: string; // the display name of who invited
    expiresInMs: number;
  }[];
  notes: TeamNote[];
}

// Chat (Stage 3 Task 9, #107): one request per subject with an op, with
// rates of their own: messages 1 a second, 5 at once; pings 1 per 2 s. Dead
// players chat and ping too. Answered ok, chat.muted, chat.off or
// rate.limited.
// - say: a line (world/chat.ts) to the player's team or to the world; those
//   who read it, the sender too, get a ChatMessage
// - ping: a spot, 1/256 m; the player's team, and they, get a Ping
export type ChatOp =
  | { op: "say"; channel: ChatChannel; text: string }
  | { op: "ping"; x: number; y: number; z: number };

export type ChatRequest = {
  type: "Chat";
  requestId: number;
} & ChatOp;

// server → client: a line of the chat, when it is written; after Welcome
// those of the last 100 that the player may read, oldest first (#251)
export interface ChatMessage {
  type: "ChatMessage";
  channel: ChatChannel;
  from: string; // the display name when it was written (#108)
  text: string;
  agoMs: number; // how long ago it was written
}

// Player (Stage 3 Task 8): what the player does with themselves; counts
// towards the 10 actions a second (#52).
// - useItem: the healing item in hand (rules/health.ts), pressed once
//   (#247). Answered when it is over: ok once it healed, after USE_MS, or
//   use.stopped when another item came in hand or the player died; at once
//   with use.nothing, use.locked or use.full. Only ok uses the item up.
// - goTo (Task 9, #228): platform admins only; to a spot beside another
//   player, wherever they are, with a PositionCorrection. permission.denied,
//   player.notFound or player.noRoom.
// A dead player comes back without a request (#246); the choice of a
// teleport beacon (#105) will need one.
export type PlayerOp = { op: "useItem" } | { op: "goTo"; playerId: number };

export type PlayerRequest = {
  type: "Player";
  requestId: number;
} & PlayerOp;

// the highest tier a team can open (6, concordite) with room to spare
export const MAX_TIER = 15;

// server → client after Welcome and whenever they change (Task 3): the
// team's tier and the items its members obtained (#74), each once, in
// catalogue order; the client decides with rules/unlocks.ts what is
// unlocked
export interface Unlocks {
  type: "Unlocks";
  tier: number;
  obtained: ItemId[];
}

export type ControlMessage =
  | Hello
  | Notice
  | Result
  | ListWorlds
  | WorldList
  | CreateWorld
  | JoinWithCode
  | EnterWorld
  | LeaveWorld
  | UpdateWorldSettings
  | CreateInvite
  | RevokeInvite
  | ListInvites
  | ListMembers
  | SetWorldRole
  | Kick
  | Ban
  | Unban
  | TransferOwnership
  | DeleteWorld
  | RestoreWorld
  | SetDisplayName
  | QuitWorld
  | GetWorld
  | GetProfile
  | SaveSettings
  | RemoveBuildings
  | Mute
  | Unmute
  | ReturnToSpawn
  | AddMapMarker
  | RemoveMapMarker
  | MapMarkers
  | InventoryRequest
  | BuildRequest
  | ContainerRequest
  | GatherRequest
  | CraftRequest
  | Unlocks
  | TeamRequest
  | TeamView
  | ChatRequest
  | ChatMessage
  | PlayerRequest;

export type ControlType = ControlMessage["type"];

// a guard takes the parsed JSON payload (the fields without type) and returns
// the typed message, or null if anything is missing, mistyped or too large
export type ControlGuard<T extends ControlType> = (
  payload: unknown,
) => Extract<ControlMessage, { type: T }> | null;

// --- field checks ------------------------------------------------------------

const MAX_TIME = Number.MAX_SAFE_INTEGER; // ms since the epoch

export function isOneOf<T extends string>(
  value: unknown,
  options: readonly T[],
): value is T {
  return (
    typeof value === "string" && (options as readonly string[]).includes(value)
  );
}

const isScope = (value: unknown): value is WorldListScope =>
  isOneOf(value, ["mine", "public"] as const);

export const isVisibility = (value: unknown): value is Visibility =>
  isOneOf(value, ["public", "private"] as const);

export const isWorldRole = (value: unknown): value is WorldRole =>
  isOneOf(value, ["owner", "admin", "player"] as const);

export const isItemsOnDeath = (value: unknown): value is ItemsOnDeath =>
  isOneOf(value, ["deathCrate", "keepEverything"] as const);

export const isTime = (value: unknown): value is number =>
  isInteger(value, 0, MAX_TIME);

function summary(value: unknown): WorldSummary | null {
  if (
    !isRecord(value) ||
    !isId(value.worldId) ||
    !isName(value.name) ||
    !isInteger(value.playerCount, 0, U16_MAX) ||
    !isInteger(value.maxPlayers, 0, U16_MAX) ||
    !isPresetLabel(value.preset) ||
    (value.role !== undefined && !isWorldRole(value.role)) ||
    (value.purgeAt !== undefined && !isTime(value.purgeAt))
  ) {
    return null;
  }
  const world: WorldSummary = {
    worldId: value.worldId,
    name: value.name,
    playerCount: value.playerCount,
    maxPlayers: value.maxPlayers,
    preset: value.preset,
  };
  if (isWorldRole(value.role)) world.role = value.role;
  if (isTime(value.purgeAt)) world.purgeAt = value.purgeAt;
  return world;
}

export function buildingLimits(value: unknown): BuildingLimits | null {
  if (!isRecord(value)) return null;
  const limits: BuildingLimits = {};
  for (const key of ["perPlayer", "perTeam", "perWorld"] as const) {
    const limit = value[key];
    if (limit === undefined) continue;
    if (!isInteger(limit, 0, U32_MAX)) return null;
    limits[key] = limit;
  }
  return Object.keys(limits).length > 0 ? limits : null;
}

function settingsChanges(value: unknown): WorldSettingsChanges | null {
  if (!isRecord(value)) return null;
  const changes: WorldSettingsChanges = {};

  if (value.name !== undefined) {
    if (!isName(value.name)) return null;
    changes.name = value.name;
  }
  if (value.visibility !== undefined) {
    if (!isVisibility(value.visibility)) return null;
    changes.visibility = value.visibility;
  }
  if (value.maxPlayers !== undefined) {
    if (!isInteger(value.maxPlayers, 1, U16_MAX)) return null;
    changes.maxPlayers = value.maxPlayers;
  }
  if (value.buildingLimits !== undefined) {
    const limits = buildingLimits(value.buildingLimits);
    if (!limits) return null;
    changes.buildingLimits = limits;
  }
  if (value.itemsOnDeath !== undefined) {
    if (!isItemsOnDeath(value.itemsOnDeath)) return null;
    changes.itemsOnDeath = value.itemsOnDeath;
  }
  if (value.worldChat !== undefined) {
    if (typeof value.worldChat !== "boolean") return null;
    changes.worldChat = value.worldChat;
  }

  return Object.keys(changes).length > 0 ? changes : null;
}

const isSlotIndex = (value: unknown): value is number =>
  isInteger(value, 0, SUIT_SLOT);

// part of a stack, or left out for all of it
const isStackCount = (value: unknown): value is number | undefined =>
  value === undefined || isInteger(value, 1, MAX_STACK);

function inventoryOp(value: Record<string, unknown>): InventoryOp | null {
  switch (value.op) {
    case "move":
      return isSlotIndex(value.from) && isSlotIndex(value.to)
        ? { op: "move", from: value.from, to: value.to }
        : null;
    case "split":
      return isSlotIndex(value.from) &&
        isSlotIndex(value.to) &&
        isInteger(value.count, 1, MAX_STACK)
        ? { op: "split", from: value.from, to: value.to, count: value.count }
        : null;
    case "drop":
      return isSlotIndex(value.slot) && isStackCount(value.count)
        ? {
            op: "drop",
            slot: value.slot,
            ...(value.count === undefined ? {} : { count: value.count }),
          }
        : null;
    case "select":
      return isInteger(value.slot, 0, HOTBAR_SLOTS - 1)
        ? { op: "select", slot: value.slot }
        : null;
    case "give":
      return isItemId(value.item) && isInteger(value.count, 1, MAX_GIVE_COUNT)
        ? { op: "give", item: value.item, count: value.count }
        : null;
    default:
      return null;
  }
}

const isGridCoordinate = (value: unknown): value is number =>
  isInteger(value, -MAX_GRID_COORDINATE, MAX_GRID_COORDINATE);

function placeFields(value: Record<string, unknown>): PlaceFields | null {
  const { kind, x, y, z, rotation, height } = value;
  if (
    typeof kind !== "string" ||
    !isBuildingId(kind) ||
    !isGridCoordinate(x) ||
    !isInteger(y, GRID_MIN_Y, GRID_MAX_Y - 1) ||
    !isGridCoordinate(z) ||
    !isRotation(rotation) ||
    (height !== undefined &&
      (!isInteger(height, 1, U16_MAX) || !isValidHeight(kind, height)))
  ) {
    return null;
  }
  return height === undefined
    ? { kind, x, y, z, rotation }
    : { kind, x, y, z, rotation, height };
}

function gridCell(value: unknown): GridCell | null {
  if (!isRecord(value)) return null;
  const { x, y, z } = value;
  return isGridCoordinate(x) &&
    isInteger(y, GRID_MIN_Y, GRID_MAX_Y - 1) &&
    isGridCoordinate(z)
    ? { x, y, z }
    : null;
}

function dragFields(value: Record<string, unknown>): DragRequest | null {
  const { kind, first } = value;
  const from = gridCell(value.from);
  const to = gridCell(value.to);
  return typeof kind === "string" &&
    isRunKind(kind) &&
    from !== null &&
    to !== null &&
    (first === "x" || first === "z")
    ? { kind, from, to, first }
    : null;
}

// a configuration change: a plain object whose JSON fits an entity's
function configChange(value: unknown): { [key: string]: JsonValue } | null {
  if (!isRecord(value)) return null;
  let json: string;
  try {
    json = JSON.stringify(value);
  } catch {
    return null;
  }
  return encodeUtf8(json).length <= MAX_CONFIG_BYTES
    ? (JSON.parse(json) as { [key: string]: JsonValue })
    : null;
}

function buildOp(value: Record<string, unknown>): BuildOp | null {
  switch (value.op) {
    case "place": {
      const fields = placeFields(value);
      return fields === null ? null : { op: "place", ...fields };
    }
    case "devPlace": {
      const fields = placeFields(value);
      return fields === null ? null : { op: "devPlace", ...fields };
    }
    case "drag": {
      const fields = dragFields(value);
      return fields === null ? null : { op: "drag", ...fields };
    }
    case "remove": {
      const { entityId, metre, destroy } = value;
      if (!isInteger(entityId, 1, U32_MAX)) return null;
      if (destroy !== undefined) {
        // of a whole container, never of a metre
        return destroy === true && metre === undefined
          ? { op: "remove", entityId, destroy }
          : null;
      }
      if (metre === undefined) return { op: "remove", entityId };
      return isInteger(metre, 0, MAX_RUN_CELLS - 1)
        ? { op: "remove", entityId, metre }
        : null;
    }
    case "plant":
      return isGridCoordinate(value.x) && isGridCoordinate(value.z)
        ? { op: "plant", x: value.x, z: value.z }
        : null;
    case "devRemove":
      return isInteger(value.entityId, 1, U32_MAX)
        ? { op: "devRemove", entityId: value.entityId }
        : null;
    case "configure": {
      const config = configChange(value.config);
      return isInteger(value.entityId, 1, U32_MAX) && config !== null
        ? { op: "configure", entityId: value.entityId, config }
        : null;
    }
    default:
      return null;
  }
}

// a slot of a container: a crate may have more than the inventory
const isContainerSlot = (value: unknown): value is number =>
  isInteger(value, 0, U16_MAX);

function containerOp(value: Record<string, unknown>): ContainerOp | null {
  const { op, entityId, from, to, count, access } = value;
  if (op === "close") return { op };
  if (!isInteger(entityId, 1, U32_MAX)) return null;
  switch (op) {
    case "open":
    case "takeAll":
      return { op, entityId };
    case "take":
    case "put": {
      const [isFrom, isTo] =
        op === "take"
          ? [isContainerSlot, isSlotIndex]
          : [isSlotIndex, isContainerSlot];
      if (!isFrom(from) || !isStackCount(count)) return null;
      const move = { op, entityId, from };
      const part = count === undefined ? {} : { count };
      if (to === undefined) return { ...move, ...part };
      return isTo(to) ? { ...move, to, ...part } : null;
    }
    case "setAccess":
      return isContainerAccess(access) ? { op, entityId, access } : null;
    default:
      return null;
  }
}

const isNumber = (value: unknown): value is number =>
  isInteger(value, 0, U32_MAX);
const isTeamId = (value: unknown): value is number =>
  isInteger(value, 1, U32_MAX);

function teamOp(value: Record<string, unknown>): TeamOp | null {
  const { op, name, playerId, memberId, teamId, successor, confirm } = value;
  if (confirm !== undefined && confirm !== true) return null;
  const confirmed = confirm === undefined ? {} : { confirm: true as const };
  switch (op) {
    case "rename":
      return isName(name) ? { op, name } : null;
    case "invite":
      return isNumber(playerId) ? { op, playerId } : null;
    case "accept":
      return isTeamId(teamId) ? { op, teamId, ...confirmed } : null;
    case "decline":
      return isTeamId(teamId) ? { op, teamId } : null;
    case "leave":
      if (successor === undefined) return { op, ...confirmed };
      return isNumber(successor) ? { op, successor, ...confirmed } : null;
    case "remove":
      return isNumber(memberId) ? { op, memberId } : null;
    case "setRole":
      return isNumber(memberId) &&
        isOneOf(value.role, ["admin", "member"] as const)
        ? { op, memberId, role: value.role }
        : null;
    default:
      return null;
  }
}

const isPosition = (value: unknown): value is number =>
  isInteger(value, I32_MIN, I32_MAX);

function chatOp(value: Record<string, unknown>): ChatOp | null {
  const { op, channel, text, x, y, z } = value;
  switch (op) {
    case "say":
      return isChatChannel(channel) && isChatText(text)
        ? { op, channel, text }
        : null;
    case "ping":
      return isPosition(x) && isPosition(y) && isPosition(z)
        ? { op, x, y, z }
        : null;
    default:
      return null;
  }
}

function playerOp({ op, playerId }: Record<string, unknown>): PlayerOp | null {
  if (op === "useItem") return { op };
  return op === "goTo" && isNumber(playerId) ? { op, playerId } : null;
}

// every entry of a bounded list, or null if one is not valid
function listOf<T>(
  value: unknown,
  max: number,
  entry: (value: Record<string, unknown>) => T | null,
): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const list: T[] = [];
  for (const item of value as unknown[]) {
    const checked = isRecord(item) ? entry(item) : null;
    if (checked === null) return null;
    list.push(checked);
  }
  return list;
}

const isInviteTime = (value: unknown): value is number =>
  isInteger(value, 0, INVITE_MS);

function teamMembers(value: unknown): TeamMemberView[] | null {
  const members = listOf(
    value,
    MAX_TEAM_MEMBERS,
    ({ memberId, name, role, playerId }): TeamMemberView | null => {
      if (
        !isNumber(memberId) ||
        !isName(name) ||
        !isOneOf(role, TEAM_ROLES) ||
        (playerId !== undefined && !isNumber(playerId))
      ) {
        return null;
      }
      const member = { memberId, name, role };
      return playerId === undefined ? member : { ...member, playerId };
    },
  );
  const ids = new Set(members?.map((member) => member.memberId));
  return members !== null && ids.size === members.length ? members : null;
}

function teamView(value: Record<string, unknown>): TeamView | null {
  const { teamId, name, solo, you } = value;
  const members = teamMembers(value.members);
  const invited = listOf(
    value.invited,
    MAX_SHOWN_INVITED,
    ({ playerId, expiresInMs }) =>
      isNumber(playerId) && isInviteTime(expiresInMs)
        ? { playerId, expiresInMs }
        : null,
  );
  const invites = listOf(
    value.invites,
    MAX_SHOWN_INVITES,
    ({ teamId: id, team, from, expiresInMs }) =>
      isTeamId(id) && isName(team) && isName(from) && isInviteTime(expiresInMs)
        ? { teamId: id, team, from, expiresInMs }
        : null,
  );
  const notes = listOf(
    value.notes,
    MAX_TEAM_NOTES,
    ({ code, name: who }): TeamNote | null =>
      isReasonCode(code) && isName(who) ? { code, name: who } : null,
  );
  if (
    !isTeamId(teamId) ||
    !isName(name) ||
    typeof solo !== "boolean" ||
    !isNumber(you) ||
    members === null ||
    !members.some((member) => member.memberId === you) ||
    invited === null ||
    invites === null ||
    notes === null
  ) {
    return null;
  }
  return {
    type: "TeamView",
    teamId,
    name,
    solo,
    you,
    members,
    invited,
    invites,
    notes,
  };
}

// the longest target id: two i16 regions and a u16 index, with room
const MAX_TARGET_ID = 40;

// a target the wire can carry (i16 regions, u16 index) that is picked up
// (pickUp) or held (start)
function gatherTarget(value: unknown, pickUp: boolean): string | null {
  if (typeof value !== "string" || value.length > MAX_TARGET_ID) return null;
  if (!pickUp && parsePlantedId(value) !== null) return value;
  const parts = parseTargetId(value);
  if (
    parts === null ||
    parts.rx < -0x8000 ||
    parts.rx > 0x7fff ||
    parts.rz < -0x8000 ||
    parts.rz > 0x7fff ||
    parts.index > U16_MAX ||
    isPickUpKind(parts.kind) !== pickUp
  ) {
    return null;
  }
  return value;
}

function gatherOp(value: Record<string, unknown>): GatherOp | null {
  switch (value.op) {
    case "pickUp":
    case "start": {
      const target = gatherTarget(value.target, value.op === "pickUp");
      return target === null ? null : { op: value.op, target };
    }
    case "stop":
      return { op: "stop" };
    default:
      return null;
  }
}

// requests that only name a world, or a world and one of its members
function worldRequest<T extends ControlType>(type: T) {
  return (value: unknown) =>
    isRecord(value) && isRequestId(value.requestId) && isId(value.worldId)
      ? { type, requestId: value.requestId, worldId: value.worldId }
      : null;
}

function memberRequest<T extends ControlType>(type: T) {
  return (value: unknown) =>
    isRecord(value) &&
    isRequestId(value.requestId) &&
    isId(value.worldId) &&
    isId(value.memberId)
      ? {
          type,
          requestId: value.requestId,
          worldId: value.worldId,
          memberId: value.memberId,
        }
      : null;
}

// --- guards --------------------------------------------------------------------

export const controlGuards: { [T in ControlType]: ControlGuard<T> } = {
  Hello: (value) =>
    isRecord(value) && isInteger(value.protocolVersion, 0, U16_MAX)
      ? { type: "Hello", protocolVersion: value.protocolVersion }
      : null,

  Notice: (value) =>
    isRecord(value) && isReasonCode(value.code)
      ? { type: "Notice", code: value.code }
      : null,

  Result: (value) => {
    if (
      !isRecord(value) ||
      !isRequestId(value.requestId) ||
      !isReasonCode(value.code) ||
      (value.data !== undefined && !isRecord(value.data))
    ) {
      return null;
    }
    const result: Result = {
      type: "Result",
      requestId: value.requestId,
      code: value.code,
    };
    // parsed JSON, so every value in it is a JsonValue
    if (value.data !== undefined) result.data = value.data as Result["data"];
    return result;
  },

  ListWorlds: (value) =>
    isRecord(value) && isRequestId(value.requestId) && isScope(value.scope)
      ? { type: "ListWorlds", requestId: value.requestId, scope: value.scope }
      : null,

  WorldList: (value) => {
    if (
      !isRecord(value) ||
      !isRequestId(value.requestId) ||
      !isScope(value.scope) ||
      !Array.isArray(value.worlds)
    ) {
      return null;
    }
    const worlds: WorldSummary[] = [];
    for (const entry of value.worlds) {
      const world = summary(entry);
      if (!world) return null;
      worlds.push(world);
    }
    return {
      type: "WorldList",
      requestId: value.requestId,
      scope: value.scope,
      worlds,
    };
  },

  CreateWorld: (value) => {
    if (
      !isRecord(value) ||
      !isRequestId(value.requestId) ||
      !isName(value.name) ||
      !isVisibility(value.visibility)
    ) {
      return null;
    }
    const settings = settingsInput(value.settings);
    return settings
      ? {
          type: "CreateWorld",
          requestId: value.requestId,
          name: value.name,
          visibility: value.visibility,
          settings,
        }
      : null;
  },

  JoinWithCode: (value) =>
    isRecord(value) && isRequestId(value.requestId) && isInviteCode(value.code)
      ? { type: "JoinWithCode", requestId: value.requestId, code: value.code }
      : null,

  EnterWorld: worldRequest("EnterWorld"),

  LeaveWorld: (value) =>
    isRecord(value) && isRequestId(value.requestId)
      ? { type: "LeaveWorld", requestId: value.requestId }
      : null,

  UpdateWorldSettings: (value) => {
    if (
      !isRecord(value) ||
      !isRequestId(value.requestId) ||
      !isId(value.worldId)
    ) {
      return null;
    }
    const changes = settingsChanges(value.changes);
    return changes
      ? {
          type: "UpdateWorldSettings",
          requestId: value.requestId,
          worldId: value.worldId,
          changes,
        }
      : null;
  },

  CreateInvite: (value) =>
    isRecord(value) &&
    isRequestId(value.requestId) &&
    isId(value.worldId) &&
    isInteger(value.expiresInHours, 1, U16_MAX)
      ? {
          type: "CreateInvite",
          requestId: value.requestId,
          worldId: value.worldId,
          expiresInHours: value.expiresInHours,
        }
      : null,

  RevokeInvite: (value) =>
    isRecord(value) &&
    isRequestId(value.requestId) &&
    isId(value.worldId) &&
    isInviteCode(value.code)
      ? {
          type: "RevokeInvite",
          requestId: value.requestId,
          worldId: value.worldId,
          code: value.code,
        }
      : null,

  ListInvites: worldRequest("ListInvites"),

  ListMembers: (value) => {
    const request = worldRequest("ListMembers")(value);
    if (!request || !isRecord(value)) return null;
    if (value.offset === undefined) return request;
    return isInteger(value.offset, 0, U32_MAX)
      ? { ...request, offset: value.offset }
      : null;
  },

  SetWorldRole: (value) => {
    const request = memberRequest("SetWorldRole")(value);
    return request &&
      isRecord(value) &&
      isOneOf(value.role, ["admin", "player"] as const)
      ? { ...request, role: value.role }
      : null;
  },

  Kick: memberRequest("Kick"),
  Ban: memberRequest("Ban"),
  Unban: memberRequest("Unban"),
  RemoveBuildings: memberRequest("RemoveBuildings"),
  Mute: memberRequest("Mute"),
  Unmute: memberRequest("Unmute"),
  TransferOwnership: memberRequest("TransferOwnership"),

  DeleteWorld: (value) =>
    isRecord(value) &&
    isRequestId(value.requestId) &&
    isId(value.worldId) &&
    isName(value.confirmName)
      ? {
          type: "DeleteWorld",
          requestId: value.requestId,
          worldId: value.worldId,
          confirmName: value.confirmName,
        }
      : null,

  RestoreWorld: worldRequest("RestoreWorld"),

  SetDisplayName: (value) =>
    isRecord(value) && isRequestId(value.requestId) && isName(value.name)
      ? { type: "SetDisplayName", requestId: value.requestId, name: value.name }
      : null,

  QuitWorld: worldRequest("QuitWorld"),
  GetWorld: worldRequest("GetWorld"),

  GetProfile: (value) =>
    isRecord(value) && isRequestId(value.requestId)
      ? { type: "GetProfile", requestId: value.requestId }
      : null,

  SaveSettings: (value) => {
    if (!isRecord(value) || !isRequestId(value.requestId)) return null;
    const settings = userSettings(value.settings);
    return settings
      ? { type: "SaveSettings", requestId: value.requestId, settings }
      : null;
  },

  ReturnToSpawn: (value) =>
    isRecord(value) && isRequestId(value.requestId)
      ? { type: "ReturnToSpawn", requestId: value.requestId }
      : null,

  AddMapMarker: (value) =>
    isRecord(value) &&
    isRequestId(value.requestId) &&
    isInteger(value.x, I32_MIN, I32_MAX) &&
    isInteger(value.z, I32_MIN, I32_MAX) &&
    isMarkerLabel(value.label)
      ? {
          type: "AddMapMarker",
          requestId: value.requestId,
          x: value.x,
          z: value.z,
          label: value.label,
        }
      : null,

  RemoveMapMarker: (value) =>
    isRecord(value) &&
    isRequestId(value.requestId) &&
    isInteger(value.markerId, 0, U32_MAX)
      ? {
          type: "RemoveMapMarker",
          requestId: value.requestId,
          markerId: value.markerId,
        }
      : null,

  MapMarkers: (value) => {
    if (
      !isRecord(value) ||
      !Array.isArray(value.markers) ||
      value.markers.length > MAX_MARKERS
    ) {
      return null;
    }
    const markers: MapMarker[] = [];
    for (const marker of value.markers as unknown[]) {
      if (!isMapMarker(marker)) return null;
      markers.push({
        id: marker.id,
        x: marker.x,
        z: marker.z,
        label: marker.label,
      });
    }
    if (value.crates === undefined) return { type: "MapMarkers", markers };
    const crates = listOf(
      value.crates,
      MAX_SHOWN_CRATES,
      ({ entityId, x, z }): MapCrate | null =>
        isInteger(entityId, 1, U32_MAX) &&
        isInteger(x, I32_MIN, I32_MAX) &&
        isInteger(z, I32_MIN, I32_MAX)
          ? { entityId, x, z }
          : null,
    );
    return crates && { type: "MapMarkers", markers, crates };
  },

  Inventory: (value) => {
    if (!isRecord(value) || !isRequestId(value.requestId)) return null;
    const op = inventoryOp(value);
    return op ? { type: "Inventory", requestId: value.requestId, ...op } : null;
  },

  Build: (value) => {
    if (!isRecord(value) || !isRequestId(value.requestId)) return null;
    const op = buildOp(value);
    return op ? { type: "Build", requestId: value.requestId, ...op } : null;
  },

  Container: (value) => {
    if (!isRecord(value) || !isRequestId(value.requestId)) return null;
    const op = containerOp(value);
    return op ? { type: "Container", requestId: value.requestId, ...op } : null;
  },

  Team: (value) => {
    if (!isRecord(value) || !isRequestId(value.requestId)) return null;
    const op = teamOp(value);
    return op ? { type: "Team", requestId: value.requestId, ...op } : null;
  },

  TeamView: (value) => (isRecord(value) ? teamView(value) : null),

  Chat: (value) => {
    if (!isRecord(value) || !isRequestId(value.requestId)) return null;
    const op = chatOp(value);
    return op ? { type: "Chat", requestId: value.requestId, ...op } : null;
  },

  ChatMessage: (value) =>
    isRecord(value) &&
    isChatChannel(value.channel) &&
    isName(value.from) &&
    isChatText(value.text) &&
    isInteger(value.agoMs, 0, U32_MAX)
      ? {
          type: "ChatMessage",
          channel: value.channel,
          from: value.from,
          text: value.text,
          agoMs: value.agoMs,
        }
      : null,

  Player: (value) => {
    if (!isRecord(value) || !isRequestId(value.requestId)) return null;
    const op = playerOp(value);
    return op ? { type: "Player", requestId: value.requestId, ...op } : null;
  },

  Gather: (value) => {
    if (!isRecord(value) || !isRequestId(value.requestId)) return null;
    const op = gatherOp(value);
    return op ? { type: "Gather", requestId: value.requestId, ...op } : null;
  },

  Craft: (value) =>
    isRecord(value) &&
    isRequestId(value.requestId) &&
    typeof value.recipe === "string" &&
    isRecipeId(value.recipe) &&
    isInteger(value.count, 1, MAX_CRAFT_COUNT)
      ? {
          type: "Craft",
          requestId: value.requestId,
          recipe: value.recipe,
          count: value.count,
        }
      : null,

  Unlocks: (value) => {
    if (
      !isRecord(value) ||
      !isInteger(value.tier, 0, MAX_TIER) ||
      !Array.isArray(value.obtained) ||
      value.obtained.length > ITEM_IDS.length
    ) {
      return null;
    }
    const obtained: ItemId[] = [];
    for (const item of value.obtained as unknown[]) {
      if (!isItemId(item) || obtained.includes(item)) return null;
      obtained.push(item);
    }
    return { type: "Unlocks", tier: value.tier, obtained };
  },
};

function guardFor(
  type: MessageType,
): ((payload: unknown) => ControlMessage | null) | undefined {
  return (
    controlGuards as Partial<
      Record<MessageType, (payload: unknown) => ControlMessage | null>
    >
  )[type];
}

// --- codec ---------------------------------------------------------------------

// checks the message with its own guard first, so a bug on the sending side
// fails here instead of at the receiver
export function encodeControl(message: ControlMessage): Uint8Array {
  const { type, ...payload } = message;
  if (guardFor(type)?.(payload) == null) {
    throw new ProtocolError(`invalid ${type}`);
  }
  return encodeFrame(Tag[type], encodeUtf8(JSON.stringify(payload)));
}

export function decodeControl(
  tag: number,
  payload: Uint8Array,
): ControlMessage {
  const type = messageTypeOf(tag);
  const guard =
    type !== undefined && isControlTag(tag) ? guardFor(type) : undefined;
  if (type === undefined || guard === undefined) {
    throw new ProtocolError(`tag 0x${tag.toString(16)} is no control message`);
  }

  let value: unknown;
  try {
    value = JSON.parse(decodeUtf8(payload));
  } catch {
    throw new ProtocolError(`${type} is not UTF-8 JSON`);
  }

  const message = guard(value);
  if (message === null) {
    throw new ProtocolError(`malformed ${type}`);
  }
  return message;
}
