import { MongoClient } from "mongodb";

import { MongoStore } from "../../src/store/MongoStore";
import { worldRecord } from "../fixtures";
import { describeStoreContract } from "../storeContract";

// the store with MONGODB_URL (spec section 8.4, #169), against the MongoDB
// that @shelf/jest-mongodb starts

let client: MongoClient;
let stores: MongoStore[];

beforeAll(async () => {
  const url = process.env.MONGO_URL;
  if (!url) throw new Error("MongoDB url not provided (MONGO_URL).");
  client = await MongoClient.connect(url);
});

beforeEach(async () => {
  stores = [];
  await client.db().collection("automata_worlds").deleteMany({});
  await client.db().collection("automata_profiles").deleteMany({});
  await client.db().collection("automata_players").deleteMany({});
  await client.db().collection("automata_teams").deleteMany({});
  await client.db().collection("automata_team_progress").deleteMany({});
  await client.db().collection("automata_entities").deleteMany({});
  await client.db().collection("automata_world_objects").deleteMany({});
});

afterEach(async () => {
  for (const store of stores) await store.close();
});

afterAll(async () => {
  await client.close();
});

async function makeStore(): Promise<MongoStore> {
  const store = await MongoStore.connect(process.env.MONGO_URL ?? "");
  stores.push(store);
  return store;
}

describe("MongoStore", () => {
  describeStoreContract(makeStore);

  it("keeps worlds in automata_worlds, keyed by world id", async () => {
    const store = await makeStore();
    const { worldId: _worldId, ...rest } = worldRecord("w1", "alice");
    await store.insertWorld(worldRecord("w1", "alice"));

    expect(
      await client
        .db()
        .collection("automata_worlds")
        .findOne({ _id: "w1" } as object),
    ).toEqual({ _id: "w1", ...rest });
  });

  it("indexes the lobby's queries", async () => {
    await makeStore();
    const keys = (
      await client.db().collection("automata_worlds").indexes()
    ).map((index) => index.key);

    expect(keys).toEqual(
      expect.arrayContaining([
        { "members.userId": 1 },
        { "invites.code": 1 },
        { visibility: 1, deletedAt: 1 },
        { deletedAt: 1 },
      ]),
    );
  });

  it("keeps profiles in automata_profiles, keyed by user id", async () => {
    const store = await makeStore();
    await store.putProfile({ userId: "alice", displayName: "Alice" });

    expect(
      await client
        .db()
        .collection("automata_profiles")
        .findOne({ _id: "alice" } as object),
    ).toEqual({ _id: "alice", displayName: "Alice" });
  });

  it("keeps players in automata_players, unique per world and user", async () => {
    const store = await makeStore();
    const player = {
      worldId: "w1",
      userId: "alice",
      x: 1,
      y: 2,
      z: 3,
      yaw: 4,
      updatedAt: new Date("2026-12-03T12:00:00Z"),
    };
    await store.putPlayer(player);
    await store.putPlayer({ ...player, x: 5 });

    const players = client.db().collection("automata_players");
    expect(await players.countDocuments({})).toBe(1);
    const indexes = await players.indexes();
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { worldId: 1, userId: 1 },
          unique: true,
        }),
      ]),
    );
    await expect(players.insertOne({ ...player, x: 9 })).rejects.toThrow();
  });

  it("keeps teams and their progress unique per world and team (Stage 3)", async () => {
    const store = await makeStore();
    const team = {
      worldId: "w1",
      teamId: 1,
      name: "Alice",
      solo: true,
      members: [
        {
          userId: "alice",
          role: "owner" as const,
          joinedAt: new Date("2026-12-18T10:00:00Z"),
        },
      ],
    };
    await store.putTeam(team);
    await store.putTeam({ ...team, name: "Renamed" });
    await store.putTeamProgress({ worldId: "w1", teamId: 1, obtained: [] });

    for (const name of ["automata_teams", "automata_team_progress"]) {
      const collection = client.db().collection(name);
      expect(await collection.countDocuments({})).toBe(1);
      expect(await collection.indexes()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { worldId: 1, teamId: 1 },
            unique: true,
          }),
        ]),
      );
      await expect(
        collection.insertOne({ worldId: "w1", teamId: 1 }),
      ).rejects.toThrow();
    }
  });

  it("reads what another client wrote (each worker has its own, #175)", async () => {
    const writer = await makeStore();
    const reader = await makeStore();
    await writer.putProfile({ userId: "bob", displayName: "Bob" });

    expect(await reader.getProfile("bob")).toEqual({
      userId: "bob",
      displayName: "Bob",
    });
  });
});
