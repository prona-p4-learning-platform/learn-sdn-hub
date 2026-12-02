import type { Store, WorldRecord } from "../src/store/Store";

// What every Store does, run against the memory store (unit tests) and the
// MongoDB store (integration tests). makeStore gives an empty store.
export function describeStoreContract(makeStore: () => Promise<Store>): void {
  let store: Store;

  const world: WorldRecord = {
    worldId: "w1",
    name: "Schmiede",
    ownerId: "alice",
    visibility: "private",
    createdAt: new Date("2026-12-01T09:00:00Z"),
    lastActiveAt: new Date("2026-12-01T09:00:00Z"),
  };

  beforeEach(async () => {
    store = await makeStore();
  });

  describe("worlds", () => {
    it("has no world it was not given", async () => {
      expect(await store.getWorld("w1")).toBeNull();
    });

    it("returns an inserted world as it was given", async () => {
      await store.insertWorld(world);
      expect(await store.getWorld("w1")).toEqual(world);
    });

    it("refuses a second world with the same id", async () => {
      await store.insertWorld(world);
      await expect(
        store.insertWorld({ ...world, name: "Other" }),
      ).rejects.toThrow();
      expect((await store.getWorld("w1"))?.name).toBe("Schmiede");
    });

    it("changes only the given fields", async () => {
      await store.insertWorld(world);
      const lastActiveAt = new Date("2026-12-02T10:05:00Z");
      await store.updateWorld("w1", { lastActiveAt });

      expect(await store.getWorld("w1")).toEqual({ ...world, lastActiveAt });
    });

    it("ignores fields given as undefined", async () => {
      await store.insertWorld(world);
      await store.updateWorld("w1", { name: undefined, visibility: "public" });

      expect(await store.getWorld("w1")).toEqual({
        ...world,
        visibility: "public",
      });
    });

    it("ignores updates of a world it does not have", async () => {
      await store.updateWorld("w9", { name: "Nowhere" });
      expect(await store.getWorld("w9")).toBeNull();
    });

    it("keeps its own copy", async () => {
      const given = { ...world, createdAt: new Date(world.createdAt) };
      await store.insertWorld(given);
      given.name = "Changed";
      given.createdAt.setFullYear(2000);
      const read = await store.getWorld("w1");
      if (read) read.name = "Changed too";

      expect(await store.getWorld("w1")).toEqual(world);
    });
  });

  describe("profiles", () => {
    it("has no profile it was not given", async () => {
      expect(await store.getProfile("alice")).toBeNull();
    });

    it("returns a stored profile, and replaces it", async () => {
      await store.putProfile({ userId: "alice", displayName: "Alice" });
      expect(await store.getProfile("alice")).toEqual({
        userId: "alice",
        displayName: "Alice",
      });

      await store.putProfile({ userId: "alice", displayName: "Älice" });
      expect(await store.getProfile("alice")).toEqual({
        userId: "alice",
        displayName: "Älice",
      });
      expect(await store.getProfile("bob")).toBeNull();
    });
  });
}
