import {
  DEFAULT_USER_SETTINGS,
  type InviteEntry,
  type MembersData,
  type Message,
  type ReasonCode,
  type Result,
  type WorldDetails,
  type WorldList,
  hashSeedText,
} from "@learn-sdn-hub/automata-core";

import type { LobbyLimits } from "../../../src/config";
import {
  type Caller,
  Lobby,
  type LobbyRequest,
  type LobbySessions,
} from "../../../src/lobby/Lobby";
import { RateLimiter } from "../../../src/lobby/rateLimit";
import { MemoryStore } from "../../../src/store/MemoryStore";
import type { WorldChanges, WorldRecord } from "../../../src/store/Store";
import type { EnterOutcome } from "../../../src/WorkerPool";
import type { PlayerInfo } from "../../../src/worker/messages";
import { member, worldRecord } from "../../fixtures";

// The lobby's rules (Stage 1 Task 6), each with an allowed and a refused
// case, run against a MemoryStore with the pool and the sessions faked.
// Review focus: every operation checks the caller's world role (#46, #82,
// #185).

const LIMITS: LobbyLimits = {
  maxWorldsPerUser: 3,
  maxWorldRadius: 16_384,
  maxPlayersPerWorld: 64,
  maxBuildingsPerWorld: 20_000,
  deleteGraceDays: 7,
};
const DAY = 24 * 60 * 60 * 1000;
const START = new Date("2026-12-03T09:00:00Z");
const ID = /^[A-Za-z0-9_-]{16}$/; // 96 bits from the CSPRNG
const CODE =
  /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{5}$/;

type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Request = Without<LobbyRequest, "requestId">;

class FakeSessions implements LobbySessions {
  readonly entered: {
    sessionId: number;
    worldId: string;
    player: PlayerInfo;
  }[] = [];
  readonly removed: string[] = []; // "bob w1 world.kicked"
  readonly players = new Map<string, number>();
  readonly worldOf = new Map<number, string>(); // sessionId → worldId
  outcome: EnterOutcome = "ok";

  playersIn(worldId: string, exceptSessionId: number): number {
    const self = this.worldOf.get(exceptSessionId) === worldId ? 1 : 0;
    return (this.players.get(worldId) ?? 0) - self;
  }

  enter(
    sessionId: number,
    worldId: string,
    player: PlayerInfo,
  ): Promise<EnterOutcome> {
    this.entered.push({ sessionId, worldId, player });
    return Promise.resolve(this.outcome);
  }

  remove(userId: string, worldId: string, notice: ReasonCode | null): void {
    this.removed.push(`${userId} ${worldId} ${notice}`);
  }

  removeAll(worldId: string, notice: ReasonCode): void {
    this.removed.push(`* ${worldId} ${notice}`);
  }
}

let store: MemoryStore;
let sessions: FakeSessions;
let now: Date;
let limits: LobbyLimits;
let loaded: Set<string>; // worlds whose writes go to "their worker"
let writes: string[]; // "worker w1" or "here w1"
let lobby: Lobby;
let nextRequestId: number;

function makeLobby(): Lobby {
  lobby = new Lobby({
    store,
    worlds: {
      write: async (worldId, changes: WorldChanges, writeHere) => {
        if (loaded.has(worldId)) {
          writes.push(`worker ${worldId}`);
          await store.updateWorld(worldId, changes);
        } else {
          writes.push(`here ${worldId}`);
          await writeHere();
        }
      },
      playerCount: (worldId) => sessions.players.get(worldId) ?? 0,
    },
    sessions,
    limits,
    now: () => now,
    redemptions: new RateLimiter(5, 12_000, () => now.getTime()),
  });
  return lobby;
}

// users: owner, admin, admin2 and player are members of w1 (private);
// outsider is in no world; root is a platform admin
const caller = (
  userId: string,
  platformAdmin = false,
  sessionId = 1,
): Caller => ({ userId, platformAdmin, sessionId });
const owner = caller("owner");
const admin = caller("admin");
const admin2 = caller("admin2");
const player = caller("player");
const outsider = caller("outsider");
const root = caller("root", true);

function w1(overrides: Partial<WorldRecord> = {}): WorldRecord {
  return worldRecord("w1", "owner", {
    name: "Class 3b",
    members: [
      member("owner", "owner"),
      member("admin", "admin", new Date("2026-12-01T10:00:00Z")),
      member("admin2", "admin", new Date("2026-12-01T11:00:00Z")),
      member("player", "player", new Date("2026-12-01T12:00:00Z")),
    ],
    ...overrides,
  });
}

beforeEach(async () => {
  store = new MemoryStore();
  sessions = new FakeSessions();
  now = START;
  limits = { ...LIMITS };
  loaded = new Set();
  writes = [];
  nextRequestId = 1;
  for (const userId of [
    "owner",
    "admin",
    "admin2",
    "player",
    "outsider",
    "root",
  ]) {
    await store.putProfile({
      userId,
      displayName: `${userId[0].toUpperCase()}${userId.slice(1)}`,
    });
  }
  await store.insertWorld(w1());
  makeLobby();
});

async function ask(who: Caller, request: Request): Promise<Message> {
  return lobby.handle(who, { ...request, requestId: nextRequestId++ });
}

async function answer(who: Caller, request: Request): Promise<Result> {
  const message = await ask(who, request);
  if (message.type !== "Result") throw new Error(`got ${message.type}`);
  return message;
}

async function code(who: Caller, request: Request): Promise<ReasonCode> {
  return (await answer(who, request)).code;
}

async function list(who: Caller, scope: "mine" | "public"): Promise<WorldList> {
  const message = await ask(who, { type: "ListWorlds", scope });
  if (message.type !== "WorldList") throw new Error(`got ${message.type}`);
  return message;
}

async function world(worldId = "w1"): Promise<WorldRecord> {
  const found = await store.getWorld(worldId);
  if (!found) throw new Error(`no world ${worldId}`);
  return found;
}

async function createInvite(who: Caller, worldId = "w1"): Promise<InviteEntry> {
  const result = await answer(who, {
    type: "CreateInvite",
    worldId,
    expiresInHours: 24,
  });
  expect(result.code).toBe("ok");
  return result.data as unknown as InviteEntry;
}

async function members(who: Caller, offset?: number): Promise<MembersData> {
  const result = await answer(who, {
    type: "ListMembers",
    worldId: "w1",
    ...(offset === undefined ? {} : { offset }),
  });
  expect(result.code).toBe("ok");
  return result.data as unknown as MembersData;
}

