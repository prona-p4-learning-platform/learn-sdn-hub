import { Binary, type Collection, MongoClient } from "mongodb";

import {
  type EntityRecord,
  type PlayerRecord,
  type ProfileChanges,
  type ProfileRecord,
  type Store,
  type TeamProgressRecord,
  type TeamRecord,
  type WorldChanges,
  type WorldObjectRecord,
  type WorldRecord,
  definedChanges,
} from "./Store";

// The store with MONGODB_URL (spec section 8.4, #169): collections prefixed
// automata_ in the database the URL names, next to the backend's. The main
// thread and every worker have their own client (spec section 4).

type WorldDocument = Omit<WorldRecord, "worldId"> & { _id: string };
type ProfileDocument = Omit<ProfileRecord, "userId"> & { _id: string };
// keyed by (worldId, userId), with a unique index; _id is the driver's.
// The explored area is written as bytes and read back as a BSON Binary.
type PlayerDocument = Omit<PlayerRecord, "explored"> & { explored?: Binary };
// keyed by (worldId, teamId), with unique indexes (Stage 3 Task 1)
type TeamDocument = TeamRecord;
type ProgressDocument = TeamProgressRecord;
// keyed by (worldId, entityId) and (worldId, objectId), with unique
// indexes, and indexed by region (Stage 3 Task 2)
type EntityDocument = EntityRecord;
type WorldObjectDocument = WorldObjectRecord;

function toWorld({ _id, ...rest }: WorldDocument): WorldRecord {
  return { worldId: _id, ...rest };
}

function toProfile({ _id, ...rest }: ProfileDocument): ProfileRecord {
  return { userId: _id, ...rest };
}

export class MongoStore implements Store {
  private readonly worlds: Collection<WorldDocument>;
  private readonly profiles: Collection<ProfileDocument>;
  private readonly players: Collection<PlayerDocument>;
  private readonly teams: Collection<TeamDocument>;
  private readonly progress: Collection<ProgressDocument>;
  private readonly entities: Collection<EntityDocument>;
  private readonly objects: Collection<WorldObjectDocument>;

  // the driver connects on the first operation
  constructor(private readonly client: MongoClient) {
    const db = client.db();
    this.worlds = db.collection<WorldDocument>("automata_worlds");
    this.profiles = db.collection<ProfileDocument>("automata_profiles");
    this.players = db.collection<PlayerDocument>("automata_players");
    this.teams = db.collection<TeamDocument>("automata_teams");
    this.progress = db.collection<ProgressDocument>("automata_team_progress");
    this.entities = db.collection<EntityDocument>("automata_entities");
    this.objects = db.collection<WorldObjectDocument>("automata_world_objects");
  }

  // connects first, so a wrong URL fails at startup, and creates the indexes
  // of the lobby's queries (main thread only; workers use the constructor)
  static async connect(url: string): Promise<MongoStore> {
    const store = new MongoStore(await MongoClient.connect(url));
    await store.worlds.createIndexes([
      { key: { "members.userId": 1 } },
      { key: { "invites.code": 1 } },
      { key: { visibility: 1, deletedAt: 1 } },
      { key: { deletedAt: 1 } },
    ]);
    await store.players.createIndex(
      { worldId: 1, userId: 1 },
      { unique: true },
    );
    for (const collection of [store.teams, store.progress]) {
      await collection.createIndex({ worldId: 1, teamId: 1 }, { unique: true });
    }
    await store.entities.createIndex(
      { worldId: 1, entityId: 1 },
      { unique: true },
    );
    await store.objects.createIndex(
      { worldId: 1, objectId: 1 },
      { unique: true },
    );
    for (const collection of [store.entities, store.objects]) {
      await collection.createIndex({ worldId: 1, region: 1 });
    }
    return store;
  }

  async getWorld(worldId: string): Promise<WorldRecord | null> {
    const document = await this.worlds.findOne({ _id: worldId });
    return document ? toWorld(document) : null;
  }

  async insertWorld({ worldId, ...rest }: WorldRecord): Promise<void> {
    await this.worlds.insertOne({ _id: worldId, ...rest });
  }

  async updateWorld(worldId: string, changes: WorldChanges): Promise<void> {
    const defined = definedChanges(changes);
    if (Object.keys(defined).length === 0) return;
    await this.worlds.updateOne({ _id: worldId }, { $set: defined });
  }

