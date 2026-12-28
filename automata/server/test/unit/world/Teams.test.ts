import type { TeamRecord } from "../../../src/store/Store";
import { Teams } from "../../../src/world/Teams";

// teams of a loaded world (#27, #29): every player has a solo team, named
// after their display name (#108), and keeps it while they are in a shared
// one (Task 7); the team records the items its members obtained (#74)

const AT = new Date("2026-12-18T10:00:00Z");
const LATER = new Date("2026-12-18T12:00:00Z");
const first = () => 0;

const smithy = (): TeamRecord => ({
  worldId: "w1",
  teamId: 7,
  name: "Die Schmiede",
  solo: false,
  members: [
    { userId: "alice", role: "owner", joinedAt: AT, name: "Alice" },
    { userId: "bob", role: "member", joinedAt: AT, name: "Bob" },
  ],
});

describe("Teams", () => {
  it("creates a solo team on a player's first visit", () => {
    const teams = new Teams("w1", [], []);
    const team = teams.ensureTeam("alice", "Alice B.", AT);
    expect(teams.takeChanged()).toEqual([1]);
    expect(team).toEqual({
      worldId: "w1",
      teamId: 1,
      name: "Alice B.",
      solo: true,
      members: [
        { userId: "alice", role: "owner", joinedAt: AT, name: "Alice B." },
      ],
    });
    expect(teams.ensureTeam("alice", "Alice B.", AT)).toBe(team);
    expect(teams.takeChanged()).toEqual([]);
    expect(teams.ensureTeam("bob", "Bob", AT).teamId).toBe(2);
  });

  it("keeps the team's name when its player changes theirs", () => {
    const teams = new Teams("w1", [], []);
    teams.ensureTeam("alice", "Alice", AT);
    teams.takeChanged();
    const team = teams.ensureTeam("alice", "Renamed", LATER);
    expect(team.name).toBe("Alice");
    expect(team.members).toEqual([
      { userId: "alice", role: "owner", joinedAt: AT, name: "Renamed" },
    ]);
    expect(teams.takeChanged()).toEqual([1]);
  });

  it("finds a stored team by its members and continues the ids", () => {
    const stored = smithy();
    const teams = new Teams("w1", [stored], []);
    expect(teams.ensureTeam("bob", "Bob", AT)).toBe(stored);
    expect(teams.teamOf("alice")?.teamId).toBe(7);
    // bob's solo team waits for him
    expect(teams.soloOf("bob")?.teamId).toBe(8);
    expect(teams.ensureTeam("carol", "Carol", AT).teamId).toBe(9);
  });

  it("counts the shared team, whichever record comes first", () => {
    const solo: TeamRecord = {
      worldId: "w1",
      teamId: 2,
      name: "Bob",
      solo: true,
      members: [{ userId: "bob", role: "owner", joinedAt: AT }],
    };
    for (const stored of [
      [smithy(), solo],
      [solo, smithy()],
    ]) {
      const teams = new Teams("w1", stored, []);
      expect(teams.teamOf("bob")?.teamId).toBe(7);
      expect(teams.soloOf("bob")?.teamId).toBe(2);
    }
  });

  it("turns the inviter's solo team into the shared one (#242)", () => {
    const teams = new Teams("w1", [], []);
    teams.ensureTeam("alice", "Alice", AT);
    teams.ensureTeam("bob", "Bob", AT);
    teams.recordObtained(2, ["coal"]);
    teams.takeChanged();

    teams.join(1, "bob", LATER);
    expect(teams.teamOf("bob")).toBe(teams.teamOf("alice"));
    expect(teams.teamOf("bob")).toEqual({
      worldId: "w1",
      teamId: 1,
      name: "Alice",
      solo: false,
      members: [
        { userId: "alice", role: "owner", joinedAt: AT, name: "Alice" },
        { userId: "bob", role: "member", joinedAt: LATER, name: "Bob" },
      ],
    });
    expect([...teams.obtainedBy(1)]).toEqual(["coal"]);
    expect(teams.soloOf("bob")?.teamId).toBe(2);
    expect(teams.soloOf("alice")).toMatchObject({
      teamId: 3,
      name: "Alice",
      solo: true,
    });
    expect(teams.takeChanged().sort()).toEqual([1, 3]);
  });

  it("keeps a disbanded team's record without members, so its id stays taken", () => {
    const teams = new Teams("w1", [smithy()], []);
    expect(teams.leave("alice", null, LATER, first)).toMatchObject({
      left: ["alice", "bob"],
      disbanded: true,
      newOwner: null,
    });
    expect(teams.get(7)?.members).toEqual([]);
    expect(teams.teamOf("bob")).toMatchObject({ solo: true, name: "Bob" });
    const reloaded = new Teams("w1", [teams.get(7) as TeamRecord], []);
    expect(reloaded.ensureTeam("carol", "Carol", AT).teamId).toBe(8);
  });

  it("cannot leave a solo team", () => {
    const teams = new Teams("w1", [], []);
    teams.ensureTeam("alice", "Alice", AT);
    expect(teams.leave("alice", null, LATER, first)).toBeNull();
    expect(teams.leave("nobody", null, LATER, first)).toBeNull();
  });

  it("gives a leaver the phases completed meanwhile, and their tier (#81)", () => {
    const phases = [
      { phase: 1, completedAt: AT },
      { phase: 2, completedAt: LATER },
    ];
    const teams = new Teams(
      "w1",
      [smithy()],
      [{ worldId: "w1", teamId: 7, obtained: ["wood"], phases }],
    );
    expect(teams.tierOf(7)).toBe(3);
    teams.leave("bob", null, LATER, first);
    const solo = teams.teamOf("bob") as TeamRecord;
    expect(teams.tierOf(solo.teamId)).toBe(3);
    expect(teams.progressRecord(solo.teamId)).toEqual({
      worldId: "w1",
      teamId: solo.teamId,
      obtained: ["wood"],
      phases,
    });
    expect(teams.progressRecord(7).phases).toEqual(phases);
  });

  it("numbers members for the wire, the same way back", () => {
    const teams = new Teams("w1", [smithy()], []);
    const bob = teams.memberIdOf("bob");
    expect(teams.memberIdOf("bob")).toBe(bob);
    expect(teams.memberIdOf("alice")).not.toBe(bob);
    expect(teams.userOf(bob)).toBe("bob");
    expect(teams.userOf(99)).toBeUndefined();
  });

  it("records obtained items per team, once each (#74)", () => {
    const teams = new Teams(
      "w1",
      [],
      [{ worldId: "w1", teamId: 1, obtained: ["wood", "futureItem"] }],
    );
    expect(teams.recordObtained(1, ["wood"])).toBe(false);
    expect(teams.recordObtained(1, ["wood", "stone"])).toBe(true);
    expect(teams.recordObtained(2, ["coal"])).toBe(true);
    // an id this server does not know is kept for a later catalogue
    expect(teams.progressRecord(1)).toEqual({
      worldId: "w1",
      teamId: 1,
      obtained: ["wood", "futureItem", "stone"],
    });
    expect([...teams.obtainedBy(2)]).toEqual(["coal"]);
    expect([...teams.obtainedBy(3)]).toEqual([]);
  });
});
