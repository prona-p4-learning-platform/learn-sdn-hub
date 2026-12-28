import {
  type BuildOp,
  type BuildingId,
  CRATE_KIND,
  type ContainerOp,
  type ContainerView,
  type GridCell,
  INVITE_MS,
  type Message,
  type Result,
  type Slots,
  type TeamOp,
  type TeamView,
  createTerrain,
  decodeMessage,
  emptySlots,
  regionCoords,
  regionOfCell,
  slotItems,
  teamPreview,
} from "@learn-sdn-hub/automata-core";

import type {
  BanRecord,
  EntityRecord,
  PlayerRecord,
  StoredSlot,
  TeamMemberRecord,
  TeamProgressRecord,
  TeamRecord,
} from "../../../src/store/Store";
import {
  type RuntimeOptions,
  type RuntimeWorld,
  WorldRuntime,
} from "../../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../../fixtures";

// Stage 3 Task 7 in a loaded world: invitations (#46, #243), joining and
// leaving (#33, #37, #81, #86, #93, #97, #242), and what a ban does (#82,
// #245). Erin owns the world; everyone else plays. Unless a test stores a
// team, everyone starts in their own solo team.

const M = 256;
const HOUR = 3_600_000;
const world = worldRecord("w1", "erin");
const terrain = createTerrain(world.settings, world.generatorVersion);
const NOW = CREATED_AT.getTime() + 10 * HOUR;
const { spawn } = terrain;
const px = Math.floor(spawn.x / M);
const py = Math.floor(spawn.y / M);
const pz = Math.floor(spawn.z / M);
const beside = (dx = 2, dz = 0): GridCell => ({
  x: px + dx,
  y: py,
  z: pz + dz,
});

const SESSIONS = { alice: 1, bob: 2, carol: 3, dave: 4, erin: 5 } as const;
type Name = keyof typeof SESSIONS;
const display = (name: Name) => name[0].toUpperCase() + name.slice(1);

let sent: { to: number[]; message: Message }[];
let clock: number;
let runtime: WorldRuntime;
let teams: Map<number, TeamRecord>;
let progress: Map<number, TeamProgressRecord>;
let entities: Map<number, EntityRecord>;

function start(
  options: RuntimeOptions = {},
  overrides: Partial<RuntimeWorld> = {},
) {
  runtime?.stop();
  sent = [];
  runtime = new WorldRuntime(
    { ...world, ...overrides },
    (sessionIds, frame) =>
      sent.push({ to: [...sessionIds], message: decodeMessage(frame) }),
    () => clock,
    () => {},
    {
      saveTeam: (team) => teams.set(team.teamId, team),
      saveProgress: (entry) => progress.set(entry.teamId, entry),
      saveEntity: (entity) => entities.set(entity.entityId, entity),
      deleteEntity: (_, entityId) => entities.delete(entityId),
      random: () => 0,
      ...options,
    },
  );
}

// the world as it comes back from the store
function reload(overrides: Partial<RuntimeWorld> = {}) {
  runtime.flush();
  start(
    {
      teams: [...teams.values()],
      progress: [...progress.values()],
      entities: [...entities.values()],
    },
    overrides,
  );
}

beforeEach(() => {
  clock = NOW;
  teams = new Map();
  progress = new Map();
  entities = new Map();
  start();
});

afterEach(() => runtime.stop());

const slots = (...stacks: [string, number][]): StoredSlot[] =>
  stacks.map(([item, count], slot) => ({ slot, item, count }));

function join(name: Name, inventory: StoredSlot[] = []): number {
  const record: PlayerRecord = {
    worldId: "w1",
    userId: name,
    ...spawn,
    inventory,
    updatedAt: new Date(clock),
  };
  runtime.join(
    SESSIONS[name],
    { userId: name, displayName: display(name), platformAdmin: false },
    record,
  );
  return SESSIONS[name];
}

function messages<T extends Message["type"]>(
  sessionId: number,
  type: T,
): Extract<Message, { type: T }>[] {
  return sent
    .filter((s) => s.to.includes(sessionId) && s.message.type === type)
    .map((s) => s.message as Extract<Message, { type: T }>);
}

let nextRequestId = 1;

// every request a second after the last, past the action limit
function request(sessionId: number, send: (requestId: number) => void): Result {
  clock += 1000;
  const requestId = nextRequestId++;
  send(requestId);
  const result = messages(sessionId, "Result").find(
    (r) => r.requestId === requestId,
  );
  if (!result) throw new Error("no answer");
  return result;
}