function roleOf(record: WorldRecord, userId: string): string | undefined {
  return record.members.find((m) => m.userId === userId)?.role;
}

// --- Step 1: creating ----------------------------------------------------------

describe("CreateWorld (#23, #44, #45, review B5)", () => {
  async function create(
    who: Caller,
    settings: Record<string, number | string> = {},
    name = "New World",
  ): Promise<Result> {
    return answer(who, {
      type: "CreateWorld",
      name,
      visibility: "public",
      settings,
    });
  }

  it("creates a world with generated ids, the given settings and the defaults", async () => {
    const result = await create(outsider, {
      seed: 7,
      worldSize: 2,
      deposits: 0,
    });
    expect(result.code).toBe("ok");
    const { worldId } = result.data as { worldId: string };
    expect(worldId).toMatch(ID);

    const created = await world(worldId);
    expect(created).toEqual({
      worldId,
      name: "New World",
      ownerId: "outsider",
      visibility: "public",
      createdAt: START,
      lastActiveAt: START,
      settings: {
        seed: 7,
        worldSize: 2,
        relief: 1,
        biomeSize: 1,
        deposits: 0,
        surfaceResources: 1,
      },
      generatorVersion: 1,
      maxPlayers: 32,
      buildingLimits: { perPlayer: 2_000, perTeam: 6_000, perWorld: 20_000 },
      itemsOnDeath: "deathCrate",
      members: [
        {
          memberId: expect.stringMatching(ID) as string,
          userId: "outsider",
          role: "owner",
          joinedAt: START,
          appointedAt: null,
        },
      ],
      invites: [],
      bans: [],
      deletedAt: null,
    });
  });

  it("hashes a text seed in core and picks a random seed for none", async () => {
    const text = await create(outsider, { seed: "Grüße" });
    const random1 = await create(outsider);
    const random2 = await create(outsider);
    const seedOf = async (r: Result): Promise<number> =>
      (await world((r.data as { worldId: string }).worldId)).settings.seed;

    expect(await seedOf(text)).toBe(hashSeedText("Grüße"));
    expect(await seedOf(random1)).not.toBe(await seedOf(random2));
  });

  it("generates a new world id each time", async () => {
    const ids = new Set<string>();
    for (const who of [owner, admin, player]) {
      ids.add(((await create(who)).data as { worldId: string }).worldId);
    }
    expect(ids.size).toBe(3);
  });

  it("refuses a name that breaks the rules (#190)", async () => {
    expect((await create(outsider, {}, " Spaced")).code).toBe("name.invalid");
    expect((await create(outsider, {}, "World <3")).code).toBe("name.invalid");
  });

  it("refuses a world size above AUTOMATA_MAX_WORLD_RADIUS", async () => {
    limits.maxWorldRadius = 8192;
    makeLobby();
    expect((await create(outsider, { worldSize: 2 })).code).toBe(
      "settings.limit",
    );
    expect((await create(outsider, { worldSize: 1 })).code).toBe("ok");
  });

  it("lowers the default max players and building limits to the server caps", async () => {
    limits.maxPlayersPerWorld = 16;
    limits.maxBuildingsPerWorld = 5_000;
    makeLobby();
    const result = await create(outsider);
    const created = await world((result.data as { worldId: string }).worldId);

    expect(created.maxPlayers).toBe(16);
    expect(created.buildingLimits).toEqual({
      perPlayer: 2_000,
      perTeam: 5_000,
      perWorld: 5_000,
    });
  });

  it("allows AUTOMATA_MAX_WORLDS_PER_USER owned worlds; deleted ones and joined ones do not count", async () => {
    // owner owns w1; owns a deleted world and is a player elsewhere
    await store.insertWorld(worldRecord("gone", "owner", { deletedAt: START }));
    await store.insertWorld(
      worldRecord("other", "player", {
        members: [member("player", "owner"), member("owner")],
      }),
    );

    expect((await create(owner)).code).toBe("ok");
    expect((await create(owner)).code).toBe("ok");
    expect((await create(owner)).code).toBe("world.limit");
  });
});

// --- Step 2: lists ----------------------------------------------------------------

describe("ListWorlds (#42, #188, #191)", () => {
  beforeEach(async () => {
    await store.insertWorld(
      worldRecord("pub1", "outsider", {
        name: "Busy",
        visibility: "public",
        settings: { ...w1().settings, deposits: 0, surfaceResources: 0 },
      }),
    );
    await store.insertWorld(
      worldRecord("pub2", "admin", {
        name: "Quiet",
        visibility: "public",
        lastActiveAt: new Date("2026-12-02T09:00:00Z"),
        members: [member("admin", "owner"), member("player")],
      }),
    );
    await store.insertWorld(
      worldRecord("pubGone", "admin", {
        visibility: "public",
        deletedAt: START,
      }),
    );
    sessions.players.set("pub1", 5);
  });

  it("lists owned and joined worlds under mine, owned first, with the role", async () => {
    const mine = await list(admin, "mine");
    expect(mine.worlds.map((w) => [w.worldId, w.role])).toEqual([
      ["pub2", "owner"],
      ["pubGone", "owner"],
      ["w1", "admin"],
    ]);
    expect((await list(outsider, "mine")).worlds.map((w) => w.worldId)).toEqual(
      ["pub1"],
    );
  });

  it("marks a deleted world with its purge time, and drops it after the grace period", async () => {
    const gone = (await list(admin, "mine")).worlds.find(
      (w) => w.worldId === "pubGone",
    );
    expect(gone?.purgeAt).toBe(START.getTime() + 7 * DAY);

    now = new Date(START.getTime() + 7 * DAY + 1);
    expect(
      (await list(admin, "mine")).worlds.map((w) => w.worldId),
    ).not.toContain("pubGone");
  });

  it("lists public worlds with name, players and preset, most players first, nothing else", async () => {
    const result = await list(player, "public");
    expect(result.worlds).toEqual([
      {
        worldId: "pub1",
        name: "Busy",
        playerCount: 5,
        maxPlayers: 32,
        preset: "scarce",
      },
      {
        worldId: "pub2",
        name: "Quiet",
        playerCount: 0,
        maxPlayers: 32,
        preset: "standard",
      },
    ]);
    // no usernames (= user ids, #179) and no member ids
    const json = JSON.stringify(result);
    for (const userId of ["outsider", "admin", "player"]) {
      expect(json).not.toContain(`"${userId}"`);
    }
    expect(json).not.toContain('"m-');
  });

  it("never lists a private world to non-members", async () => {
    for (const who of [outsider, root]) {
      for (const scope of ["mine", "public"] as const) {
        expect(
          (await list(who, scope)).worlds.map((w) => w.worldId),
        ).not.toContain("w1");
      }
    }
  });

  it("lists at most 100 worlds (#191)", async () => {
    for (let i = 0; i < 105; i++) {
      await store.insertWorld(
        worldRecord(`many${i}`, `u${i}`, { visibility: "public" }),
      );
    }
    expect((await list(outsider, "public")).worlds).toHaveLength(100);
  });
});

