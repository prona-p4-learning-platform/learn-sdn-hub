import { decodeMessage } from "@learn-sdn-hub/automata-core";

import { WorkerPool, threadSpawner } from "../../src/WorkerPool";
import { MongoStore } from "../../src/store/MongoStore";
import { worldRecord } from "../fixtures";

// a world worker thread with MongoDB: it opens its own client (spec
// section 4) and writes its loaded world itself (#175)

let store: MongoStore;
let pool: WorkerPool | undefined;

beforeEach(async () => {
  store = await MongoStore.connect(process.env.MONGO_URL ?? "");
});

afterEach(async () => {
  await pool?.close();
  await store.close();
});

async function waitFor(
  condition: () => boolean | Promise<boolean>,
  what: string,
  timeoutMs = 10_000,
): Promise<void> {
  const start = Date.now();
  while (!(await condition())) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

it("loads a world from MongoDB and records lastActiveAt on unload", async () => {
  const { createdAt } = worldRecord("mongo-w1", "alice");
  await store.insertWorld(worldRecord("mongo-w1", "alice"));

  const types: string[] = [];
  pool = new WorkerPool({
    size: 1,
    idleUnloadMs: 100,
    maxLoadedWorlds: 50,
    spawn: threadSpawner({ mongodbUrl: process.env.MONGO_URL ?? "" }),
  });
  pool.connect({
    deliver: (_worldId, _sessionIds, frame) =>
      types.push(decodeMessage(frame).type),
    malformed: () => {},
    lost: () => {},
  });

  expect(
    await pool.enter("missing", 1, {
      userId: "a",
      displayName: "A",
      platformAdmin: false,
    }),
  ).toBe("world.notFound");
  expect(
    await pool.enter("mongo-w1", 1, {
      userId: "alice",
      displayName: "Alice",
      platformAdmin: false,
    }),
  ).toBe("ok");
  await waitFor(() => types.includes("Welcome"), "Welcome");

  // a lobby change of the loaded world: the worker writes it with its own
  // client (#175)
  await pool.write("mongo-w1", { name: "Renamed" }, () =>
    Promise.reject(new Error("the main thread must not write")),
  );
  expect((await store.getWorld("mongo-w1"))?.name).toBe("Renamed");

  pool.leave("mongo-w1", 1);
  await waitFor(() => !pool?.isLoaded("mongo-w1"), "the idle unload");
  const world = await store.getWorld("mongo-w1");
  expect(world?.lastActiveAt.getTime()).toBeGreaterThan(createdAt.getTime());
}, 20_000);