const ask = (name: Name, op: TeamOp) =>
  request(SESSIONS[name], (requestId) =>
    runtime.team(SESSIONS[name], { type: "Team", requestId, ...op }),
  );
const container = (name: Name, op: ContainerOp) =>
  request(SESSIONS[name], (requestId) =>
    runtime.container(SESSIONS[name], { type: "Container", requestId, ...op }),
  );
const build = (name: Name, op: BuildOp) =>
  request(SESSIONS[name], (requestId) =>
    runtime.build(SESSIONS[name], { type: "Build", requestId, ...op }),
  );

const view = (name: Name): TeamView =>
  messages(SESSIONS[name], "TeamView").at(-1) as TeamView;
const roles = (name: Name): string[] =>
  view(name).members.map((m) => `${m.name} ${m.role}`);
const memberId = (viewer: Name, name: Name): number =>
  view(viewer).members.find((m) => m.name === display(name))
    ?.memberId as number;
const playerId = (name: Name): number =>
  messages(SESSIONS[name], "Welcome")[0].playerId;

// invites the guest and has them accept
function team(host: Name, ...guests: Name[]): void {
  for (const guest of guests) {
    const invited = ask(host, { op: "invite", playerId: playerId(guest) });
    expect(invited.code).toBe("ok");
    const { teamId } = view(host);
    expect(ask(guest, { op: "accept", teamId, confirm: true }).code).toBe("ok");
  }
}

function put(
  kind: BuildingId,
  name: Name,
  cell = beside(),
  held?: Slots,
): number {
  const entity = runtime.placeEntity({
    kind,
    cell,
    rotation: 0,
    teamId: view(name).teamId,
    builder: name,
    slots: held,
  });
  if (entity === null) throw new Error("occupied");
  return entity.entityId;
}

function chest(name: Name, cell = beside(), wood = 0): number {
  const held = emptySlots("woodenChest");
  if (wood > 0) held[0] = { item: "wood", count: wood };
  return put("woodenChest", name, cell, held);
}

const teamOfEntity = (entityId: number) =>
  runtime.entities.get(entityId)?.teamId;

const member = (
  userId: Name,
  role: TeamMemberRecord["role"],
  joinedAt = CREATED_AT,
): TeamMemberRecord => ({ userId, role, joinedAt, name: display(userId) });

const stored = (teamId: number, members: TeamMemberRecord[]): TeamRecord => ({
  worldId: "w1",
  teamId,
  name: "Die Schmiede",
  solo: false,
  members,
});

const ban = (userId: Name, bannedAt: Date): BanRecord => ({
  userId,
  memberId: `m-${userId}`,
  role: "player",
  bannedAt,
});

describe("TeamView", () => {
  it("shows a player their solo team after Welcome", () => {
    join("alice");
    expect(messages(1, "TeamView")).toEqual([
      {
        type: "TeamView",
        teamId: 1,
        name: "Alice",
        solo: true,
        you: 1,
        members: [
          {
            memberId: 1,
            name: "Alice",
            role: "owner",
            playerId: playerId("alice"),
          },
        ],
        invited: [],
        invites: [],
        notes: [],
      },
    ]);
    // nobody else's team, and never a user id (#108)
    join("bob");
    expect(messages(1, "TeamView")).toHaveLength(1);
    expect(JSON.stringify(view("bob"))).not.toContain('"bob"');
  });

  it("shows members who enter and leave the world", () => {
    join("alice");
    join("bob");
    team("alice", "bob");
    runtime.leave(2);
    expect(view("alice").members[1]).toEqual({
      memberId: memberId("alice", "bob"),
      name: "Bob",
      role: "member",
    });
    sent = sent.filter((s) => !s.to.includes(2));
    join("bob");
    expect(view("alice").members[1].playerId).toBe(playerId("bob"));
    expect(view("bob").teamId).toBe(view("alice").teamId);
  });
});

