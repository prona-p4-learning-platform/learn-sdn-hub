import { Teams } from "../../../src/world/Teams";

// teams of a loaded world (#27, #29): every player is in one; a player
// without one gets a solo team named after their display name (#108); the
// team records the items its members obtained (#74)

const AT = new Date("2026-12-18T10:00:00Z");

describe("Teams", () => {
  it("creates a solo team on a player's first visit", () => {
    const teams = new Teams("w1", [], []);
    const { team, created } = teams.ensureTeam("alice", "Alice B.", AT);
    expect(created).toBe(true);
    expect(team).toEqual({
      worldId: "w1",
      teamId: 1,
      name: "Alice B.",
      solo: true,
      members: [{ userId: "alice", role: "owner", joinedAt: AT }],
    });
    expect(teams.ensureTeam("alice", "Renamed", AT)).toEqual({
      team,
      created: false,
    });
    expect(teams.ensureTeam("bob", "Bob", AT).team.teamId).toBe(2);
  });

  it("finds a stored team by its members and continues the ids", () => {
    const stored = {
      worldId: "w1",
      teamId: 7,
      name: "Die Schmiede",
      solo: false,
      members: [
        { userId: "alice", role: "owner" as const, joinedAt: AT },
        { userId: "bob", role: "member" as const, joinedAt: AT },
      ],
    };
    const teams = new Teams("w1", [stored], []);
    expect(teams.ensureTeam("bob", "Bob", AT)).toEqual({
      team: stored,
      created: false,
    });
    expect(teams.teamOf("alice")?.teamId).toBe(7);
    expect(teams.ensureTeam("carol", "Carol", AT).team.teamId).toBe(8);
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