// --- Step 3: invite codes ----------------------------------------------------------

describe("invite codes (#22, #26, #46, #191)", () => {
  it.each([
    ["the owner", owner],
    ["a world admin", admin],
    ["a platform admin", root],
  ])("lets %s create a code", async (_who, who) => {
    const invite = await createInvite(who);
    expect(invite.code).toMatch(CODE);
    expect(invite.expiresAt).toBe(START.getTime() + 24 * 60 * 60 * 1000);
    expect((await world()).invites[0]).toEqual({
      code: invite.code.replace(/-/g, ""),
      createdBy: who.userId,
      createdAt: START,
      expiresAt: new Date(invite.expiresAt),
      revoked: false,
    });
  });

  it.each([
    ["a player", player],
    ["a non-member", outsider],
  ])("refuses %s creating, listing or revoking codes", async (_who, who) => {
    const { code: invite } = await createInvite(owner);
    expect(
      await code(who, {
        type: "CreateInvite",
        worldId: "w1",
        expiresInHours: 1,
      }),
    ).toBe("permission.denied");
    expect(await code(who, { type: "ListInvites", worldId: "w1" })).toBe(
      "permission.denied",
    );
    expect(
      await code(who, { type: "RevokeInvite", worldId: "w1", code: invite }),
    ).toBe("permission.denied");
  });

  it("generates unguessable codes", async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 20; i++) codes.add((await createInvite(admin)).code);
    expect(codes.size).toBe(20);
  });

  it("lists the active codes to admins, soonest expiry first", async () => {
    const later = await answer(admin, {
      type: "CreateInvite",
      worldId: "w1",
      expiresInHours: 48,
    });
    const sooner = await createInvite(owner);
    const revoked = await createInvite(owner);
    await code(owner, {
      type: "RevokeInvite",
      worldId: "w1",
      code: revoked.code,
    });

    const listed = await answer(admin, { type: "ListInvites", worldId: "w1" });
    expect(listed.data).toEqual({ invites: [sooner, later.data] });
  });

  it("keeps at most 50 active codes per world (#191)", async () => {
    for (let i = 0; i < 50; i++) await createInvite(admin);
    expect(
      await code(admin, {
        type: "CreateInvite",
        worldId: "w1",
        expiresInHours: 1,
      }),
    ).toBe("invite.limit");

    now = new Date(START.getTime() + 25 * 60 * 60 * 1000); // all expired
    await createInvite(admin);
  });

  it("lets a world admin revoke a code the owner created", async () => {
    const invite = await createInvite(owner);
    expect(
      await code(admin, {
        type: "RevokeInvite",
        worldId: "w1",
        code: invite.code,
      }),
    ).toBe("ok");
    expect(
      await code(admin, {
        type: "RevokeInvite",
        worldId: "w1",
        code: invite.code,
      }),
    ).toBe("invite.invalid");
  });

  describe("JoinWithCode", () => {
    it("makes the redeemer a player, and the code works again for others", async () => {
      const invite = await createInvite(admin);
      const joined = await answer(outsider, {
        type: "JoinWithCode",
        code: invite.code,
      });
      expect(joined).toMatchObject({ code: "ok", data: { worldId: "w1" } });
      await store.putProfile({ userId: "dave", displayName: "Dave" });
      expect(
        await code(caller("dave"), { type: "JoinWithCode", code: invite.code }),
      ).toBe("ok");

      const record = await world();
      expect(roleOf(record, "outsider")).toBe("player");
      expect(roleOf(record, "dave")).toBe("player");
      const joinedMember = record.members.find((m) => m.userId === "outsider");
      expect(joinedMember?.memberId).toMatch(ID);
      // the redeemer stays a member and rejoins from the list (#46)
      expect(
        (await list(outsider, "mine")).worlds.map((w) => w.worldId),
      ).toEqual(["w1"]);
    });

    it("keeps a member's role", async () => {
      const invite = await createInvite(owner);
      expect(
        await code(admin, { type: "JoinWithCode", code: invite.code }),
      ).toBe("ok");
      expect(roleOf(await world(), "admin")).toBe("admin");
    });

    it("accepts lower case, no dashes and look-alikes", async () => {
      const invite = await createInvite(owner);
      const typed = invite.code
        .replace(/-/g, "")
        .toLowerCase()
        .replace(/0/g, "o");
      expect(await code(outsider, { type: "JoinWithCode", code: typed })).toBe(
        "ok",
      );
    });

    it.each([
      ["an unknown code", "ZZZZ-ZZZZ-ZZZZZ"],
      ["something that is no code", "hello"],
    ])("refuses %s", async (_case, typed) => {
      expect(await code(outsider, { type: "JoinWithCode", code: typed })).toBe(
        "invite.invalid",
      );
    });

    it("refuses a revoked and an expired code", async () => {
      const revoked = await createInvite(owner);
      await code(owner, {
        type: "RevokeInvite",
        worldId: "w1",
        code: revoked.code,
      });
      const expiring = await createInvite(owner);

      expect(
        await code(outsider, { type: "JoinWithCode", code: revoked.code }),
      ).toBe("invite.invalid");
      now = new Date(expiring.expiresAt);
      expect(
        await code(outsider, { type: "JoinWithCode", code: expiring.code }),
      ).toBe("invite.expired");
      expect(roleOf(await world(), "outsider")).toBeUndefined();
    });

    it("refuses a banned user (#82)", async () => {
      const invite = await createInvite(owner);
      expect(
        await code(admin, { type: "Ban", worldId: "w1", memberId: "m-player" }),
      ).toBe("ok");
      expect(
        await code(player, { type: "JoinWithCode", code: invite.code }),
      ).toBe("world.banned");
    });

    it("refuses the codes of a deleted world (#188)", async () => {
      const invite = await createInvite(owner);
      await code(owner, {
        type: "DeleteWorld",
        worldId: "w1",
        confirmName: "Class 3b",
      });
      expect(
        await code(outsider, { type: "JoinWithCode", code: invite.code }),
      ).toBe("world.deleted");
    });

    it("limits redemption per user: 5 at once, then one every 12 s (#22)", async () => {
      for (let i = 0; i < 5; i++) {
        expect(
          await code(outsider, {
            type: "JoinWithCode",
            code: "ZZZZ-ZZZZ-ZZZZZ",
          }),
        ).toBe("invite.invalid");
      }
      const invite = await createInvite(owner);
      expect(
        await code(outsider, { type: "JoinWithCode", code: invite.code }),
      ).toBe("rate.limited");
      // another user is not affected
      expect(
        await code(admin2, { type: "JoinWithCode", code: invite.code }),
      ).toBe("ok");

      now = new Date(START.getTime() + 12_000);
      expect(
        await code(outsider, { type: "JoinWithCode", code: invite.code }),
      ).toBe("ok");
    });
  });
});

