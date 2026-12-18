import { MongoClient } from "mongodb";

import { MongoStore } from "../../src/store/MongoStore";
import { describeEntityReload } from "../entityReload";

// Stage 3 Task 2 with MongoDB: a world's entities and harvested objects
// survive an unload and a reload, against the MongoDB that
// @shelf/jest-mongodb starts

const WORLD = "mongo-entities";
let client: MongoClient;

beforeAll(async () => {
  const url = process.env.MONGO_URL;
  if (!url) throw new Error("MongoDB url not provided (MONGO_URL).");
  client = await MongoClient.connect(url);
});

beforeEach(async () => {
  const db = client.db();
  await db.collection("automata_worlds").deleteMany({ _id: WORLD as never });
  for (const name of [
    "automata_players",
    "automata_teams",
    "automata_team_progress",
    "automata_entities",
    "automata_world_objects",
  ]) {
    await db.collection(name).deleteMany({ worldId: WORLD });
  }
});

afterAll(async () => {
  await client.close();
});

describeEntityReload(
  () => MongoStore.connect(process.env.MONGO_URL ?? ""),
  WORLD,
);
