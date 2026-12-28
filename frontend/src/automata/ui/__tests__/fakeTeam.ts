import type { TeamPreview, TeamView } from "@learn-sdn-hub/automata-core";

import { Presence } from "../../world/presence";
import { TeamState } from "../../world/team";

// Ada owns the team, Bob is an admin, Carol a member who is away
export function teamView(rest: Partial<TeamView> = {}): TeamView {
  return {
    type: "TeamView",
    teamId: 7,
    name: "Hütte",
    solo: false,
    you: 1,
    members: [
      { memberId: 1, name: "Ada", role: "owner", playerId: 11 },
      { memberId: 2, name: "Bob", role: "admin", playerId: 12 },
      { memberId: 3, name: "Carol", role: "member" },
    ],
    invited: [],
    invites: [],
    notes: [],
    ...rest,
  };
}

export function teamState(rest: Partial<TeamView> = {}): TeamState {
  const team = new TeamState(1);
  team.receive(teamView(rest), performance.now());
  return team;
}

export function preview(rest: Partial<TeamPreview> = {}): TeamPreview {
  return {
    disbands: false,
    staying: 0,
    returning: 0,
    chests: 0,
    phases: [],
    ...rest,
  };
}

// other players in the world, by player id
export function presenceOf(players: Record<number, string>): Presence {
  const presence = new Presence();
  for (const [playerId, displayName] of Object.entries(players)) {
    presence.receive(
      { type: "PlayerJoined", playerId: Number(playerId), displayName },
      0,
    );
  }
  return presence;
}