describe("invitations (#46)", () => {
  beforeEach(() => {
    join("alice");
    join("bob");
    join("carol");
  });

  it("reach only the invited player, and the team's owner sees them", () => {
    const invite: TeamOp = { op: "invite", playerId: playerId("bob") };
    expect(ask("alice", invite).code).toBe("ok");
    expect(view("bob").invites).toEqual([
      { teamId: 1, team: "Alice", from: "Alice", expiresInMs: INVITE_MS },
    ]);
    expect(view("alice").invited).toEqual([
      { playerId: playerId("bob"), expiresInMs: INVITE_MS },
    ]);
    expect(messages(3, "TeamView")).toHaveLength(1);
    // the team is still a solo team (#242)
    expect(view("alice").solo).toBe(true);
  });

  it("expire after 5 minutes", () => {
    ask("alice", { op: "invite", playerId: playerId("bob") });
    clock += INVITE_MS - 1;
    runtime.step();
    expect(view("bob").invites).toHaveLength(1);
    clock += 1;
    runtime.step();
    expect(view("bob").invites).toEqual([]);
    expect(view("alice").invited).toEqual([]);
    expect(ask("bob", { op: "accept", teamId: 1, confirm: true }).code).toBe(
      "team.noInvite",
    );
    expect(view("bob").solo).toBe(true);
  });

  it("are renewed by inviting again, not doubled", () => {
    ask("alice", { op: "invite", playerId: playerId("bob") });
    clock += 60_000;
    ask("alice", { op: "invite", playerId: playerId("bob") });
    expect(view("bob").invites).toHaveLength(1);
    expect(view("bob").invites[0].expiresInMs).toBe(INVITE_MS);
  });

  it("end when either player leaves the world", () => {
    ask("alice", { op: "invite", playerId: playerId("bob") });
    ask("carol", { op: "invite", playerId: playerId("bob") });
    expect(view("bob").invites.map((i) => i.team)).toEqual(["Carol", "Alice"]);
    runtime.leave(1);
    expect(view("bob").invites.map((i) => i.team)).toEqual(["Carol"]);
    runtime.leave(2);
    expect(view("carol").invited).toEqual([]);
  });

  it("can be declined, once", () => {
    ask("alice", { op: "invite", playerId: playerId("bob") });
    expect(ask("bob", { op: "decline", teamId: 1 }).code).toBe("ok");
    expect(view("bob").invites).toEqual([]);
    expect(view("alice").invited).toEqual([]);
    expect(ask("bob", { op: "decline", teamId: 1 }).code).toBe("team.noInvite");
  });

  it("belong to the player they were sent to", () => {
    ask("alice", { op: "invite", playerId: playerId("bob") });
    for (const op of ["accept", "decline"] as const) {
      expect(ask("carol", { op, teamId: 1 }).code).toBe("team.noInvite");
    }
    expect(view("bob").invites).toHaveLength(1);
  });

  it("are refused for strangers, teammates and players in another team (#243)", () => {
    const invite = (from: Name, to: Name) =>
      ask(from, { op: "invite", playerId: playerId(to) }).code;
    expect(ask("alice", { op: "invite", playerId: 99 }).code).toBe(
      "team.notFound",
    );
    expect(invite("alice", "alice")).toBe("team.member");
    team("alice", "bob");
    expect(invite("alice", "bob")).toBe("team.member");
    expect(invite("carol", "bob")).toBe("team.inTeam");
    expect(invite("carol", "alice")).toBe("team.inTeam");
    // a member does not invite, an admin does
    expect(invite("bob", "carol")).toBe("permission.denied");
    const role: TeamOp = {
      op: "setRole",
      memberId: memberId("alice", "bob"),
      role: "admin",
    };
    expect(ask("alice", role).code).toBe("ok");
    expect(invite("bob", "carol")).toBe("ok");
    // and no longer once they are a member again
    ask("alice", { ...role, role: "member" });
    expect(view("carol").invites).toEqual([]);
  });

  it("to and from a player end when they join another team", () => {
    join("dave");
    ask("bob", { op: "invite", playerId: playerId("carol") });
    ask("dave", { op: "invite", playerId: playerId("bob") });
    team("alice", "bob");
    expect(view("bob").invites).toEqual([]);
    expect(view("carol").invites).toEqual([]);
    expect(view("dave").invited).toEqual([]);
  });

  it("count towards the 10 actions a second (#52)", () => {
    const codes = Array.from({ length: 11 }, (_, i) => {
      runtime.team(1, {
        type: "Team",
        requestId: 1000 + i,
        op: "invite",
        playerId: playerId("bob"),
      });
      return messages(1, "Result").at(-1)?.code;
    });
    expect(codes.filter((code) => code === "ok")).toHaveLength(10);
    expect(codes.at(-1)).toBe("rate.limited");
  });
});