// --- Step 4: entering ----------------------------------------------------------------

describe("EnterWorld (GDD section 4, #182, #184)", () => {
  async function enter(who: Caller, worldId = "w1"): Promise<ReasonCode> {
    return code(who, { type: "EnterWorld", worldId });
  }

  it("lets a member in, with their display name", async () => {
    expect(await enter(player)).toBe("ok");
    expect(sessions.entered).toEqual([
      {
        sessionId: 1,
        worldId: "w1",
        player: {
          userId: "player",
          displayName: "Player",
          platformAdmin: false,
        },
      },
    ]);
  });

  it("refuses a non-member of a private world", async () => {
    expect(await enter(outsider)).toBe("permission.denied");
    expect(sessions.entered).toEqual([]);
  });

  it("makes whoever enters a public world a member (#184)", async () => {
    await store.updateWorld("w1", { visibility: "public" });
    expect(await enter(outsider)).toBe("ok");
    expect(roleOf(await world(), "outsider")).toBe("player");
  });

  it("refuses a banned user, also in a public world", async () => {
    await store.updateWorld("w1", { visibility: "public" });
    await code(admin, { type: "Ban", worldId: "w1", memberId: "m-player" });
    expect(await enter(player)).toBe("world.banned");
  });

  it("answers world.full at max players, not counting the caller's own session", async () => {
    sessions.players.set("w1", 32);
    expect(await enter(player)).toBe("world.full");

    sessions.worldOf.set(1, "w1"); // the caller is one of the 32
    expect(await enter(player)).toBe("ok");
  });

  it("lets a platform admin into a private, full world, without making them a member (#184)", async () => {
    sessions.players.set("w1", 32);
    expect(await enter(root)).toBe("ok");
    expect(roleOf(await world(), "root")).toBeUndefined();
  });

  it("lets a banned platform admin in", async () => {
    await store.updateWorld("w1", {
      bans: [
        { userId: "root", memberId: "m-root", role: "player", bannedAt: START },
      ],
    });
    expect(await enter(root)).toBe("ok");
  });

  it("makes a platform admin a member of a public world, like everyone", async () => {
    await store.updateWorld("w1", { visibility: "public" });
    expect(await enter(root)).toBe("ok");
    expect(roleOf(await world(), "root")).toBe("player");
  });

  it("refuses a deleted world and one that does not exist", async () => {
    await store.updateWorld("w1", { deletedAt: START });
    expect(await enter(owner)).toBe("world.deleted");
    expect(await enter(owner, "w9")).toBe("world.notFound");
  });

  it("refuses a user without a display name (#182)", async () => {
    expect(await enter(caller("nameless"))).toBe("displayName.required");
  });

  it("answers what the pool answers", async () => {
    sessions.outcome = "server.busy";
    expect(await enter(player)).toBe("server.busy");
  });
});

describe("GetWorld", () => {
  it("gives members the world's details and their own member id", async () => {
    const result = await answer(player, { type: "GetWorld", worldId: "w1" });
    expect(result.code).toBe("ok");
    expect(result.data).toEqual({
      worldId: "w1",
      name: "Class 3b",
      visibility: "private",
      preset: "standard",
      settings: w1().settings,
      generatorVersion: 1,
      maxPlayers: 32,
      buildingLimits: { perPlayer: 2_000, perTeam: 6_000, perWorld: 20_000 },
      itemsOnDeath: "deathCrate",
      worldChat: true, // the record of before Task 9 has none
      playerCount: 0,
      role: "player",
      memberId: "m-player",
    } satisfies WorldDetails);
  });

  it("gives platform admins the details, without a role", async () => {
    const result = await answer(root, { type: "GetWorld", worldId: "w1" });
    expect(result.code).toBe("ok");
    expect(result.data).not.toHaveProperty("role");
  });

  it("refuses non-members", async () => {
    expect(await code(outsider, { type: "GetWorld", worldId: "w1" })).toBe(
      "permission.denied",
    );
  });
});

// --- Step 5: roles, kick, ban ------------------------------------------------------------

