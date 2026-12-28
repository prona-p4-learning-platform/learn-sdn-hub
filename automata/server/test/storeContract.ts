import { DEFAULT_USER_SETTINGS } from "@learn-sdn-hub/automata-core";

import type {
  EntityRecord,
  Store,
  TeamRecord,
  WorldObjectRecord,
  WorldRecord,
} from "../src/store/Store";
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

    it("keeps mutes and the world chat's switch (Stage 3 Task 9)", async () => {
      await store.insertWorld(world);
      const mutes = [
        { userId: "bob", mutedAt: new Date("2026-12-02T10:05:00Z") },
      ];
      await store.updateWorld("w1", { mutes, worldChat: false });
      expect(await store.getWorld("w1")).toEqual({
        ...world,
        mutes,
        worldChat: false,
      });
      // lifted and on again, not missing
      await store.updateWorld("w1", { mutes: [], worldChat: true });
      expect(await store.getWorld("w1")).toMatchObject({
        mutes: [],
        worldChat: true,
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

    it("keeps team, inventory, hotbar, suit and health (Stage 3 Task 1)", async () => {
      const player = {
        ...alice,
        teamId: 3,
        inventory: [
          { slot: 0, item: "stonePickaxe", count: 1 },
          { slot: 17, item: "wood", count: 64 },
        ],
        suit: { item: "heatSuit", count: 1 },
        hotbar: 5,
        health: 100,
      };
      await store.putPlayer(player);
      expect(await store.getPlayer("w1", "alice")).toEqual(player);
      await store.putPlayer({ ...player, suit: null });
      expect((await store.getPlayer("w1", "alice"))?.suit).toBeNull();
    });

    it("reads a record from before Stage 3 without them", async () => {
      await store.putPlayer(alice);
      const stored = await store.getPlayer("w1", "alice");
      for (const field of ["teamId", "inventory", "suit", "hotbar", "health"]) {
        expect(stored).not.toHaveProperty(field);
      }
    });

    it("removes a world's players, teams and progress with the world", async () => {
      await store.putTeam(soloTeam("w1", 1, "alice"));
      await store.putTeamProgress({
        worldId: "w1",
        teamId: 1,
        obtained: ["wood"],
      });
      await store.putTeam(soloTeam("w2", 1, "alice"));
      await store.removeWorld("w1");
      expect(await store.teamsOfWorld("w1")).toEqual([]);
      expect(await store.progressOfWorld("w1")).toEqual([]);
      expect(await store.teamsOfWorld("w2")).toHaveLength(1);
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

  describe("teams and their progress (Stage 3 Task 1)", () => {
    it("has no teams or progress in a world it was not given", async () => {
      expect(await store.teamsOfWorld("w1")).toEqual([]);
      expect(await store.progressOfWorld("w1")).toEqual([]);
    });

    it("returns a world's teams, and replaces a team by its id", async () => {
      const alice = soloTeam("w1", 1, "alice");
      const bob = soloTeam("w1", 2, "bob");
      await store.putTeam(alice);
      await store.putTeam(bob);
      await store.putTeam(soloTeam("w2", 1, "carol"));
      expect(byId(await store.teamsOfWorld("w1"))).toEqual([alice, bob]);

      const renamed = { ...alice, name: "Die Schmiede" };
      await store.putTeam(renamed);
      expect(byId(await store.teamsOfWorld("w1"))).toEqual([renamed, bob]);
    });

    it("keeps a shared team's members, their names and roles (Task 7)", async () => {
      const team: TeamRecord = {
        ...soloTeam("w1", 1, "alice"),
        solo: false,
        members: [
          { userId: "alice", role: "owner", joinedAt: CREATED_AT, name: "Zoë" },
          { userId: "bob", role: "admin", joinedAt: CREATED_AT, name: "Bob" },
        ],
      };
      await store.putTeam(team);
      expect(await store.teamsOfWorld("w1")).toEqual([team]);
      const disbanded = { ...team, members: [] };
      await store.putTeam(disbanded);
      expect(await store.teamsOfWorld("w1")).toEqual([disbanded]);
    });

    it("keeps completed phases with their times (#81)", async () => {
      const progress = {
        worldId: "w1",
        teamId: 1,
        obtained: [],
        phases: [{ phase: 1, completedAt: CREATED_AT }],
      };
      await store.putTeamProgress(progress);
      expect(await store.progressOfWorld("w1")).toEqual([progress]);
    });

    it("keeps each team's obtained items, and replaces them", async () => {
      const progress = {
        worldId: "w1",
        teamId: 1,
        obtained: ["wood", "stone"],
      };
      await store.putTeamProgress(progress);
      await store.putTeamProgress({ worldId: "w2", teamId: 1, obtained: [] });
      expect(await store.progressOfWorld("w1")).toEqual([progress]);

      const more = { ...progress, obtained: ["wood", "stone", "coal"] };
      await store.putTeamProgress(more);
      expect(await store.progressOfWorld("w1")).toEqual([more]);
    });

    it("hands out copies", async () => {
      const team = soloTeam("w1", 1, "alice");
      await store.putTeam(team);
      team.name = "Changed";
      const [stored] = await store.teamsOfWorld("w1");
      stored.members.push({
        userId: "x",
        role: "member",
        joinedAt: CREATED_AT,
      });
      expect(await store.teamsOfWorld("w1")).toEqual([
        soloTeam("w1", 1, "alice"),
      ]);
    });
  });

  describe("entities and changed objects (Stage 3 Task 2)", () => {
    it("has none in a world it was not given", async () => {
      expect(await store.entitiesOfWorld("w1")).toEqual([]);
      expect(await store.worldObjectsOfWorld("w1")).toEqual([]);
    });

    it("returns a world's entities, replaces and removes them by id", async () => {
      const furnace = entityRecord("w1", 1);
      const support = {
        ...entityRecord("w1", 2),
        kind: "woodenSupport",
        height: 6,
        config: { note: "Höhe", list: [1, null, true] },
      };
      await store.putEntity(furnace);
      await store.putEntity(support);
      await store.putEntity(entityRecord("w2", 1));
      expect(byEntityId(await store.entitiesOfWorld("w1"))).toEqual([
        furnace,
        support,
      ]);

      const turned = { ...furnace, rotation: 2, teamId: 4 };
      await store.putEntity(turned);
      await store.removeEntity("w1", 2);
      await store.removeEntity("w1", 99);
      expect(await store.entitiesOfWorld("w1")).toEqual([turned]);
      expect(await store.entitiesOfWorld("w2")).toHaveLength(1);
    });

    it("keeps what a container holds and whose it is (Task 6)", async () => {
      const chest: EntityRecord = {
        ...entityRecord("w1", 1),
        kind: "woodenChest",
        config: { access: "private" },
        slots: [{ slot: 3, item: "wood", count: 40 }],
        owner: { userId: "alice", name: "Zoë" },
      };
      await store.putEntity(chest);
      expect(await store.entitiesOfWorld("w1")).toEqual([chest]);
      // open to the team again: the owner is gone from the record
      const { owner: _owner, ...rest } = chest;
      const open = { ...rest, config: {}, slots: [] };
      await store.putEntity(open);
      expect(await store.entitiesOfWorld("w1")).toEqual([open]);
    });

    it("keeps harvested objects by id, and removes them", async () => {
      const tree = objectRecord("w1", "tree:0:-1:3");
      const stone = objectRecord("w1", "stone:2:2:0");
      await store.putWorldObject(tree);
      await store.putWorldObject(stone);
      await store.putWorldObject(tree);
      await store.putWorldObject(objectRecord("w2", "tree:0:-1:3"));
      const ids = (await store.worldObjectsOfWorld("w1"))
        .map((o) => o.objectId)
        .sort();
      expect(ids).toEqual(["stone:2:2:0", "tree:0:-1:3"]);

      await store.removeWorldObject("w1", "stone:2:2:0");
      expect(await store.worldObjectsOfWorld("w1")).toEqual([tree]);
    });

    it("keeps a formation mined in part, and replaces it once harvested (Task 3)", async () => {
      const mined: WorldObjectRecord = {
        ...objectRecord("w1", "rock:4:-4:1"),
        state: "mined",
        mined: 6,
      };
      await store.putWorldObject(mined);
      expect(await store.worldObjectsOfWorld("w1")).toEqual([mined]);
      const harvested = objectRecord("w1", "rock:4:-4:1");
      await store.putWorldObject(harvested);
      expect(await store.worldObjectsOfWorld("w1")).toEqual([harvested]);
    });

    it("removes them with the world", async () => {
      await store.putEntity(entityRecord("w1", 1));
      await store.putWorldObject(objectRecord("w1", "tree:0:0:0"));
      await store.putEntity(entityRecord("w2", 1));
      await store.removeWorld("w1");
      expect(await store.entitiesOfWorld("w1")).toEqual([]);
      expect(await store.worldObjectsOfWorld("w1")).toEqual([]);
      expect(await store.entitiesOfWorld("w2")).toHaveLength(1);
    });

    it("hands out copies", async () => {
      const entity = entityRecord("w1", 1);
      await store.putEntity(entity);
      entity.config.changed = true;
      const [stored] = await store.entitiesOfWorld("w1");
      stored.x = 99;
      stored.config.read = true;
      expect(await store.entitiesOfWorld("w1")).toEqual([
        entityRecord("w1", 1),
      ]);
    });
  });
}

function entityRecord(worldId: string, entityId: number): EntityRecord {
  return {
    worldId,
    entityId,
    region: 2_147_450_879, // regionKey(-1, -1)
    kind: "furnace",
    x: -3,
    y: 12,
    z: -40,
    rotation: 1,
    height: 2,
    teamId: 1,
    builder: "alice",
    config: {},
    placedAt: CREATED_AT,
  };
}

function objectRecord(worldId: string, objectId: string): WorldObjectRecord {
  return {
    worldId,
    objectId,
    region: 2_147_516_415, // regionKey(0, -1)
    state: "harvested",
    changedAt: CREATED_AT,
  };
}

function byEntityId(entities: EntityRecord[]): EntityRecord[] {
  return [...entities].sort((a, b) => a.entityId - b.entityId);
}

function soloTeam(worldId: string, teamId: number, userId: string): TeamRecord {
  return {
    worldId,
    teamId,
    name: userId,
    solo: true,
    members: [{ userId, role: "owner", joinedAt: CREATED_AT }],
  };
}

function byId(teams: TeamRecord[]): TeamRecord[] {
  return [...teams].sort((a, b) => a.teamId - b.teamId);
}