describe("joining (#86, #242)", () => {
  it("asks first, with what stays behind (#68)", () => {
    join("alice");
    join("bob");
    put("furnace", "bob");
    put("woodenChest", "bob", beside(-3));
    ask("alice", { op: "invite", playerId: playerId("bob") });
    const answer = ask("bob", { op: "accept", teamId: 1 });
    expect(answer.code).toBe("team.confirm");
    expect(teamPreview(answer.data)).toEqual({
      disbands: false,
      staying: 2,
      returning: 0,
      chests: 0,
      phases: [],
    });
    expect(view("bob").solo).toBe(true);
    expect(view("bob").invites).toHaveLength(1);
  });

  it("turns the inviter's team into a shared one with both unlocks (#47)", () => {
    join("alice", slots(["stone", 1]));
    join("bob", slots(["coal", 1]));
    const bench = put("workbench", "alice");
    team("alice", "bob");
    for (const name of ["alice", "bob"] as const) {
      expect(view(name)).toMatchObject({ teamId: 1, solo: false });
      expect(roles(name)).toEqual(["Alice owner", "Bob member"]);
      expect(
        [
          ...(messages(SESSIONS[name], "Unlocks").at(-1)?.obtained ?? []),
        ].sort(),
      ).toEqual(["coal", "stone"]);
    }
    expect(view("alice").notes).toEqual([{ code: "team.joined", name: "Bob" }]);
    expect(view("bob").notes).toEqual([]);
    expect(teamOfEntity(bench)).toBe(1);
    // alice's new solo team waits
    runtime.flush();
    expect([...teams.values()].map((t) => [t.teamId, t.solo])).toEqual([
      [1, false],
      [2, true],
      [3, true],
    ]);
  });

  it("leaves the joiner's buildings with their solo team until they return", () => {
    join("alice");
    join("bob");
    const box = chest("bob", beside(), 5);
    team("alice", "bob");
    expect(teamOfEntity(box)).toBe(2);
    expect(container("bob", { op: "open", entityId: box }).code).toBe(
      "protected",
    );
    expect(build("bob", { op: "remove", entityId: box }).code).toBe(
      "protected",
    );
    expect(ask("bob", { op: "leave", confirm: true }).code).toBe("ok");
    expect(view("bob")).toMatchObject({ teamId: 2, solo: true });
    expect(container("bob", { op: "open", entityId: box }).code).toBe("ok");
  });

  it("closes a chest of the own solo team that is open", () => {
    join("alice");
    join("bob");
    const box = chest("bob");
    expect(container("bob", { op: "open", entityId: box }).code).toBe("ok");
    team("alice", "bob");
    const last = messages(2, "ContainerView").at(-1) as ContainerView;
    expect(last).toMatchObject({ entityId: box, open: false });
  });
});

