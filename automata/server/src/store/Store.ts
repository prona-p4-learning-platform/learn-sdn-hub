import type {
  BuildingLimits,
  EntityConfig,
  ItemsOnDeath,
  TeamRole,
  UserSettings,
  Visibility,
  WorldRole,
  WorldSettings,
} from "@learn-sdn-hub/automata-core";

import type { PlayerRecord, StoredSlot } from "./players";

export type { PlayerRecord, StoredSlot, StoredStack } from "./players";

// Persistence of the world server (spec section 8.4, #169): world metadata
// (spec section 8.3), profiles, players per world, and from Stage 3 on
// teams and their progress per world.
//
// Write ownership (#175): the main thread writes the metadata of worlds that
// are not loaded; a loaded world's worker writes everything of that world
// (WorkerPool.write). The lobby runs one request per world at a time, so the
// main thread can replace whole lists (members, invites, bans).

// a world member (#46, #177): the owner, world admins and players
export interface MemberRecord {
  memberId: string; // world-scoped, CSPRNG; what the protocol uses
  userId: string; // platform user id (#179); never leaves the server
  role: WorldRole;
  joinedAt: Date;
  appointedAt: Date | null; // when made world admin (#82); else null
}

// an invite code (#22, #26); expired and revoked codes are kept, so
// redeeming them answers invite.expired or invite.invalid
export interface InviteRecord {
  code: string; // normalized, without dashes (lobby/invites.ts)
  createdBy: string; // user id
  createdAt: Date;
  expiresAt: Date;
  revoked: boolean;
}

// a ban by user id (#108). A banned user stops being a member, except the
// owner, whom only platform admins ban (#185); memberId and role are the
// ones the user had, for Unban and its rank check.
export interface BanRecord {
  userId: string;
  memberId: string;
  role: WorldRole;
  bannedAt: Date;
}

// world metadata (spec section 8.3)
export interface WorldRecord {
  worldId: string;
  name: string;
  ownerId: string; // platform user id (#179); the member with role owner
  visibility: Visibility;
  createdAt: Date;
  // when the last player left; the creation time until someone has played
  lastActiveAt: Date;
  // fixed at creation, never changed (#23, review B5)
  settings: WorldSettings;
  generatorVersion: number;
  // changeable by the owner (#87, #139, #146)
  maxPlayers: number;
  buildingLimits: Required<BuildingLimits>;
  itemsOnDeath: ItemsOnDeath;
  members: MemberRecord[];
  invites: InviteRecord[];
  bans: BanRecord[];
  cleared?: ClearedRecord[]; // one per user; missing before Stage 3 Task 7
  mutes?: MuteRecord[]; // one per user; missing before the first (Task 9)
  worldChat?: boolean; // #107; on while missing, until the owner changes it
  deletedAt: Date | null; // set while the world waits for its purge (#44)
}

// what a banned user built for their solo team up to this time is removed
// (#82, #245): by the world's worker, at once or when the world next loads
export interface ClearedRecord {
  userId: string;
  at: Date;
}

// who may not write or ping in the world until it is lifted (#107, #250);
// by user id, so it outlasts their membership
export interface MuteRecord {
  userId: string;
  mutedAt: Date;
}

export type WorldChanges = Partial<
  Omit<WorldRecord, "worldId" | "createdAt" | "settings" | "generatorVersion">
>;

// per user: the display name (#108) and the synced settings (#138, Task
// 7b). Either may be missing: a user can save settings before choosing a
// name. Readers check both (isName, userSettings).
export interface ProfileRecord {
  userId: string;
  displayName?: string;
  settings?: UserSettings;
}

// the fields updateProfile sets; the others stay
export type ProfileChanges = Partial<Omit<ProfileRecord, "userId">>;

// a member of a team (#27, #81, #97): the join time decides what leaving
// takes along (#81)
export interface TeamMemberRecord {
  userId: string; // platform user id (#179)
  role: TeamRole;
  joinedAt: Date;
  // the display name of their last visit, for the other members (#108);
  // missing in records from before Task 7
  name?: string;
}

// a team of a world (#27, #29, automata_teams). A solo team's one member is
// its player, also while they are in a shared team (Stage 3 Task 7), which
// is the one that counts then; a disbanded team's record has no members.
export interface TeamRecord {
  worldId: string;
  teamId: number; // u32, per world
  name: string; // the rules of world names (#190)
  solo: boolean;
  members: TeamMemberRecord[];
}

// an engine phase a team completed (#63), and when: who leaves takes along
// what was completed while they were a member (#81)
export interface StoredPhase {
  phase: number;
  completedAt: Date;
}

