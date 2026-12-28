import {
  TEAM_ROLES,
  isValidTeamName,
  mayInvite,
  mayManageTeam,
  mayRemoveMember,
  soloTeamName,
} from "../../src/rules/teams";

// teams (#27, #29, #108): names follow the world name rules (#190), and a
// solo team is named after its player's display name until renamed

describe("teams", () => {
  it("knows the team roles of #27", () => {
    expect(TEAM_ROLES).toEqual(["owner", "admin", "member"]);
  });

  it("applies the world name rules to team names (#190)", () => {
    expect(isValidTeamName("Die Schmiede")).toBe(true);
    expect(isValidTeamName("Team 7_a.b-c'd")).toBe(true);
    expect(isValidTeamName("東京")).toBe(true);
    expect(isValidTeamName("")).toBe(false);
    expect(isValidTeamName(" Lead")).toBe(false);
    expect(isValidTeamName("a  b")).toBe(false);
    expect(isValidTeamName("x".repeat(33))).toBe(false);
    expect(isValidTeamName("a<b>")).toBe(false);
    expect(isValidTeamName(7)).toBe(false);
  });

  it("names a solo team after the display name (#29, #108)", () => {
    expect(soloTeamName("Jürgen Müßig")).toBe("Jürgen Müßig");
    expect(soloTeamName("x".repeat(32))).toBe("x".repeat(32));
  });

  it("makes a valid name of a display name that breaks the rules", () => {
    expect(soloTeamName("  Ann <3  ")).toBe("Ann 3");
    expect(soloTeamName("a" + "\x07".repeat(3) + "b")).toBe("ab");
    expect(soloTeamName("x".repeat(40))).toBe("x".repeat(32));
    expect(soloTeamName("<<>>")).toBe("Team");
    for (const name of ["  Ann <3  ", "<<>>", "x ".repeat(30)]) {
      expect(isValidTeamName(soloTeamName(name))).toBe(true);
    }
  });

  it("lets the owner and admins invite, and the owner manage (#27, #46)", () => {
    expect(TEAM_ROLES.filter(mayInvite)).toEqual(["owner", "admin"]);
    expect(TEAM_ROLES.filter(mayManageTeam)).toEqual(["owner"]);
  });

  it("lets the owner remove admins and members, admins only members (#97)", () => {
    const removes = TEAM_ROLES.map((actor) =>
      TEAM_ROLES.filter((target) => mayRemoveMember(actor, target)),
    );
    expect(removes).toEqual([["admin", "member"], ["member"], []]);
  });
});
