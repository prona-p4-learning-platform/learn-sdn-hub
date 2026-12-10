import type {
  BuildingLimits,
  ItemsOnDeath,
  UserSettings,
  Visibility,
  WorldRole,
  WorldSettings,
} from "@learn-sdn-hub/automata-core";

import type { PlayerRecord } from "./players";

export type { PlayerRecord } from "./players";

// Persistence of the world server (spec section 8.4, #169): world metadata
// (spec section 8.3), profiles, and players per world.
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
  deletedAt: Date | null; // set while the world waits for its purge (#44)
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

export interface Store {
  getWorld(worldId: string): Promise<WorldRecord | null>;
  // rejects a worldId that exists
  insertWorld(world: WorldRecord): Promise<void>;
  // fields given as undefined stay; an unknown world is ignored
  updateWorld(worldId: string, changes: WorldChanges): Promise<void>;
  // deletes the world for good, with its players (the purge, #44); an
  // unknown world is ignored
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

  close(): Promise<void>;
}

// the changes without the fields given as undefined
export function definedChanges(changes: WorldChanges): WorldChanges {
  return Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  );
}