// what a team has achieved (automata_team_progress): the items its members
// obtained (#74), by catalogue id, and its completed phases, which Stage 4
// writes first; later stages add partial deliveries (#68) and ruin state
// (#90)
export interface TeamProgressRecord {
  worldId: string;
  teamId: number;
  obtained: string[];
  phases?: StoredPhase[]; // missing without any
}

// a placed entity (automata_entities, #36, #167; Stage 3 Task 2), a ground
// pile, crate or planted sapling too (Task 6), keyed by world and entity id, indexed by region; kind and shape are checked when
// read, so a later catalogue can still read what an older one wrote
export interface EntityRecord {
  worldId: string;
  entityId: number; // u32, per world
  region: number; // regionKey of its cell (grid/cells.ts)
  kind: string; // a catalogue id (BUILDING_IDS)
  x: number; // the cell: the footprint's lowest corner after rotation
  y: number;
  z: number;
  rotation: number; // 0-3
  height: number; // cells
  teamId: number; // the team it was built for (#86)
  builder: string; // platform user id (#36, #179); never leaves the server
  config: EntityConfig;
  placedAt: Date; // also when a sapling was planted (#41)
  // what a container holds (Task 6): the slots that hold something; missing
  // in other entities, and in crates written by Task 4
  slots?: StoredSlot[];
  // whose private container it is (#28), with their display name (#32)
  owner?: { userId: string; name: string };
}

// a change to a generated object (automata_world_objects; Stage 3 Task 2):
// keyed by world and object id, indexed by region. Harvested objects stay
// gone (#20); a rock or wall formation mined in part keeps how many items
// it gave (Task 3). Planted saplings, piles and crates are entities
// (EntityRecord, Task 6).
export interface WorldObjectRecord {
  worldId: string;
  objectId: string; // gen/objects.ts: <kind>:<rx>:<rz>:<i>
  region: number; // regionKey of its generation region
  state: "harvested" | "mined";
  mined?: number; // state mined: the items taken so far
  changedAt: Date;
}

export interface Store {
  getWorld(worldId: string): Promise<WorldRecord | null>;
  // rejects a worldId that exists
  insertWorld(world: WorldRecord): Promise<void>;
  // fields given as undefined stay; an unknown world is ignored
  updateWorld(worldId: string, changes: WorldChanges): Promise<void>;
  // deletes the world for good, with its players, teams and their
  // progress, entities and changed objects (the purge, #44); an unknown
  // world is ignored
  removeWorld(worldId: string): Promise<void>;

  // worlds the user is a member of, deleted ones included
  worldsOfMember(userId: string): Promise<WorldRecord[]>;
  // public worlds that are not deleted
  publicWorlds(): Promise<WorldRecord[]>;
  // the world holding this (normalized) invite code, whatever its state
  worldByInvite(code: string): Promise<WorldRecord | null>;
  // ids of worlds deleted before the cutoff
  deletedBefore(cutoff: Date): Promise<string[]>;

  getProfile(userId: string): Promise<ProfileRecord | null>;
  // the profiles that exist, in any order
  getProfiles(userIds: readonly string[]): Promise<ProfileRecord[]>;
  // inserts or replaces
  putProfile(profile: ProfileRecord): Promise<void>;
  // sets the fields given, creating the profile if it is missing, so the
  // display name and the settings never overwrite each other
  updateProfile(userId: string, changes: ProfileChanges): Promise<void>;

  // a player in a world (#204); null before their first visit ends
  getPlayer(worldId: string, userId: string): Promise<PlayerRecord | null>;
  // inserts or replaces
  putPlayer(player: PlayerRecord): Promise<void>;

  // a world's teams and their progress, read when the world loads; written
  // by the world's worker (#175), inserted or replaced by world and team id
  teamsOfWorld(worldId: string): Promise<TeamRecord[]>;
  putTeam(team: TeamRecord): Promise<void>;
  progressOfWorld(worldId: string): Promise<TeamProgressRecord[]>;
  putTeamProgress(progress: TeamProgressRecord): Promise<void>;

  // a world's entities and changed objects, read when the world loads
  // (Stage 3 Task 2); written by the world's worker (#175), inserted or
  // replaced by world and entity or object id
  entitiesOfWorld(worldId: string): Promise<EntityRecord[]>;
  putEntity(entity: EntityRecord): Promise<void>;
  removeEntity(worldId: string, entityId: number): Promise<void>;
  worldObjectsOfWorld(worldId: string): Promise<WorldObjectRecord[]>;
  putWorldObject(object: WorldObjectRecord): Promise<void>;
  removeWorldObject(worldId: string, objectId: string): Promise<void>;

  close(): Promise<void>;
}

// the changes without the fields given as undefined
export function definedChanges(changes: WorldChanges): WorldChanges {
  return Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  );
}