describe("members (#46, #82, #108, #177, #185)", () => {
  describe("ListMembers", () => {
    it("lists owner, admins, players, then banned users, by member id", async () => {
      await code(admin, { type: "Ban", worldId: "w1", memberId: "m-player" });
      const data = await members(owner);

      expect(data).toEqual({
        members: [
          {
            memberId: "m-owner",
            role: "owner",
            since: expect.any(Number) as number,
            displayName: "Owner",
            username: "owner",
          },
          {
            memberId: "m-admin",
            role: "admin",
            since: expect.any(Number) as number,
            displayName: "Admin",
            username: "admin",
          },
          {
            memberId: "m-admin2",
            role: "admin",
            since: expect.any(Number) as number,
            displayName: "Admin2",
            username: "admin2",
          },
          {
            memberId: "m-player",
            role: "player",
            since: START.getTime(),
            banned: true,
            displayName: "Player",
            username: "player",
          },
        ],
        total: 4,
      });
    });

    it("shows usernames to the owner and admins of a private world only (#108)", async () => {
      expect((await members(admin)).members[0]).toHaveProperty(
        "username",
        "owner",
      );

      await store.updateWorld("w1", { visibility: "public" });
      for (const who of [owner, admin]) {
        for (const entry of (await members(who)).members) {
          expect(entry).not.toHaveProperty("username");
        }
      }
      // platform admins always see them
      expect((await members(root)).members[0]).toHaveProperty(
        "username",
        "owner",
      );
    });

    it.each([
      ["a player", player],
      ["a non-member", outsider],
    ])("refuses %s", async (_who, who) => {
      expect(await code(who, { type: "ListMembers", worldId: "w1" })).toBe(
        "permission.denied",
      );
    });

    it("pages by 100 with the total (#191)", async () => {
      const many = Array.from({ length: 150 }, (_v, i) =>
        member(
          `p${String(i).padStart(3, "0")}`,
          "player",
          new Date(START.getTime() + i),
        ),
      );
      await store.updateWorld("w1", { members: [...w1().members, ...many] });

      const first = await members(owner);
      const second = await members(owner, 100);
      expect(first.total).toBe(154);
      expect(first.members).toHaveLength(100);
      expect(second.members).toHaveLength(54);
      expect(second.members[53].memberId).toBe("m-p149");
    });
  });

  describe("SetWorldRole", () => {
    it("lets the owner appoint and dismiss world admins, recording when (#82)", async () => {
      now = new Date("2026-12-04T09:00:00Z");
      expect(
        await code(owner, {
          type: "SetWorldRole",
          worldId: "w1",
          memberId: "m-player",
          role: "admin",
        }),
      ).toBe("ok");
      let target = (await world()).members.find((m) => m.userId === "player");
      expect(target).toMatchObject({ role: "admin", appointedAt: now });

      expect(
        await code(owner, {
          type: "SetWorldRole",
          worldId: "w1",
          memberId: "m-player",
          role: "player",
        }),
      ).toBe("ok");
      target = (await world()).members.find((m) => m.userId === "player");
      expect(target).toMatchObject({ role: "player", appointedAt: null });
    });

    it.each([
      ["a world admin", admin],
      ["a player", player],
      ["a platform admin", root],
      ["a non-member", outsider],
    ])("refuses %s", async (_who, who) => {
      expect(
        await code(who, {
          type: "SetWorldRole",
          worldId: "w1",
          memberId: "m-player",
          role: "admin",
        }),
      ).toBe("permission.denied");
      expect(roleOf(await world(), "player")).toBe("player");
    });

    it("never changes the owner's role, and knows only members", async () => {
      expect(
        await code(owner, {
          type: "SetWorldRole",
          worldId: "w1",
          memberId: "m-owner",
          role: "player",
        }),
      ).toBe("permission.denied");
      expect(
        await code(owner, {
          type: "SetWorldRole",
          worldId: "w1",
          memberId: "m-nobody",
          role: "admin",
        }),
      ).toBe("member.notFound");
    });
  });

  // who may act against whom (#82, #185)
  describe.each(["Kick", "Ban"] as const)("%s", (type) => {
    const act = (who: Caller, memberId: string): Promise<ReasonCode> =>
      code(who, { type, worldId: "w1", memberId });
    const notice = type === "Kick" ? "world.kicked" : "world.banned";

    it.each([
      ["a world admin", admin, "m-player", "player"],
      ["the owner", owner, "m-player", "player"],
      ["the owner", owner, "m-admin", "admin"],
      ["a platform admin", root, "m-admin", "admin"],
    ])("lets %s act against %s", async (_who, who, memberId, userId) => {
      expect(await act(who, memberId)).toBe("ok");
      expect(roleOf(await world(), userId)).toBeUndefined();
      expect(sessions.removed).toEqual([`${userId} w1 ${notice}`]);
    });

    it.each([
      ["a world admin", admin, "m-admin2"],
      ["a world admin", admin, "m-owner"],
      ["a player", player, "m-admin"],
      ["a non-member", outsider, "m-player"],
      ["the owner", owner, "m-owner"],
    ])("refuses %s acting against %s", async (_who, who, memberId) => {
      expect(await act(who, memberId)).toBe("permission.denied");
      expect((await world()).members).toHaveLength(4);
      expect((await world()).bans).toEqual([]);
      expect(sessions.removed).toEqual([]);
    });

    it("lets a platform admin act against the owner, who stays owner (#185)", async () => {
      expect(await act(root, "m-owner")).toBe("ok");
      const record = await world();
      expect(record.ownerId).toBe("owner");
      expect(roleOf(record, "owner")).toBe("owner");
      expect(sessions.removed).toEqual([`owner w1 ${notice}`]);
    });

    it("knows only members", async () => {
      expect(await act(admin, "m-nobody")).toBe("member.notFound");
    });

    it("refuses a player before telling whether a member id exists", async () => {
      expect(await act(player, "m-nobody")).toBe("permission.denied");
    });

    it("refuses on a deleted world", async () => {
      await store.updateWorld("w1", { deletedAt: START });
      expect(await act(admin, "m-player")).toBe("world.deleted");
    });
  });

  it("brings a kicked player back with a code, but not a banned one (#82)", async () => {
    const invite = await createInvite(owner);
    await code(admin, { type: "Kick", worldId: "w1", memberId: "m-player" });
    expect(
      await code(player, { type: "JoinWithCode", code: invite.code }),
    ).toBe("ok");
    const memberId = (await world()).members.find((m) => m.userId === "player")
      ?.memberId as string;

    await code(admin, { type: "Ban", worldId: "w1", memberId });
    expect(
      await code(player, { type: "JoinWithCode", code: invite.code }),
    ).toBe("world.banned");
  });

  it("stores a ban by user id, with the member id and role it had (#108)", async () => {
    await code(owner, { type: "Ban", worldId: "w1", memberId: "m-admin" });
    expect((await world()).bans).toEqual([
      { userId: "admin", memberId: "m-admin", role: "admin", bannedAt: START },
    ]);
  });

  it("keeps a banned owner out of the world, but owning it (#185)", async () => {
    await code(root, { type: "Ban", worldId: "w1", memberId: "m-owner" });
    expect(await code(owner, { type: "EnterWorld", worldId: "w1" })).toBe(
      "world.banned",
    );
    expect((await list(owner, "mine")).worlds[0]).toMatchObject({
      worldId: "w1",
      role: "owner",
    });
  });

  describe("Unban", () => {
    it("lets a world admin unban a player; the player comes back with a code", async () => {
      const invite = await createInvite(owner);
      await code(admin, { type: "Ban", worldId: "w1", memberId: "m-player" });
      expect(
        await code(admin2, {
          type: "Unban",
          worldId: "w1",
          memberId: "m-player",
        }),
      ).toBe("ok");
      expect((await world()).bans).toEqual([]);
      expect(roleOf(await world(), "player")).toBeUndefined();
      expect(
        await code(player, { type: "JoinWithCode", code: invite.code }),
      ).toBe("ok");
    });

    it("refuses a world admin unbanning a banned admin; the owner may", async () => {
      await code(owner, { type: "Ban", worldId: "w1", memberId: "m-admin" });
      expect(
        await code(admin2, {
          type: "Unban",
          worldId: "w1",
          memberId: "m-admin",
        }),
      ).toBe("permission.denied");
      expect(
        await code(owner, {
          type: "Unban",
          worldId: "w1",
          memberId: "m-admin",
        }),
      ).toBe("ok");
    });

    it("lets only platform admins unban the owner", async () => {
      await code(root, { type: "Ban", worldId: "w1", memberId: "m-owner" });
      expect(
        await code(owner, {
          type: "Unban",
          worldId: "w1",
          memberId: "m-owner",
        }),
      ).toBe("permission.denied");
      expect(
        await code(root, { type: "Unban", worldId: "w1", memberId: "m-owner" }),
      ).toBe("ok");
    });

    it("refuses players and unknown bans", async () => {
      await code(owner, { type: "Ban", worldId: "w1", memberId: "m-admin2" });
      expect(
        await code(player, {
          type: "Unban",
          worldId: "w1",
          memberId: "m-admin2",
        }),
      ).toBe("permission.denied");
      // before telling whether the ban exists
      expect(
        await code(player, {
          type: "Unban",
          worldId: "w1",
          memberId: "m-nobody",
        }),
      ).toBe("permission.denied");
      expect(
        await code(owner, {
          type: "Unban",
          worldId: "w1",
          memberId: "m-player",
        }),
      ).toBe("member.notFound");
    });
  });

  describe("RemoveBuildings (#82)", () => {
    const clear = (who: Caller, memberId = "m-player"): Promise<ReasonCode> =>
      code(who, { type: "RemoveBuildings", worldId: "w1", memberId });
    const banned = (memberId = "m-player", who = owner) =>
      code(who, { type: "Ban", worldId: "w1", memberId });

    it("records the banned user and the time for the world's worker", async () => {
      await banned();
      now = new Date(START.getTime() + 60_000);
      loaded.add("w1");
      writes = [];
      expect(await clear(admin)).toBe("ok");
      expect(writes).toEqual(["worker w1"]);
      expect((await world()).cleared).toEqual([{ userId: "player", at: now }]);

      const entry = (await members(owner)).members.find(
        (m) => m.memberId === "m-player",
      );
      expect(entry).toMatchObject({ banned: true, cleared: true });
    });

    it("keeps one entry per user, and starts over with a new ban", async () => {
      await store.updateWorld("w1", {
        cleared: [
          { userId: "player", at: new Date(START.getTime() - DAY) },
          { userId: "outsider", at: START },
        ],
      });
      await banned();
      const entry = async () =>
        (await members(owner)).members.find((m) => m.memberId === "m-player");
      expect(await entry()).not.toHaveProperty("cleared");
      expect(await clear(owner)).toBe("ok");
      expect((await world()).cleared).toEqual([
        { userId: "outsider", at: START },
        { userId: "player", at: START },
      ]);
    });

    it("needs a ban, and the rank that could lift it (#185)", async () => {
      expect(await clear(owner)).toBe("member.notFound"); // not banned
      await banned("m-admin");
      expect(await clear(admin2, "m-admin")).toBe("permission.denied");
      expect(await clear(player, "m-admin")).toBe("permission.denied");
      expect(await clear(outsider, "m-admin")).toBe("permission.denied");
      expect(await clear(owner, "m-admin")).toBe("ok");
      await banned("m-owner", root);
      expect(await clear(admin2, "m-owner")).toBe("permission.denied");
      expect(await clear(root, "m-owner")).toBe("ok");
    });

    it("refuses on a deleted world", async () => {
      await banned();
      await store.updateWorld("w1", { deletedAt: START });
      expect(await clear(owner)).toBe("world.deleted");
      expect((await world()).cleared).toBeUndefined();
    });
  });

  describe("Mute and Unmute (#107, #250)", () => {
    const mute = (
      who: Caller,
      memberId = "m-player",
      type: "Mute" | "Unmute" = "Mute",
    ): Promise<ReasonCode> => code(who, { type, worldId: "w1", memberId });
    const unmute = (who: Caller, memberId = "m-player") =>
      mute(who, memberId, "Unmute");
    const mutes = async () => (await world()).mutes;

    it("lets a world admin mute a player, stored by user id", async () => {
      loaded.add("w1");
      expect(await mute(admin)).toBe("ok");
      expect(writes).toEqual(["worker w1"]);
      expect(await mutes()).toEqual([{ userId: "player", mutedAt: START }]);
      const entry = async () =>
        (await members(owner)).members.find((m) => m.memberId === "m-player");
      expect(await entry()).toHaveProperty("muted", true);
      // they stay in the world
      expect(sessions.removed).toEqual([]);
      expect(await code(player, { type: "EnterWorld", worldId: "w1" })).toBe(
        "ok",
      );

      expect(await unmute(admin2)).toBe("ok");
      expect(await mutes()).toEqual([]);
      expect(await entry()).not.toHaveProperty("muted");
    });

    it("writes nothing if nothing changes", async () => {
      expect(await unmute(owner)).toBe("ok");
      expect(await mute(owner)).toBe("ok");
      now = new Date(START.getTime() + 60_000);
      expect(await mute(admin)).toBe("ok");
      expect(await mutes()).toEqual([{ userId: "player", mutedAt: START }]);
      expect(writes).toHaveLength(1);
    });

    it("goes by the ranks of kick and ban (#185)", async () => {
      expect(await mute(player, "m-admin")).toBe("permission.denied");
      expect(await mute(outsider)).toBe("permission.denied");
      expect(await mute(admin, "m-admin2")).toBe("permission.denied");
      expect(await mute(admin, "m-owner")).toBe("permission.denied");
      expect(await mute(owner, "m-owner")).toBe("permission.denied");
      expect(await mute(owner, "m-admin")).toBe("ok");
      expect(await mute(root, "m-owner")).toBe("ok");
      // nobody lifts their own, nor one of their own rank
      expect(await unmute(admin, "m-admin")).toBe("permission.denied");
      expect(await unmute(admin2, "m-admin")).toBe("permission.denied");
      expect(await unmute(owner, "m-owner")).toBe("permission.denied");
      expect(await unmute(owner, "m-admin")).toBe("ok");
      expect(await unmute(root, "m-owner")).toBe("ok");
    });

    it("lasts over leaving the world for good and coming back", async () => {
      const invite = await createInvite(owner);
      await mute(owner);
      await code(player, { type: "QuitWorld", worldId: "w1" });
      await code(player, { type: "JoinWithCode", code: invite.code });
      const back = (await members(owner)).members.find(
        (m) => m.username === "player",
      );
      expect(back).toMatchObject({ muted: true });
      expect(await unmute(owner, back?.memberId)).toBe("ok");
      expect(await mutes()).toEqual([]);
    });

    it("refuses unknown members, and on a deleted world", async () => {
      expect(await mute(owner, "m-nobody")).toBe("member.notFound");
      await store.updateWorld("w1", { deletedAt: START });
      expect(await mute(owner)).toBe("world.deleted");
      expect(await mutes()).toBeUndefined();
    });
  });

  describe("QuitWorld (#186)", () => {
    it("lets a member leave the world for good", async () => {
      sessions.worldOf.set(1, "w1");
      expect(await code(player, { type: "QuitWorld", worldId: "w1" })).toBe(
        "ok",
      );
      expect(roleOf(await world(), "player")).toBeUndefined();
      expect(sessions.removed).toEqual(["player w1 null"]);
    });

    it("refuses the owner until they transferred, and non-members", async () => {
      expect(await code(owner, { type: "QuitWorld", worldId: "w1" })).toBe(
        "permission.denied",
      );
      expect(await code(outsider, { type: "QuitWorld", worldId: "w1" })).toBe(
        "member.notFound",
      );
    });

    it("lets members dismiss a deleted world", async () => {
      await store.updateWorld("w1", { deletedAt: START });
      expect(await code(player, { type: "QuitWorld", worldId: "w1" })).toBe(
        "ok",
      );
    });
  });
});

