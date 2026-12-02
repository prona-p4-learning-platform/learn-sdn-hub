import { MongoClient } from "mongodb";

import { MongoStore } from "../../src/store/MongoStore";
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
    const createdAt = new Date("2026-12-01T09:00:00Z");
    await store.insertWorld({
      worldId: "w1",
      name: "Schmiede",
      ownerId: "alice",
      visibility: "public",
      createdAt,
      lastActiveAt: createdAt,
    });

    expect(
      await client
        .db()
        .collection("automata_worlds")
        .findOne({ _id: "w1" } as object),
    ).toEqual({
      _id: "w1",
      name: "Schmiede",
      ownerId: "alice",
      visibility: "public",
      createdAt,
      lastActiveAt: createdAt,
    });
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
