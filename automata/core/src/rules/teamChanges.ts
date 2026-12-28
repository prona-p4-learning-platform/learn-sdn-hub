// What changes when a player joins or leaves a team (Stage 3 Task 7; #29,
// #33, #37, #47, #68, #74, #81, #86, #93, #97, #242), as pure functions
// from the state before to the state after: the world server applies them,
// and the previews of the join and leave dialogs count with the same rules.
//
// Every player keeps their solo team while they are in a shared one, and
// returns to it when they leave, are removed (#97) or banned (#82), or the
// team is disbanded (#37). Inviting starts from the solo team: once the
// first player accepts, it becomes the shared team, and its owner gets a
// new solo team (#242).
//
// - Obtained items merge both ways (#47, #74).
// - Completed engine phases stay with the team; leaving copies those it
//   completed while the player was a member (#81). None before Stage 4.
// - Buildings stay with their team (#86); only disbanding moves them, each
//   to its builder's solo team (#37).
// - What players carry goes with them, engine parts too (#148).

import type { BuildingId } from "../catalog/shapes";
import { U8_MAX, U32_MAX, isInteger, isRecord } from "../protocol/fields";
import type { TeamRole } from "./teams";

export interface TeamMember {
  userId: string;
  role: TeamRole;
  joinedAt: number; // ms since the epoch
}

export interface CompletedPhase {
  phase: number; // 1-6 (#63)
  completedAt: number; // ms since the epoch
}

export interface TeamState {
  teamId: number;
  solo: boolean;
  members: readonly TeamMember[]; // in the order they joined
  obtained: readonly string[]; // catalogue ids, also unknown ones
  phases: readonly CompletedPhase[]; // by phase
}

function union(
  first: readonly string[],
  second: readonly string[],
): readonly string[] {
  return [...new Set([...first, ...second])];
}

// the player joins as a member; the team is a shared one from now on
// (#242). Their solo team keeps its buildings and phases (#81, #86).
export function joinTeam(
  team: TeamState,
  userId: string,
  solo: TeamState,
  now: number,
): TeamState {
  return {
    ...team,
    solo: false,
    members: [...team.members, { userId, role: "member", joinedAt: now }],
    obtained: union(team.obtained, solo.obtained),
  };
}

// the solo team with what a member takes along (#47, #81)
function takeAlong(
  solo: TeamState,
  team: TeamState,
  member: TeamMember,
): TeamState {
  const known = new Set(solo.phases.map(({ phase }) => phase));
  const earned = team.phases.filter(
    ({ phase, completedAt }) =>
      completedAt >= member.joinedAt && !known.has(phase),
  );
  return {
    ...solo,
    obtained: union(solo.obtained, team.obtained),
    phases: [...solo.phases, ...earned].sort((a, b) => a.phase - b.phase),
  };
}

// does the team end if this player leaves? It does when its owner leaves
// and there is no admin to take over (#37)
export function disbandsTeam(
  team: Pick<TeamState, "members">,
  userId: string,
): boolean {
  const leaver = team.members.find((member) => member.userId === userId);
  return (
    leaver?.role === "owner" &&
    !team.members.some((member) => member.role === "admin")
  );
}

export interface LeaveResult {
  team: TeamState; // without the player; without members once disbanded
  solos: TeamState[]; // the solo teams of everyone who returns to theirs
  disbanded: boolean;
  newOwner: string | null; // who took over from the owner (#33)
}

// The player leaves, by choice, removed or banned. An owner's team goes to
// the admin they chose, else to a random one (#33): pick returns an index
// below its argument. Without admins the team is disbanded, which counts
// as everyone leaving (#37, #81).
export function leaveTeam(
  team: TeamState,
  userId: string,
  soloOf: (userId: string) => TeamState,
  successor: string | null,
  pick: (count: number) => number,
): LeaveResult {
  const leaver = team.members.find((member) => member.userId === userId);
  if (leaver === undefined) throw new Error("not a member of the team");
  if (disbandsTeam(team, userId)) {
    return {
      team: { ...team, members: [] },
      solos: team.members.map((member) =>
        takeAlong(soloOf(member.userId), team, member),
      ),
      disbanded: true,
      newOwner: null,
    };
  }
  const solos = [takeAlong(soloOf(userId), team, leaver)];
  const rest = team.members.filter((member) => member !== leaver);
  if (leaver.role !== "owner") {
    return {
      team: { ...team, members: rest },
      solos,
      disbanded: false,
      newOwner: null,
    };
  }
  const admins = rest.filter((member) => member.role === "admin");
  const heir =
    admins.find((member) => member.userId === successor) ??
    admins[pick(admins.length)];
  return {
    team: {
      ...team,
      members: rest.map((member) =>
        member === heir ? { ...member, role: "owner" } : member,
      ),
    },
    solos,
    disbanded: false,
    newOwner: heir.userId,
  };
}