// --- Step 6: settings ----------------------------------------------------------------

describe("UpdateWorldSettings (#87, #139, #146)", () => {
  const update = (
    who: Caller,
    changes: Extract<Request, { type: "UpdateWorldSettings" }>["changes"],
  ): Promise<ReasonCode> =>
    code(who, { type: "UpdateWorldSettings", worldId: "w1", changes });

  it("lets the owner change name, visibility, max players, building limits and items on death", async () => {
    expect(
      await update(owner, {
        name: "Class 3c",
        visibility: "public",
        maxPlayers: 64,
        buildingLimits: { perTeam: 20_000 },
        itemsOnDeath: "keepEverything",
      }),
    ).toBe("ok");

    const record = await world();
    expect(record).toEqual({
      ...w1(),
      name: "Class 3c",
      visibility: "public",
      maxPlayers: 64,
      buildingLimits: { perPlayer: 2_000, perTeam: 20_000, perWorld: 20_000 },
      itemsOnDeath: "keepEverything",
    });
  });

  it("lets the owner switch the world chat off and on (#107)", async () => {
    const shown = async () =>
      (await answer(player, { type: "GetWorld", worldId: "w1" })).data
        ?.worldChat;
    expect(await update(owner, { worldChat: false })).toBe("ok");
    expect((await world()).worldChat).toBe(false);
    expect(await shown()).toBe(false);
    expect(await update(owner, { worldChat: true })).toBe("ok");
    expect(await shown()).toBe(true);
  });

  it("writes a loaded world through its worker (#175)", async () => {
    loaded.add("w1");
    expect(await update(owner, { maxPlayers: 8 })).toBe("ok");
    expect(writes).toEqual(["worker w1"]);
    expect((await world()).maxPlayers).toBe(8);
  });

  it.each([
    ["a world admin", admin],
    ["a player", player],
    ["a platform admin", root],
    ["a non-member", outsider],
  ])("refuses %s", async (_who, who) => {
    expect(await update(who, { maxPlayers: 8 })).toBe("permission.denied");
    expect(await world()).toEqual(w1());
  });

  it("keeps changes within the server caps", async () => {
    expect(await update(owner, { maxPlayers: 65 })).toBe("settings.limit");
    expect(await update(owner, { buildingLimits: { perWorld: 20_001 } })).toBe(
      "settings.limit",
    );
    expect(await update(owner, { name: "Bad  Name" })).toBe("name.invalid");
    expect(await world()).toEqual(w1());
  });

  it("refuses changes to a deleted world", async () => {
    await store.updateWorld("w1", { deletedAt: START });
    expect(await update(owner, { maxPlayers: 8 })).toBe("world.deleted");
  });
});

