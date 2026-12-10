import {
  type PlayerRecord,
  type ProfileChanges,
  type ProfileRecord,
  type Store,
  type WorldChanges,
  type WorldRecord,
  definedChanges,
} from "./Store";

// The store without MONGODB_URL (spec section 8.4): development and tests;
// everything is lost on restart. It lives in the main thread; workers reach
// it through PortStore. Records are copied in and out, as a database would.
export class MemoryStore implements Store {
  private readonly worlds = new Map<string, WorldRecord>();
  private readonly profiles = new Map<string, ProfileRecord>();
  private readonly players = new Map<string, PlayerRecord>(); // by playerKey

  getWorld(worldId: string): Promise<WorldRecord | null> {
    const world = this.worlds.get(worldId);
    return Promise.resolve(world ? structuredClone(world) : null);
  }

  insertWorld(world: WorldRecord): Promise<void> {
    if (this.worlds.has(world.worldId)) {
      return Promise.reject(new Error(`world ${world.worldId} exists`));
    }
    this.worlds.set(world.worldId, structuredClone(world));
    return Promise.resolve();
  }

  updateWorld(worldId: string, changes: WorldChanges): Promise<void> {
    const world = this.worlds.get(worldId);
    if (world) {
      Object.assign(world, structuredClone(definedChanges(changes)));
    }
    return Promise.resolve();
  }

  removeWorld(worldId: string): Promise<void> {
    this.worlds.delete(worldId);
    for (const [key, player] of this.players) {
      if (player.worldId === worldId) this.players.delete(key);
    }
    return Promise.resolve();
  }

  worldsOfMember(userId: string): Promise<WorldRecord[]> {
    return this.find((world) =>
      world.members.some((member) => member.userId === userId),
    );
  }

  publicWorlds(): Promise<WorldRecord[]> {
    return this.find(
      (world) => world.visibility === "public" && world.deletedAt === null,
    );
  }

  async worldByInvite(code: string): Promise<WorldRecord | null> {
    const [world] = await this.find((world) =>
      world.invites.some((invite) => invite.code === code),
    );
    return world ?? null;
  }

  async deletedBefore(cutoff: Date): Promise<string[]> {
    const worlds = await this.find(
      (world) => world.deletedAt !== null && world.deletedAt < cutoff,
    );
    return worlds.map((world) => world.worldId);
  }

  getProfile(userId: string): Promise<ProfileRecord | null> {
    const profile = this.profiles.get(userId);
    return Promise.resolve(profile ? structuredClone(profile) : null);
  }

  getProfiles(userIds: readonly string[]): Promise<ProfileRecord[]> {
    return Promise.resolve(
      [...new Set(userIds)].flatMap((userId) => {
        const profile = this.profiles.get(userId);
        return profile ? [structuredClone(profile)] : [];
      }),
    );
  }

  putProfile(profile: ProfileRecord): Promise<void> {
    this.profiles.set(profile.userId, structuredClone(profile));
    return Promise.resolve();
  }

  updateProfile(userId: string, changes: ProfileChanges): Promise<void> {
    const defined = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    );
    this.profiles.set(
      userId,
      structuredClone({ ...this.profiles.get(userId), ...defined, userId }),
    );
    return Promise.resolve();
  }

  getPlayer(worldId: string, userId: string): Promise<PlayerRecord | null> {
    const player = this.players.get(playerKey(worldId, userId));
    return Promise.resolve(player ? structuredClone(player) : null);
  }

  putPlayer(player: PlayerRecord): Promise<void> {
    this.players.set(
      playerKey(player.worldId, player.userId),
      structuredClone(player),
    );
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }

  private find(
    matches: (world: WorldRecord) => boolean,
  ): Promise<WorldRecord[]> {
    return Promise.resolve(
      [...this.worlds.values()].filter(matches).map((w) => structuredClone(w)),
    );
  }
}

// ids never contain a line break (isId, user fields)
function playerKey(worldId: string, userId: string): string {
  return `${worldId}\n${userId}`;
}