describe("leaving (#33, #81, #86, #93)", () => {
  it("is not possible from a solo team", () => {
    join("alice");
    expect(ask("alice", { op: "leave", confirm: true }).code).toBe("team.solo");
  });

  it("asks first, then leaves the buildings with the team", () => {
    join("alice");
    join("bob");
    team("alice", "bob");
    const furnace = put("furnace", "bob");
    const answer = ask("bob", { op: "leave" });
    expect(answer.code).toBe("team.confirm");
    expect(teamPreview(answer.data)).toMatchObject({
      disbands: false,
      staying: 1,
    });
    expect(ask("bob", { op: "leave", confirm: true }).code).toBe("ok");
    expect(teamOfEntity(furnace)).toBe(1);
    expect(build("bob", { op: "remove", entityId: furnace }).code).toBe(
      "protected",
    );
    expect(roles("alice")).toEqual(["Alice owner"]);
    // a team of one stays a shared team
    expect(view("alice")).toMatchObject({
      solo: false,
      notes: [{ code: "team.left", name: "Bob" }],
    });
  });

  it("gives the solo team the phases completed meanwhile (#81)", () => {
    const at = (hours: number) => new Date(CREATED_AT.getTime() + hours * HOUR);
    start({
      teams: [
        stored(5, [member("alice", "owner"), member("bob", "member", at(2))]),
      ],
      progress: [
        {
          worldId: "w1",
          teamId: 5,
          obtained: ["ironOre"],
          phases: [1, 2].map((n) => ({ phase: n, completedAt: at(n * 1.5) })),
        },
      ],
    });
    join("alice");
    join("bob");
    expect(messages(2, "Unlocks").at(-1)?.tier).toBe(3);
    const answer = ask("bob", { op: "leave" });
    expect(teamPreview(answer.data)?.phases).toEqual([1]);
    ask("bob", { op: "leave", confirm: true });
    // phase 2 counts once the solo team completes phase 1
    expect(messages(2, "Unlocks").at(-1)).toMatchObject({
      tier: 1,
      obtained: ["ironOre"],
    });
    runtime.flush();
    expect(progress.get(view("bob").teamId)?.phases).toEqual([
      { phase: 2, completedAt: at(3) },
    ]);
  });

  it("keeps a private chest its former owner's, to open and empty (#93)", () => {
    join("alice");
    join("bob", slots(["stone", 5]));
    team("alice", "bob");
    const box = chest("bob", beside(), 5);
    container("bob", { op: "setAccess", entityId: box, access: "private" });
    expect(teamPreview(ask("bob", { op: "leave" }).data)?.chests).toBe(1);
    ask("bob", { op: "leave", confirm: true });

    expect(container("alice", { op: "open", entityId: box }).code).toBe(
      "container.private",
    );
    expect(container("bob", { op: "open", entityId: box }).code).toBe("ok");
    expect(container("bob", { op: "put", entityId: box, from: 0 }).code).toBe(
      "container.takeOnly",
    );
    expect(container("bob", { op: "take", entityId: box, from: 0 }).code).toBe(
      "ok",
    );
    // until the team removes it (#32)
    const confirm = build("alice", { op: "remove", entityId: box });
    expect(confirm).toMatchObject({
      code: "container.confirm",
      data: { owner: "Bob" },
    });
    expect(
      build("alice", { op: "remove", entityId: box, destroy: true }).code,
    ).toBe("ok");
  });

  it("hands the team to the admin the owner chose, or to a random one (#33)", () => {
    for (const chosen of [true, false]) {
      start({
        teams: [
          stored(5, [
            member("alice", "owner"),
            member("bob", "admin"),
            member("carol", "admin"),
            member("dave", "member"),
          ]),
        ],
        random: () => 0.1,
      });
      for (const name of ["alice", "bob", "carol", "dave"] as const) join(name);
      const leave = (successor?: number): TeamOp => ({
        op: "leave",
        confirm: true,
        ...(successor === undefined ? {} : { successor }),
      });
      for (const wrong of [memberId("alice", "dave"), 99]) {
        expect(ask("alice", leave(wrong)).code).toBe("team.notAdmin");
      }
      const heir = chosen ? memberId("alice", "carol") : undefined;
      expect(ask("alice", leave(heir)).code).toBe("ok");
      expect(roles("dave")).toEqual(
        chosen
          ? ["Bob admin", "Carol owner", "Dave member"]
          : ["Bob owner", "Carol admin", "Dave member"],
      );
      expect(view("dave").notes).toEqual([
        { code: "team.left", name: "Alice" },
        { code: "team.owner", name: chosen ? "Carol" : "Bob" },
      ]);
      expect(view("alice")).toMatchObject({ solo: true, notes: [] });
    }
  });
});

