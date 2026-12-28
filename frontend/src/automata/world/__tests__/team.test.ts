import { INVITE_MS, type TeamView } from "@learn-sdn-hub/automata-core";
import { describe, expect, it, vi } from "vitest";

import { NEWS_SHOWN_MS, TeamState } from "../team";

// the player's team as the server sends it (Stage 3 Task 7)

const view = (rest: Partial<TeamView> = {}): TeamView => ({
  type: "TeamView",
  teamId: 7,
  name: "Hütte",
  solo: false,
  you: 2,
  members: [
    { memberId: 1, name: "Ada", role: "owner", playerId: 11 },
    { memberId: 2, name: "Bob", role: "admin", playerId: 12 },
  ],
  invited: [],
  invites: [],
  notes: [],
  ...rest,
});

describe("TeamState", () => {
  it("has Welcome's team until the first view, then the view's", () => {
    const team = new TeamState(3);
    expect(team.teamId).toBe(3);
    expect(team.role).toBe("member");
    const changed = vi.fn();
    team.subscribe(changed);
    team.receive(view(), 0);
    expect(team.teamId).toBe(7);
    expect(team.role).toBe("admin");
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("counts invitations down on its own clock and drops ended ones", () => {
    const team = new TeamState(3);
    team.receive(
      view({
        invited: [{ playerId: 15, expiresInMs: 60_000 }],
        invites: [
          { teamId: 9, team: "Nine", from: "Carl", expiresInMs: INVITE_MS },
          { teamId: 8, team: "Eight", from: "Dora", expiresInMs: 30_000 },
        ],
      }),
      1_000,
    );
    expect(team.invitations(31_000).map((i) => [i.team, i.leftMs])).toEqual([
      ["Nine", INVITE_MS - 30_000],
    ]);
    expect(team.invitedFor(15, 11_000)).toBe(50_000);
    expect(team.invitedFor(15, 90_000)).toBe(0);
    expect(team.invitedFor(16, 11_000)).toBe(0);
  });

  it("keeps news for a while, also across the next view", () => {
    const team = new TeamState(3);
    team.receive(view({ notes: [{ code: "team.joined", name: "Eve" }] }), 0);
    team.receive(view({ notes: [{ code: "team.left", name: "Eve" }] }), 5_000);
    expect(team.newsAt(5_000).map((n) => n.code)).toEqual([
      "team.joined",
      "team.left",
    ]);
    expect(team.newsAt(NEWS_SHOWN_MS).map((n) => n.code)).toEqual([
      "team.left",
    ]);
    expect(team.newsAt(5_000 + NEWS_SHOWN_MS)).toEqual([]);
  });
});
