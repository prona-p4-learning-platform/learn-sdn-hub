import { type Collection, MongoClient } from "mongodb";

import {
  type ProfileRecord,
  type Store,
  type WorldChanges,
  type WorldRecord,
  definedChanges,
} from "./Store";

// The store with MONGODB_URL (spec section 8.4, #169): collections prefixed
// automata_ in the database the URL names, next to the backend's. The main
// thread and every worker have their own client (spec section 4).

type WorldDocument = Omit<WorldRecord, "worldId"> & { _id: string };
type ProfileDocument = Omit<ProfileRecord, "userId"> & { _id: string };

function toWorld({ _id, ...rest }: WorldDocument): WorldRecord {
  return { worldId: _id, ...rest };
}

export class MongoStore implements Store {
  private readonly worlds: Collection<WorldDocument>;
  private readonly profiles: Collection<ProfileDocument>;

  // the driver connects on the first operation
  constructor(private readonly client: MongoClient) {
    const db = client.db();
    this.worlds = db.collection<WorldDocument>("automata_worlds");
    this.profiles = db.collection<ProfileDocument>("automata_profiles");
  }

  // connects first, so a wrong URL fails at startup
  static async connect(url: string): Promise<MongoStore> {
    return new MongoStore(await MongoClient.connect(url));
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

  async getProfile(userId: string): Promise<ProfileRecord | null> {
    const document = await this.profiles.findOne({ _id: userId });
    return document
      ? { userId: document._id, displayName: document.displayName }
      : null;
  }

  async putProfile({ userId, ...rest }: ProfileRecord): Promise<void> {
    await this.profiles.replaceOne({ _id: userId }, rest, { upsert: true });
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}