  async removeWorld(worldId: string): Promise<void> {
    await this.worlds.deleteOne({ _id: worldId });
    await this.players.deleteMany({ worldId });
    await this.teams.deleteMany({ worldId });
    await this.progress.deleteMany({ worldId });
    await this.entities.deleteMany({ worldId });
    await this.objects.deleteMany({ worldId });
  }

  async worldsOfMember(userId: string): Promise<WorldRecord[]> {
    const documents = await this.worlds
      .find({ "members.userId": userId })
      .toArray();
    return documents.map(toWorld);
  }

  async publicWorlds(): Promise<WorldRecord[]> {
    const documents = await this.worlds
      .find({ visibility: "public", deletedAt: null })
      .toArray();
    return documents.map(toWorld);
  }

  async worldByInvite(code: string): Promise<WorldRecord | null> {
    const document = await this.worlds.findOne({ "invites.code": code });
    return document ? toWorld(document) : null;
  }

  async deletedBefore(cutoff: Date): Promise<string[]> {
    const documents = await this.worlds
      .find(
        { deletedAt: { $ne: null, $lt: cutoff } },
        { projection: { _id: 1 } },
      )
      .toArray();
    return documents.map((document) => document._id);
  }

  async getProfile(userId: string): Promise<ProfileRecord | null> {
    const document = await this.profiles.findOne({ _id: userId });
    return document ? toProfile(document) : null;
  }

  async getProfiles(userIds: readonly string[]): Promise<ProfileRecord[]> {
    if (userIds.length === 0) return [];
    const documents = await this.profiles
      .find({ _id: { $in: [...new Set(userIds)] } })
      .toArray();
    return documents.map(toProfile);
  }

  async putProfile({ userId, ...rest }: ProfileRecord): Promise<void> {
    await this.profiles.replaceOne({ _id: userId }, rest, { upsert: true });
  }

  async updateProfile(userId: string, changes: ProfileChanges): Promise<void> {
    const defined = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    );
    await this.profiles.updateOne(
      { _id: userId },
      { $set: defined },
      { upsert: true },
    );
  }

  async getPlayer(
    worldId: string,
    userId: string,
  ): Promise<PlayerRecord | null> {
    const document = await this.players.findOne(
      { worldId, userId },
      { projection: { _id: 0 } },
    );
    if (document === null) return null;
    const { explored, ...rest } = document;
    // the driver hands bytes back as a BSON Binary
    return explored === undefined
      ? rest
      : { ...rest, explored: new Uint8Array(explored.value()) };
  }

  async putPlayer({ explored, ...rest }: PlayerRecord): Promise<void> {
    await this.players.replaceOne(
      { worldId: rest.worldId, userId: rest.userId },
      explored === undefined
        ? rest
        : { ...rest, explored: new Binary(explored) },
      { upsert: true },
    );
  }

  async teamsOfWorld(worldId: string): Promise<TeamRecord[]> {
    return this.teams.find({ worldId }, { projection: { _id: 0 } }).toArray();
  }

  async putTeam(team: TeamRecord): Promise<void> {
    await this.teams.replaceOne(
      { worldId: team.worldId, teamId: team.teamId },
      team,
      { upsert: true },
    );
  }

  async progressOfWorld(worldId: string): Promise<TeamProgressRecord[]> {
    return this.progress
      .find({ worldId }, { projection: { _id: 0 } })
      .toArray();
  }

  async putTeamProgress(progress: TeamProgressRecord): Promise<void> {
    await this.progress.replaceOne(
      { worldId: progress.worldId, teamId: progress.teamId },
      progress,
      { upsert: true },
    );
  }

  async entitiesOfWorld(worldId: string): Promise<EntityRecord[]> {
    return this.entities
      .find({ worldId }, { projection: { _id: 0 } })
      .toArray();
  }

  async putEntity(entity: EntityRecord): Promise<void> {
    await this.entities.replaceOne(
      { worldId: entity.worldId, entityId: entity.entityId },
      entity,
      { upsert: true },
    );
  }

  async removeEntity(worldId: string, entityId: number): Promise<void> {
    await this.entities.deleteOne({ worldId, entityId });
  }

  async worldObjectsOfWorld(worldId: string): Promise<WorldObjectRecord[]> {
    return this.objects.find({ worldId }, { projection: { _id: 0 } }).toArray();
  }

  async putWorldObject(object: WorldObjectRecord): Promise<void> {
    await this.objects.replaceOne(
      { worldId: object.worldId, objectId: object.objectId },
      object,
      { upsert: true },
    );
  }

  async removeWorldObject(worldId: string, objectId: string): Promise<void> {
    await this.objects.deleteOne({ worldId, objectId });
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}