describe("disbanding (#37)", () => {
  it("returns everyone, and each building to its builder, also of former members", () => {
    for (const name of ["alice", "bob", "carol"] as const) join(name);
    team("alice", "bob", "carol");
    const built = {
      alice: put("furnace", "alice"),
      bob: chest("bob", beside(-3), 7),
      carol: put("workbench", "carol", beside(0, 4)),
    };
    ask("carol", { op: "leave", confirm: true });
    // bob is away when it happens
    runtime.leave(2);

    const answer = ask("alice", { op: "leave" });
    expect(teamPreview(answer.data)).toEqual({
      disbands: true,
      staying: 2,
      returning: 1,
      chests: 0,
      phases: [],
    });
    ask("alice", { op: "leave", confirm: true });
    expect(teamOfEntity(built.alice)).toBe(view("alice").teamId);
    expect(teamOfEntity(built.carol)).toBe(view("carol").teamId);
    join("bob");
    expect(view("bob").solo).toBe(true);
    expect(teamOfEntity(built.bob)).toBe(view("bob").teamId);
    // with what was in it
    const inside = runtime.entities.contentsOf(built.bob)?.slots ?? [];
    expect(slotItems(inside)).toEqual([{ item: "wood", count: 7 }]);
  });

  it("tells the members who are there", () => {
    join("alice");
    join("bob");
    team("alice", "bob");
    ask("alice", { op: "leave", confirm: true });
    expect(view("bob")).toMatchObject({
      solo: true,
      notes: [{ code: "team.disbanded", name: "Alice" }],
    });
    expect(view("alice")).toMatchObject({ solo: true, notes: [] });
    expect(view("alice").teamId).not.toBe(1);
  });

  it("tells the region about the new team of each building", () => {
    join("alice");
    join("bob");
    team("alice", "bob");
    const furnace = put("furnace", "bob");
    const [rx, rz] = regionCoords(regionOfCell(beside()));
    runtime.subscribe(1, { type: "SubscribeRegions", regions: [{ rx, rz }] });
    ask("alice", { op: "leave", confirm: true });
    expect(messages(1, "EntityUpdated").at(-1)?.entity).toMatchObject({
      entityId: furnace,
      teamId: view("bob").teamId,
    });
  });

  it("dismantles a second engine link for its builder (#86, #89)", () => {
    join("alice");
    join("bob");
    put("engineLink", "bob", beside(12, 12)); // of bob's solo team
    team("alice", "bob");
    const second = put("engineLink", "bob", beside(-14, 12));
    ask("alice", { op: "leave", confirm: true });
    expect(runtime.entities.get(second)).toBeUndefined();
    const links = [...runtime.entities.set.values()].filter(
      (e) => e.kind === "engineLink",
    );
    expect(links).toHaveLength(1);
    // the refund is bob's: in his inventory, the rest in a crate of his
    const crates = [...runtime.entities.set.values()].filter(
      (e) => e.kind === CRATE_KIND,
    );
    for (const crate of crates) {
      expect(crate.teamId).toBe(view("bob").teamId);
    }
    const inventory = messages(2, "InventoryView").at(-1)?.slots ?? [];
    expect(inventory.length + crates.length).toBeGreaterThan(0);
  });

  it("is finished on the next load after a crash", () => {
    join("alice");
    const furnace = put("furnace", "alice", beside());
    runtime.flush();
    const record = entities.get(furnace) as EntityRecord;
    entities.set(furnace, { ...record, teamId: 9 });
    teams.set(9, stored(9, [])); // disbanded, but its building was not moved
    start({ teams: [...teams.values()], entities: [...entities.values()] });
    join("alice");
    expect(teamOfEntity(furnace)).toBe(view("alice").teamId);
  });
});

describe("removing members and roles (#27, #97)", () => {
  beforeEach(() => {
    start({
      teams: [
        stored(5, [
          member("alice", "owner"),
          member("bob", "admin"),
          member("carol", "admin"),
          member("dave", "member"),
        ]),
      ],
    });
    for (const name of ["alice", "bob", "dave"] as const) join(name);
  });

  const remove = (actor: Name, target: Name) =>
    ask(actor, { op: "remove", memberId: memberId(actor, target) }).code;

  it("lets admins remove members and the owner also admins", () => {
    expect(remove("dave", "bob")).toBe("permission.denied");
    expect(remove("bob", "carol")).toBe("permission.denied");
    expect(remove("bob", "alice")).toBe("permission.denied");
    expect(remove("bob", "bob")).toBe("permission.denied");
    expect(remove("bob", "dave")).toBe("ok");
    expect(view("dave")).toMatchObject({
      solo: true,
      notes: [{ code: "team.removed", name: "Die Schmiede" }],
    });
    // carol is not in the world; she finds her solo team later
    expect(remove("alice", "carol")).toBe("ok");
    expect(roles("alice")).toEqual(["Alice owner", "Bob admin"]);
    join("carol");
    expect(view("carol")).toMatchObject({ solo: true, name: "Carol" });
    expect(ask("alice", { op: "remove", memberId: 99 }).code).toBe(
      "team.notFound",
    );
  });

  it("lets only the owner appoint admins and rename the team", () => {
    const appoint = (actor: Name, target: Name, role: "admin" | "member") =>
      ask(actor, { op: "setRole", memberId: memberId(actor, target), role })
        .code;
    expect(appoint("bob", "dave", "admin")).toBe("permission.denied");
    expect(appoint("alice", "dave", "admin")).toBe("ok");
    expect(appoint("alice", "bob", "member")).toBe("ok");
    expect(appoint("alice", "alice", "member")).toBe("permission.denied");
    expect(roles("dave")).toEqual([
      "Alice owner",
      "Bob member",
      "Carol admin",
      "Dave admin",
    ]);

    expect(ask("dave", { op: "rename", name: "Hütte" }).code).toBe(
      "permission.denied",
    );
    expect(ask("alice", { op: "rename", name: " Hütte" }).code).toBe(
      "name.invalid",
    );
    expect(ask("alice", { op: "rename", name: "Hütte" }).code).toBe("ok");
    expect(view("dave").name).toBe("Hütte");
  });

  it("keeps team, roles and names across a reload", () => {
    ask("alice", { op: "rename", name: "Hütte" });
    remove("bob", "dave");
    reload();
    join("bob");
    expect(view("bob").name).toBe("Hütte");
    expect(roles("bob")).toEqual(["Alice owner", "Bob admin", "Carol admin"]);
    join("dave");
    expect(view("dave").solo).toBe(true);
  });
});

