import {
  type CompletedPhase,
  type TeamState,
  disbandBuildings,
  disbandsTeam,
  joinPreview,
  joinTeam,
  leavePreview,
  leaveTeam,
  teamPreview,
} from "../../src/rules/teamChanges";
import { completedInOrder, teamTier } from "../../src/rules/unlocks";

// what joining, leaving, removal and disbanding move (#33, #37, #47, #68,
// #74, #81, #86, #93, #97, #148, #242). Removal and a ban are a leave the
// player did not ask for, so they run through leaveTeam as well. There are
// no engine phases or links before Stage 4: these come as fixtures.

const T0 = 1_000_000;
const HOUR = 3_600_000;

const phase = (n: number, completedAt: number): CompletedPhase => ({
  phase: n,
  completedAt,
});

function solo(
  userId: string,
  teamId: number,
  rest: Partial<TeamState> = {},
): TeamState {
  return {
    teamId,
    solo: true,
    members: [{ userId, role: "owner", joinedAt: T0 }],
    obtained: [],
    phases: [],
    ...rest,
  };
}

// alice owns it, bob is an admin, carol a member; bob joined an hour and
// carol two hours after alice
const team = (rest: Partial<TeamState> = {}): TeamState => ({
  teamId: 1,
  solo: false,
  members: [
    { userId: "alice", role: "owner", joinedAt: T0 },
    { userId: "bob", role: "admin", joinedAt: T0 + HOUR },
    { userId: "carol", role: "member", joinedAt: T0 + 2 * HOUR },
  ],
  obtained: ["wood", "stone"],
  phases: [],
  ...rest,
});

const SOLO_IDS: Record<string, number> = { alice: 11, bob: 12, carol: 13 };
const soloOf = (userId: string) => solo(userId, SOLO_IDS[userId]);
const first = () => 0;
const never = () => {
  throw new Error("nothing to pick");
};

const rolesOf = ({ members }: TeamState) =>
  members.map(({ userId, role }) => `${userId} ${role}`);

describe("joining", () => {
  it("turns the inviter's solo team into the shared team (#242)", () => {
    const after = joinTeam(
      solo("alice", 1, { obtained: ["wood"] }),
      "bob",
      solo("bob", 12),
      T0 + HOUR,
    );
    expect(after).toEqual({
      teamId: 1,
      solo: false,
      members: [
        { userId: "alice", role: "owner", joinedAt: T0 },
        { userId: "bob", role: "member", joinedAt: T0 + HOUR },
      ],
      obtained: ["wood"],
      phases: [],
    });
  });

  it("merges obtained items into the team's (#47, #74), but no phases (#81)", () => {
    const joiner = solo("dave", 14, {
      obtained: ["stone", "coal"],
      phases: [phase(1, T0), phase(2, T0 + 5)],
    });
    const after = joinTeam(
      team({ phases: [phase(1, T0)] }),
      "dave",
      joiner,
      T0 + 3 * HOUR,
    );
    expect(after.obtained).toEqual(["wood", "stone", "coal"]);
    expect(after.phases).toEqual([phase(1, T0)]);
    expect(rolesOf(after)).toEqual([
      "alice owner",
      "bob admin",
      "carol member",
      "dave member",
    ]);
  });

  it("changes neither state it is given", () => {
    const before = team();
    const joiner = solo("dave", 14, { obtained: ["coal"] });
    const copy = structuredClone({ before, joiner });
    joinTeam(before, "dave", joiner, T0);
    expect({ before, joiner }).toEqual(copy);
  });

  it("says what stays behind (#68, #81, #86)", () => {
    const joiner = solo("dave", 14, {
      phases: [phase(1, T0), phase(2, T0), phase(3, T0)],
    });
    expect(joinPreview(team({ phases: [phase(1, T0)] }), joiner, 42)).toEqual({
      disbands: false,
      staying: 42,
      returning: 0,
      chests: 0,
      phases: [2, 3],
    });
  });
});