// --- Step 7: transfer and deletion ------------------------------------------------------

describe("TransferOwnership (#44, #82)", () => {
  const transfer = (who: Caller, memberId: string): Promise<ReasonCode> =>
    code(who, { type: "TransferOwnership", worldId: "w1", memberId });

  it("lets the owner hand the world to a world admin, staying an admin", async () => {
    expect(await transfer(owner, "m-admin")).toBe("ok");
    const record = await world();
    expect(record.ownerId).toBe("admin");
    expect(record.members.find((m) => m.userId === "admin")).toMatchObject({
      role: "owner",
      appointedAt: null,
    });
    expect(record.members.find((m) => m.userId === "owner")).toMatchObject({
      role: "admin",
      appointedAt: START,
    });
    // now the former owner may leave
    expect(await code(owner, { type: "QuitWorld", worldId: "w1" })).toBe("ok");
  });

  it("hands the world only to a world admin", async () => {
    expect(await transfer(owner, "m-player")).toBe("member.notAdmin");
    expect(await transfer(owner, "m-nobody")).toBe("member.notFound");
  });

  it.each([
    ["a world admin", admin],
    ["a platform admin", root],
  ])("refuses %s", async (_who, who) => {
    expect(await transfer(who, "m-admin2")).toBe("permission.denied");
    expect((await world()).ownerId).toBe("owner");
  });

  it("refuses a new owner who already owns the maximum of worlds", async () => {
    for (const id of ["a1", "a2", "a3"]) {
      await store.insertWorld(worldRecord(id, "admin"));
    }
    expect(await transfer(owner, "m-admin")).toBe("world.limit");
    expect((await world()).ownerId).toBe("owner");
  });
});