describe("a ban (#82)", () => {
  it("takes the player out of their team, as leaving does", () => {
    join("alice");
    join("bob");
    team("alice", "bob");
    const furnace = put("furnace", "bob");
    runtime.updateWorld({ bans: [ban("bob", new Date(clock + 1))] });
    expect(roles("alice")).toEqual(["Alice owner"]);
    expect(view("alice").notes).toEqual([{ code: "team.left", name: "Bob" }]);
    expect(teamOfEntity(furnace)).toBe(1); // stays with the team (#86)
    expect(view("bob").solo).toBe(true);
  });

  it("does so on the next load if the world was not loaded", () => {
    const bans = [ban("alice", new Date(NOW - HOUR))];
    const members = [member("alice", "owner"), member("bob", "admin")];
    start({ teams: [stored(5, members)] }, { bans });
    join("bob");
    expect(roles("bob")).toEqual(["Bob owner"]);
    // a platform admin who joined a team despite an old ban stays in it
    const later = [
      member("alice", "member", new Date(NOW)),
      member("bob", "owner"),
    ];
    start({ teams: [stored(5, later)] }, { bans });
    join("bob");
    expect(roles("bob")).toEqual(["Alice member", "Bob owner"]);
  });

  describe("removing what they built (#82, #245)", () => {
    it("clears their solo team without refund, but for others' private chests", () => {
      for (const name of ["alice", "bob"] as const) join(name);
      const own = chest("bob", beside(), 5);
      const secret = chest("bob", beside(3), 5);
      container("bob", {
        op: "setAccess",
        entityId: secret,
        access: "private",
      });
      const hers = put("furnace", "alice", beside(-4));
      team("alice", "bob");
      const forTeam = put("furnace", "bob", beside(0, 5));
      // built by bob, private to alice, in bob's solo team after disbanding
      const shared = chest("bob", beside(0, -3), 9);
      container("alice", {
        op: "setAccess",
        entityId: shared,
        access: "private",
      });
      ask("alice", { op: "leave", confirm: true });
      expect(teamOfEntity(shared)).toBe(2);
      team("alice", "bob");
      const inNewTeam = put("furnace", "bob", beside(5, 5));

      const held = messages(2, "InventoryView").length;
      runtime.updateWorld({
        cleared: [{ userId: "bob", at: new Date(clock) }],
      });
      for (const gone of [own, secret, forTeam]) {
        expect(runtime.entities.get(gone)).toBeUndefined();
      }
      for (const kept of [hers, shared, inNewTeam]) {
        expect(runtime.entities.get(kept)).toBeDefined();
      }
      expect(messages(2, "InventoryView")).toHaveLength(held);
    });

    it("works on the next load, and spares what is built after an unban", () => {
      join("bob");
      const old = put("furnace", "bob");
      const at = new Date(clock);
      reload({ cleared: [{ userId: "bob", at }] });
      expect(runtime.entities.get(old)).toBeUndefined();
      clock += 1000;
      join("bob");
      const rebuilt = put("furnace", "bob");
      reload({ cleared: [{ userId: "bob", at }] });
      expect(runtime.entities.get(rebuilt)).toBeDefined();
      expect(entities.has(old)).toBe(false);
    });
  });
});