// a building of a disbanded team goes to its builder's solo team
export interface BuildingMove {
  entityId: number;
  userId: string; // the builder
  dismantled: boolean;
}

// Where a disbanded team's buildings go: to the solo team of whoever built
// each, also of someone who left the team before (#37). A team has one
// engine link (#79), so a link whose builder's solo team has one already
// is dismantled for its builder (#86, #89).
export function disbandBuildings(
  buildings: Iterable<{ entityId: number; kind: BuildingId; builder: string }>,
  hasEngineLink: (userId: string) => boolean,
): BuildingMove[] {
  const linked = new Set<string>();
  const moves: BuildingMove[] = [];
  for (const { entityId, kind, builder } of buildings) {
    let dismantled = false;
    if (kind === "engineLink") {
      dismantled = linked.has(builder) || hasEngineLink(builder);
      linked.add(builder);
    }
    moves.push({ entityId, userId: builder, dismantled });
  }
  return moves;
}

// --- what the dialogs say before a player joins or leaves (#68) --------------

export interface TeamPreview {
  disbands: boolean; // leaving ends the team
  // buildings the player loses access to: joining, their solo team's, until
  // they return to it; leaving, what they built for the team; when it
  // disbands, what others built
  staying: number;
  returning: number; // when it disbands: what they built, for their solo team
  chests: number; // private chests of theirs elsewhere, theirs to empty (#93)
  // completed phases that do not count for them afterwards: joining, those
  // the team lacks; leaving, those from before they joined (#81)
  phases: number[];
}

const missing = (from: TeamState, to: TeamState): number[] => {
  const there = new Set(to.phases.map(({ phase }) => phase));
  return from.phases
    .map(({ phase }) => phase)
    .filter((phase) => !there.has(phase));
};

// buildings: how many the solo team has
export function joinPreview(
  team: TeamState,
  solo: TeamState,
  buildings: number,
): TeamPreview {
  return {
    disbands: false,
    staying: buildings,
    returning: 0,
    chests: 0,
    phases: missing(solo, team),
  };
}

// buildings: the team's, each with its builder and, for a private chest,
// whose it is
export function leavePreview(
  team: TeamState,
  userId: string,
  solo: TeamState,
  buildings: Iterable<{ builder: string; privateTo: string | null }>,
): TeamPreview {
  const disbands = disbandsTeam(team, userId);
  const leaver = team.members.find((member) => member.userId === userId);
  let own = 0;
  let others = 0;
  let chests = 0;
  for (const { builder, privateTo } of buildings) {
    if (builder === userId) own++;
    else others++;
    // a disbanded team's chest comes along if they built it themselves
    if (privateTo === userId && !(disbands && builder === userId)) chests++;
  }
  return {
    disbands,
    staying: disbands ? others : own,
    returning: disbands ? own : 0,
    chests,
    phases:
      leaver === undefined ? [] : missing(team, takeAlong(solo, team, leaver)),
  };
}

// a preview as it arrives in a Result's data, or null
export function teamPreview(value: unknown): TeamPreview | null {
  if (!isRecord(value)) return null;
  const { disbands, staying, returning, chests, phases } = value;
  if (
    typeof disbands !== "boolean" ||
    !isInteger(staying, 0, U32_MAX) ||
    !isInteger(returning, 0, U32_MAX) ||
    !isInteger(chests, 0, U32_MAX) ||
    !Array.isArray(phases) ||
    phases.length > U8_MAX ||
    !phases.every((phase): phase is number => isInteger(phase, 1, U8_MAX))
  ) {
    return null;
  }
  return { disbands, staying, returning, chests, phases: [...phases] };
}
