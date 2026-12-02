import {
  PURGE_INTERVAL_MS,
  purgeDeleted,
  startPurgeJob,
} from "../../../src/jobs/purgeDeleted";
import { KeyedSerial, worldKey } from "../../../src/lobby/serial";
import { MemoryStore } from "../../../src/store/MemoryStore";
import { worldRecord } from "../../fixtures";

// #44, spec section 8.2: deleted worlds are kept for the grace period, then
// a daily job deletes them for good

const DAY = 24 * 60 * 60 * 1000;
const DELETED_AT = new Date("2026-12-03T09:00:00Z");

let store: MemoryStore;
let serial: KeyedSerial;
let loaded: Set<string>;

beforeEach(async () => {
  store = new MemoryStore();
  serial = new KeyedSerial();
  loaded = new Set();
  await store.insertWorld(
    worldRecord("gone", "alice", { deletedAt: DELETED_AT }),
  );
  await store.insertWorld(worldRecord("kept", "alice"));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function options(now: Date) {
  return {
    store,
    serial,
    isLoaded: (worldId: string) => loaded.has(worldId),
    graceDays: 7,
    now: () => now,
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

describe("purgeDeleted", () => {
  it("keeps a deleted world for the grace period", async () => {
    const end = new Date(DELETED_AT.getTime() + 7 * DAY);
    expect(await purgeDeleted(options(end))).toEqual([]);
    expect(await store.getWorld("gone")).not.toBeNull();
  });

  it("deletes it for good after the grace period, and nothing else", async () => {
    const after = new Date(DELETED_AT.getTime() + 7 * DAY + 1);
    expect(await purgeDeleted(options(after))).toEqual(["gone"]);
    expect(await store.getWorld("gone")).toBeNull();
    expect(await store.getWorld("kept")).not.toBeNull();
  });

  it("leaves a world that is still loaded for the next run (#175)", async () => {
    loaded.add("gone");
    const after = new Date(DELETED_AT.getTime() + 8 * DAY);
    expect(await purgeDeleted(options(after))).toEqual([]);
    expect(await store.getWorld("gone")).not.toBeNull();
  });

  it("waits for a lobby request on the world, and spares a restored world", async () => {
    let restore: () => void = () => {};
    const restoring = serial.run(
      worldKey("gone"),
      () =>
        new Promise<void>((resolve) => {
          restore = () => {
            void store.updateWorld("gone", { deletedAt: null }).then(resolve);
          };
        }),
    );
    const after = new Date(DELETED_AT.getTime() + 8 * DAY);
    const purging = purgeDeleted(options(after));
    await settle();
    restore();
    await restoring;

    expect(await purging).toEqual([]);
    expect((await store.getWorld("gone"))?.deletedAt).toBeNull();
  });
});

describe("startPurgeJob", () => {
  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => {});
  });

  it("runs at the start and then once a day", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    let now = new Date(DELETED_AT.getTime() + 6 * DAY);
    const stop = startPurgeJob({ ...options(now), now: () => now });
    await settle();
    expect(await store.getWorld("gone")).not.toBeNull();

    now = new Date(DELETED_AT.getTime() + 7 * DAY + 1);
    jest.advanceTimersByTime(PURGE_INTERVAL_MS);
    await settle();
    expect(await store.getWorld("gone")).toBeNull();
    stop();
  });

  it("logs a failing run and keeps going", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    jest
      .spyOn(store, "deletedBefore")
      .mockRejectedValueOnce(new Error("store down"));
    const now = new Date(DELETED_AT.getTime() + 8 * DAY);
    const stop = startPurgeJob(options(now));
    await settle();
    expect(error).toHaveBeenCalledWith(
      "[automata] purging deleted worlds failed:",
      "store down",
    );

    jest.advanceTimersByTime(PURGE_INTERVAL_MS);
    await settle();
    expect(await store.getWorld("gone")).toBeNull();
    stop();
  });
});
