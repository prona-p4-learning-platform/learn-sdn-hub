import { DEFAULT_USER_SETTINGS } from "@learn-sdn-hub/automata-core";

import type { Store, WorldRecord } from "../src/store/Store";
import { CREATED_AT, member, worldRecord } from "./fixtures";

// What every Store does, run against the memory store and the port store
// (unit tests) and the MongoDB store (integration tests). makeStore gives an
// empty store.
export function describeStoreContract(makeStore: () => Promise<Store>): void {
  let store: Store;

  const world: WorldRecord = worldRecord("w1", "alice", {
    name: "Schmiede",
    members: [
      member("alice", "owner"),
      member("bob", "admin", new Date("2026-12-01T10:00:00Z")),
    ],
    invites: [
      {
        code: "K7QF2M9XHT4PA",
        createdBy: "alice",
        createdAt: CREATED_AT,
        expiresAt: new Date("2026-12-03T09:00:00Z"),
        revoked: false,
      },
    ],
    bans: [
      {
        userId: "mallory",
        memberId: "m-mallory",
        role: "player",
        bannedAt: new Date("2026-12-01T11:00:00Z"),
      },
    ],
  });

  beforeEach(async () => {
    store = await makeStore();
  });

  async function ids(worlds: Promise<WorldRecord[]>): Promise<string[]> {
    return (await worlds).map((w) => w.worldId).sort();
  }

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

    it("replaces lists as a whole", async () => {
      await store.insertWorld(world);
      const members = [member("alice", "owner"), member("carol")];
      await store.updateWorld("w1", { members, bans: [] });

      expect(await store.getWorld("w1")).toEqual({
        ...world,
        members,
        bans: [],
      });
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

    it("removes a world for good", async () => {
      await store.insertWorld(world);
      await store.insertWorld(worldRecord("w2", "alice"));
      await store.removeWorld("w1");
      await store.removeWorld("w9");

      expect(await store.getWorld("w1")).toBeNull();
      expect(await store.getWorld("w2")).not.toBeNull();
    });

    it("keeps its own copy", async () => {
      const given = structuredClone(world);
      await store.insertWorld(given);
      given.name = "Changed";
      given.createdAt.setFullYear(2000);
      given.members[0].role = "player";
      const read = await store.getWorld("w1");
      if (read) {
        read.name = "Changed too";
        read.members.pop();
      }

      expect(await store.getWorld("w1")).toEqual(world);
    });
  });

  describe("world queries", () => {
    beforeEach(async () => {
      await store.insertWorld(world); // alice owner, bob admin, private
      await store.insertWorld(
        worldRecord("w2", "bob", {
          visibility: "public",
          members: [member("bob", "owner"), member("carol")],
        }),
      );
      await store.insertWorld(
        worldRecord("w3", "carol", {
          visibility: "public",
          deletedAt: new Date("2026-12-02T09:00:00Z"),
          members: [member("carol", "owner"), member("bob")],
          invites: [{ ...world.invites[0], code: "AAAAAAAAAAAAA" }],
        }),
      );
    });

    it("finds the worlds a user is a member of, deleted ones included", async () => {
      expect(await ids(store.worldsOfMember("bob"))).toEqual([
        "w1",
        "w2",
        "w3",
      ]);
      expect(await ids(store.worldsOfMember("alice"))).toEqual(["w1"]);
      // a ban is no membership
      expect(await ids(store.worldsOfMember("mallory"))).toEqual([]);
    });

    it("lists the public worlds that are not deleted", async () => {
      expect(await ids(store.publicWorlds())).toEqual(["w2"]);
    });

    it("finds a world by invite code", async () => {
      expect((await store.worldByInvite("K7QF2M9XHT4PA"))?.worldId).toBe("w1");
      expect((await store.worldByInvite("AAAAAAAAAAAAA"))?.worldId).toBe("w3");
      expect(await store.worldByInvite("BBBBBBBBBBBBB")).toBeNull();
    });

    it("finds worlds deleted before a cutoff", async () => {
      expect(
        await store.deletedBefore(new Date("2026-12-02T09:00:01Z")),
      ).toEqual(["w3"]);
      expect(
        await store.deletedBefore(new Date("2026-12-02T09:00:00Z")),
      ).toEqual([]);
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

    it("returns the profiles that exist among several users", async () => {
      await store.putProfile({ userId: "alice", displayName: "Alice" });
      await store.putProfile({ userId: "bob", displayName: "Bob" });

      const profiles = await store.getProfiles(["bob", "dave", "alice", "bob"]);
      expect(profiles.sort((a, b) => a.userId.localeCompare(b.userId))).toEqual(
        [
          { userId: "alice", displayName: "Alice" },
          { userId: "bob", displayName: "Bob" },
        ],
      );
      expect(await store.getProfiles([])).toEqual([]);
    });

    // Task 7b: the display name and the settings are written apart, so
    // neither overwrites the other
    const settings = { ...DEFAULT_USER_SETTINGS, fieldOfView: 100 };

    it("updates only the fields given, and creates a missing profile", async () => {
      await store.updateProfile("alice", { settings });
      expect(await store.getProfile("alice")).toEqual({
        userId: "alice",
        settings,
      });

      await store.updateProfile("alice", { displayName: "Alice" });
      expect(await store.getProfile("alice")).toEqual({
        userId: "alice",
        displayName: "Alice",
        settings,
      });

      const changed = { ...settings, alwaysDay: true };
      await store.updateProfile("alice", { settings: changed });
      expect(await store.getProfile("alice")).toEqual({
        userId: "alice",
        displayName: "Alice",
        settings: changed,
      });
      expect(await store.getProfiles(["alice"])).toEqual([
        { userId: "alice", displayName: "Alice", settings: changed },
      ]);
    });

    it("keeps the settings apart from the caller's copy", async () => {
      const mine = { ...settings, keys: { ...settings.keys } };
      await store.updateProfile("alice", { settings: mine });
      mine.keys.forward = "KeyI";
      const stored = await store.getProfile("alice");
      expect(stored?.settings?.keys.forward).toBe("KeyW");
    });
  });

  describe("players (#204)", () => {
    const alice = {
      worldId: "w1",
      userId: "alice",
      x: -5376,
      y: 2052,
      z: 13_312,
      yaw: 4096,
      updatedAt: new Date("2026-12-03T12:00:00Z"),
    };

    it("has no player it was not given", async () => {
      expect(await store.getPlayer("w1", "alice")).toBeNull();
    });

    it("returns a stored player, and replaces it", async () => {
      await store.putPlayer(alice);
      expect(await store.getPlayer("w1", "alice")).toEqual(alice);

      const moved = { ...alice, x: 0, yaw: 0 };
      await store.putPlayer(moved);
      expect(await store.getPlayer("w1", "alice")).toEqual(moved);
    });

    it("keeps a player per world and user", async () => {
      await store.putPlayer(alice);
      await store.putPlayer({ ...alice, worldId: "w2", x: 1 });
      await store.putPlayer({ ...alice, userId: "bob", x: 2 });
      expect((await store.getPlayer("w1", "alice"))?.x).toBe(-5376);
      expect((await store.getPlayer("w2", "alice"))?.x).toBe(1);
      expect((await store.getPlayer("w1", "bob"))?.x).toBe(2);
      expect(await store.getPlayer("w2", "bob")).toBeNull();
    });

    it("keeps the explored area and the map markers (Task 7a)", async () => {
      const explored = Uint8Array.from([1, 0, 0, 0, 0xff, 0xff, 2, 0, 9]);
      const markers = [
        { id: 1, x: 0, z: 0, label: "" },
        { id: 4, x: -5376, z: 13_312, label: "Höhle 2" },
      ];
      await store.putPlayer({ ...alice, explored, markers });
      const stored = await store.getPlayer("w1", "alice");
      expect(stored?.markers).toEqual(markers);
      expect(stored?.explored).toBeInstanceOf(Uint8Array);
      expect(Array.from(stored?.explored ?? [])).toEqual(Array.from(explored));
    });

    it("reads a record from before Task 7a without them", async () => {
      await store.putPlayer(alice);
      const stored = await store.getPlayer("w1", "alice");
      expect(stored?.explored).toBeUndefined();
      expect(stored?.markers).toBeUndefined();
    });

    it("removes a world's players with the world", async () => {
      await store.insertWorld(world);
      await store.putPlayer(alice);
      await store.putPlayer({ ...alice, worldId: "w2" });
      await store.removeWorld("w1");
      expect(await store.getPlayer("w1", "alice")).toBeNull();
      expect(await store.getPlayer("w2", "alice")).not.toBeNull();
    });
  });
}