describe("leaving", () => {
  it("as a member or an admin changes nothing for the others", () => {
    const member = leaveTeam(team(), "carol", soloOf, null, never);
    expect(rolesOf(member.team)).toEqual(["alice owner", "bob admin"]);
    expect(member).toMatchObject({ disbanded: false, newOwner: null });
    expect(member.solos.map((s) => s.teamId)).toEqual([13]);

    const admin = leaveTeam(team(), "bob", soloOf, null, never);
    expect(rolesOf(admin.team)).toEqual(["alice owner", "carol member"]);
    expect(admin.disbanded).toBe(false);
  });

  it("copies the obtained items to the solo team (#47, #74)", () => {
    const before = team();
    const { team: after, solos } = leaveTeam(
      before,
      "carol",
      () => solo("carol", 13, { obtained: ["coal", "wood"] }),
      null,
      never,
    );
    expect(solos[0].obtained).toEqual(["coal", "wood", "stone"]);
    expect(after.obtained).toEqual(before.obtained);
  });

  it("gives the solo team the phases completed while a member (#81)", () => {
    const phases = [
      phase(1, T0 + HOUR), // before carol joined
      phase(2, T0 + 2 * HOUR), // as she joined
      phase(3, T0 + 9 * HOUR),
    ];
    const { team: after, solos } = leaveTeam(
      team({ phases }),
      "carol",
      () => solo("carol", 13, { phases: [phase(3, T0)] }),
      null,
      never,
    );
    // the solo team keeps its own record of a phase it had
    expect(solos[0].phases).toEqual([phase(2, T0 + 2 * HOUR), phase(3, T0)]);
    expect(after.phases).toEqual(phases); // the team keeps all
  });

  it("hands an owner's team to the admin they chose (#33)", () => {
    const two = team({
      members: [
        ...team().members,
        { userId: "dave", role: "admin", joinedAt: T0 },
      ],
    });
    const { team: after, newOwner } = leaveTeam(
      two,
      "alice",
      soloOf,
      "dave",
      never,
    );
    expect(newOwner).toBe("dave");
    expect(rolesOf(after)).toEqual(["bob admin", "carol member", "dave owner"]);
  });

  it("picks a random admin without a choice, or if the chosen one is none (#33)", () => {
    const two = team({
      members: [
        ...team().members,
        { userId: "dave", role: "admin", joinedAt: T0 },
      ],
    });
    const asked: number[] = [];
    const pick = (count: number) => {
      asked.push(count);
      return 1;
    };
    expect(leaveTeam(two, "alice", soloOf, null, pick).newOwner).toBe("dave");
    expect(leaveTeam(two, "alice", soloOf, "carol", pick).newOwner).toBe(
      "dave",
    );
    expect(asked).toEqual([2, 2]);
  });

  it("disbands a team whose owner leaves without an admin (#37)", () => {
    const before = team({
      members: team().members.filter((m) => m.role !== "admin"),
      phases: [phase(1, T0 + HOUR), phase(2, T0 + 3 * HOUR)],
    });
    expect(disbandsTeam(before, "alice")).toBe(true);
    expect(disbandsTeam(before, "carol")).toBe(false);
    expect(disbandsTeam(team(), "alice")).toBe(false);

    const {
      team: after,
      solos,
      disbanded,
      newOwner,
    } = leaveTeam(
      before,
      "alice",
      soloOf,
      "carol", // a member cannot take over
      never,
    );
    expect(disbanded).toBe(true);
    expect(newOwner).toBeNull();
    expect(after.members).toEqual([]);
    // it counts as everyone leaving (#81)
    expect(solos.map((s) => s.teamId)).toEqual([11, 13]);
    expect(solos.map((s) => s.phases.map((p) => p.phase))).toEqual([
      [1, 2],
      [2],
    ]);
    for (const { obtained } of solos) expect(obtained).toEqual(before.obtained);
  });

  it("disbands a shared team left by its last member", () => {
    const alone = team({ members: team().members.slice(0, 1) });
    const { disbanded, solos } = leaveTeam(alone, "alice", soloOf, null, first);
    expect(disbanded).toBe(true);
    expect(solos.map((s) => s.teamId)).toEqual([11]);
  });

  it("is refused for someone who is not in the team", () => {
    expect(() => leaveTeam(team(), "dave", soloOf, null, first)).toThrow();
  });
});