describe("DeleteWorld and RestoreWorld (#44, #188)", () => {
  const remove = (who: Caller, confirmName = "Class 3b"): Promise<ReasonCode> =>
    code(who, { type: "DeleteWorld", worldId: "w1", confirmName });
  const restore = (who: Caller): Promise<ReasonCode> =>
    code(who, { type: "RestoreWorld", worldId: "w1" });

  it("deletes with the typed name, takes everyone out and keeps the world for its members", async () => {
    expect(await remove(owner)).toBe("ok");
    expect((await world()).deletedAt).toEqual(START);
    expect(sessions.removed).toEqual(["* w1 world.deleted"]);

    const seen = (await list(player, "mine")).worlds[0];
    expect(seen).toMatchObject({
      worldId: "w1",
      purgeAt: START.getTime() + 7 * DAY,
    });
    expect(await code(player, { type: "EnterWorld", worldId: "w1" })).toBe(
      "world.deleted",
    );
  });

  it("drops a deleted public world from the public list", async () => {
    await store.updateWorld("w1", { visibility: "public" });
    await remove(owner);
    expect((await list(outsider, "public")).worlds).toEqual([]);
  });

  it("needs the exact world name", async () => {
    expect(await remove(owner, "class 3b")).toBe("confirm.mismatch");
    expect((await world()).deletedAt).toBeNull();
  });

  it.each([
    ["a world admin", admin],
    ["a platform admin", root],
    ["a player", player],
  ])("refuses %s deleting or restoring", async (_who, who) => {
    expect(await remove(who)).toBe("permission.denied");
    await remove(owner);
    expect(await restore(who)).toBe("permission.denied");
    expect((await world()).deletedAt).toEqual(START);
  });

  it("lets the owner restore within the grace period", async () => {
    await remove(owner);
    now = new Date(START.getTime() + 7 * DAY);
    expect(await restore(owner)).toBe("ok");
    expect((await world()).deletedAt).toBeNull();
    expect(await restore(owner)).toBe("ok"); // nothing to restore
  });

  it("refuses restoring after the grace period", async () => {
    await remove(owner);
    now = new Date(START.getTime() + 7 * DAY + 1);
    expect(await restore(owner)).toBe("world.notFound");
  });

  it("refuses restoring when the owner already owns the maximum again", async () => {
    await remove(owner);
    for (const id of ["o1", "o2", "o3"]) {
      await store.insertWorld(worldRecord(id, "owner"));
    }
    expect(await restore(owner)).toBe("world.limit");
  });
});

// --- Step 8: display names ----------------------------------------------------------

describe("SetDisplayName (#108, #190)", () => {
  it("stores a valid name, and lets the user change it", async () => {
    const dave = caller("dave");
    expect(await code(dave, { type: "SetDisplayName", name: "Dave" })).toBe(
      "ok",
    );
    expect(await code(dave, { type: "SetDisplayName", name: "Dávid" })).toBe(
      "ok",
    );
    expect(await store.getProfile("dave")).toEqual({
      userId: "dave",
      displayName: "Dávid",
    });
  });

  it("refuses a name that breaks the rules", async () => {
    for (const name of ["dave@example.org", "  Dave", "Dave 🙂"]) {
      expect(await code(caller("dave"), { type: "SetDisplayName", name })).toBe(
        "name.invalid",
      );
    }
    expect(await store.getProfile("dave")).toBeNull();
  });
});

// --- Task 7b: profile and settings -------------------------------------------------------

describe("GetProfile and SaveSettings (#138)", () => {
  const dave = caller("dave");
  const settings = {
    ...DEFAULT_USER_SETTINGS,
    keys: { ...DEFAULT_USER_SETTINGS.keys, forward: "KeyI" },
    crouch: "toggle" as const,
    fieldOfView: 100,
  };

  it("gives the defaults and no name to a user without a profile", async () => {
    const result = await answer(dave, { type: "GetProfile" });
    expect(result).toMatchObject({
      code: "ok",
      data: { settings: DEFAULT_USER_SETTINGS },
    });
    expect(result.data).not.toHaveProperty("displayName");
  });

  it("returns the saved settings and the display name", async () => {
    expect(await code(dave, { type: "SaveSettings", settings })).toBe("ok");
    expect((await answer(dave, { type: "GetProfile" })).data).toEqual({
      settings,
    });

    await code(dave, { type: "SetDisplayName", name: "Dave" });
    expect((await answer(dave, { type: "GetProfile" })).data).toEqual({
      displayName: "Dave",
      settings,
    });
  });

  it("keeps the settings when the name changes, and the reverse", async () => {
    await code(dave, { type: "SetDisplayName", name: "Dave" });
    await code(dave, { type: "SaveSettings", settings });
    await code(dave, { type: "SetDisplayName", name: "Dávid" });
    expect(await store.getProfile("dave")).toEqual({
      userId: "dave",
      displayName: "Dávid",
      settings,
    });
  });

  it("reads stored settings it cannot check as the defaults", async () => {
    await store.putProfile({
      userId: "dave",
      displayName: "Dave",
      settings: { fieldOfView: 500 } as unknown as typeof settings,
    });
    expect((await answer(dave, { type: "GetProfile" })).data).toEqual({
      displayName: "Dave",
      settings: DEFAULT_USER_SETTINGS,
    });
  });

  it("lists a member with settings but no name without a name", async () => {
    await store.updateWorld("w1", {
      members: [...w1().members, member("dave", "player")],
    });
    await code(dave, { type: "SaveSettings", settings });
    const page = (await answer(owner, { type: "ListMembers", worldId: "w1" }))
      .data as unknown as MembersData;
    const entry = page.members.find((m) => m.username === "dave");
    expect(entry).toBeDefined();
    expect(entry).not.toHaveProperty("displayName");
  });

  it("still asks for a display name before entering with settings only", async () => {
    await store.updateWorld("w1", { visibility: "public" });
    await code(dave, { type: "SaveSettings", settings });
    expect(await code(dave, { type: "EnterWorld", worldId: "w1" })).toBe(
      "displayName.required",
    );
  });
});

describe("every world request", () => {
  it("answers world.notFound for a world that does not exist", async () => {
    for (const request of [
      { type: "GetWorld", worldId: "w9" },
      { type: "ListMembers", worldId: "w9" },
      { type: "Kick", worldId: "w9", memberId: "m-player" },
      { type: "DeleteWorld", worldId: "w9", confirmName: "x" },
    ] as Request[]) {
      expect(await code(root, request)).toBe("world.notFound");
    }
  });
});
