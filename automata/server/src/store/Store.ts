import type { Visibility } from "@learn-sdn-hub/automata-core";

// Persistence of the world server (spec section 8.4, #169). Stage 1 Task 5
// keeps world metadata and profiles; Task 6 adds members, roles, invite
// codes, bans, settings and deletion state to the world.
//
// Write ownership (#175): the main thread writes the metadata of worlds that
// are not loaded; a loaded world's worker writes everything of that world.

// world metadata (spec section 8.3)
export interface WorldRecord {
  worldId: string;
  name: string;
  ownerId: string; // platform user id (#179)
  visibility: Visibility;
  createdAt: Date;
  // when the last player left; the creation time until someone has played
  lastActiveAt: Date;
}

export type WorldChanges = Partial<Omit<WorldRecord, "worldId" | "createdAt">>;

// per user (#108)
export interface ProfileRecord {
  userId: string;
  displayName: string;
}

export interface Store {
  getWorld(worldId: string): Promise<WorldRecord | null>;
  // rejects a worldId that exists
  insertWorld(world: WorldRecord): Promise<void>;
  // fields given as undefined stay; an unknown world is ignored
  updateWorld(worldId: string, changes: WorldChanges): Promise<void>;

  getProfile(userId: string): Promise<ProfileRecord | null>;
  // inserts or replaces
  putProfile(profile: ProfileRecord): Promise<void>;

  close(): Promise<void>;
}

// the changes without the fields given as undefined
export function definedChanges(changes: WorldChanges): WorldChanges {
  return Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  );
}