describe("buildings of a disbanded team (#37, #86)", () => {
  it("go to their builders, also to those who left before", () => {
    const moves = disbandBuildings(
      [
        { entityId: 1, kind: "furnace", builder: "alice" },
        { entityId: 2, kind: "woodenChest", builder: "erin" },
      ],
      () => false,
    );
    expect(moves).toEqual([
      { entityId: 1, userId: "alice", dismantled: false },
      { entityId: 2, userId: "erin", dismantled: false },
    ]);
  });

  it("dismantles an engine link whose builder's solo team has one (#79, #86)", () => {
    const link = { entityId: 7, kind: "engineLink", builder: "alice" } as const;
    expect(disbandBuildings([link], () => false)[0].dismantled).toBe(false);
    expect(disbandBuildings([link], (id) => id === "alice")).toEqual([
      { entityId: 7, userId: "alice", dismantled: true },
    ]);
    // only links: a second furnace is no trouble
    expect(
      disbandBuildings([{ ...link, kind: "furnace" }], () => true)[0]
        .dismantled,
    ).toBe(false);
  });

  it("keeps only the first of two links of one builder", () => {
    const link = (entityId: number) =>
      ({ entityId, kind: "engineLink", builder: "alice" }) as const;
    expect(
      disbandBuildings([link(1), link(2)], () => false).map(
        (m) => m.dismantled,
      ),
    ).toEqual([false, true]);
  });
});

describe("what the leave dialog says (#68, #86, #93)", () => {
  const buildings = [
    { builder: "alice", privateTo: null },
    { builder: "alice", privateTo: "carol" },
    { builder: "carol", privateTo: null },
    { builder: "carol", privateTo: "carol" },
    { builder: "bob", privateTo: "bob" },
  ];

  it("counts what the player built and their private chests, which stay", () => {
    const phases = [phase(1, T0), phase(2, T0 + 5 * HOUR)];
    expect(
      leavePreview(team({ phases }), "carol", soloOf("carol"), buildings),
    ).toEqual({
      disbands: false,
      staying: 2,
      returning: 0,
      chests: 2,
      phases: [1], // completed before she joined
    });
  });

  it("counts what comes back and what goes to others when it disbands", () => {
    const before = team({
      members: team().members.filter((m) => m.role !== "admin"),
    });
    expect(leavePreview(before, "alice", soloOf("alice"), buildings)).toEqual({
      disbands: true,
      staying: 3,
      returning: 2,
      chests: 0,
      phases: [],
    });
  });

  it("reads a preview off the wire, and nothing else", () => {
    const preview = {
      disbands: true,
      staying: 3,
      returning: 2,
      chests: 0,
      phases: [1, 4],
    };
    expect(teamPreview({ ...preview, extra: 1 })).toEqual(preview);
    for (const broken of [
      null,
      {},
      { ...preview, disbands: 1 },
      { ...preview, staying: -1 },
      { ...preview, returning: 0.5 },
      { ...preview, chests: "2" },
      { ...preview, phases: [0] },
      { ...preview, phases: 1 },
    ]) {
      expect(teamPreview(broken)).toBeNull();
    }
  });
});

describe("the tier of a team with phases (#64, #81)", () => {
  it("counts a phase once every phase before it is complete", () => {
    expect(completedInOrder([])).toBe(0);
    expect(completedInOrder([1, 2])).toBe(2);
    expect(completedInOrder([2, 1])).toBe(2);
    // earned in a team that had completed phase 1 before the player joined
    expect(completedInOrder([2, 3])).toBe(0);
    expect(completedInOrder([1, 3])).toBe(1);
    expect(teamTier(completedInOrder([1, 2]))).toBe(3);
  });
});
