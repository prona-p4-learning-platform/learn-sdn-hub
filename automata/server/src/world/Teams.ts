import {
  ITEM_IDS,
  type ItemId,
  type TeamRole,
  type TeamState,
  type TeamUnlocks,
  type Unlocks,
  completedInOrder,
  joinTeam,
  leaveTeam,
  soloTeamName,
  teamTier,
} from "@learn-sdn-hub/automata-core";

import type {
  StoredPhase,
  TeamMemberRecord,
  TeamProgressRecord,
  TeamRecord,
} from "../store/Store";

// The teams of a loaded world (#27, #29): read when the world loads, kept
// here and written through the world's batch. Every player has a solo team
// from their first visit, named after their display name (#108), and keeps
// it while they are a member of a shared team (Stage 3 Task 7): the shared
// team is then theirs, and the solo team waits with its buildings and
// phases. Core decides what joining and leaving change
// (rules/teamChanges.ts); this class applies it to the records and collects
// which of them to write (takeChanged). Team ids count up per world; the
// record of a disbanded team stays, without members, so its id is never
// given again. Each team records the items its members obtained (#74); ids
// this server does not know stay recorded for a later catalogue.

export interface LeaveOutcome {
  team: TeamRecord; // as it is now; without members once disbanded
  left: string[]; // the users who are back in their solo teams
  disbanded: boolean;
  newOwner: string | null;
}

interface Progress {
  obtained: Set<string>;
  phases: StoredPhase[]; // by phase
}

export class Teams {
  private readonly teams = new Map<number, TeamRecord>();
  private readonly soloByUser = new Map<string, number>();
  private readonly sharedByUser = new Map<string, number>();
  private readonly progress = new Map<number, Progress>();
  private readonly changed = new Set<number>();
  // members on the wire: a number per user, until the world unloads (#108)
  private readonly memberIds = new Map<string, number>();
  private readonly userIds = new Map<number, string>();
  private nextTeamId = 1;

  constructor(
    private readonly worldId: string,
    teams: readonly TeamRecord[],
    progress: readonly TeamProgressRecord[],
  ) {
    for (const team of teams) this.keep(team);
    for (const { teamId, obtained, phases } of progress) {
      this.progress.set(teamId, {
        obtained: new Set(obtained),
        phases: [...(phases ?? [])],
      });
    }
  }

  private keep(team: TeamRecord): void {
    this.teams.set(team.teamId, team);
    const byUser = team.solo ? this.soloByUser : this.sharedByUser;
    for (const { userId } of team.members) byUser.set(userId, team.teamId);
    this.nextTeamId = Math.max(this.nextTeamId, team.teamId + 1);
  }

  get(teamId: number): TeamRecord | undefined {
    return this.teams.get(teamId);
  }

  // the team the player is in: a shared one, or their solo team
  teamOf(userId: string): TeamRecord | undefined {
    const teamId = this.sharedByUser.get(userId) ?? this.soloByUser.get(userId);
    return teamId === undefined ? undefined : this.teams.get(teamId);
  }

  // their solo team, also while they are in a shared one
  soloOf(userId: string): TeamRecord | undefined {
    const teamId = this.soloByUser.get(userId);
    return teamId === undefined ? undefined : this.teams.get(teamId);
  }

  member(teamId: number, userId: string): TeamMemberRecord | undefined {
    return this.teams.get(teamId)?.members.find((m) => m.userId === userId);
  }

  // the user's number on the wire, and back
  memberIdOf(userId: string): number {
    let memberId = this.memberIds.get(userId);
    if (memberId === undefined) {
      memberId = this.memberIds.size + 1;
      this.memberIds.set(userId, memberId);
      this.userIds.set(memberId, userId);
    }
    return memberId;
  }

  userOf(memberId: number): string | undefined {
    return this.userIds.get(memberId);
  }

  // the teams changed since the last call, to write
  takeChanged(): number[] {
    const changed = [...this.changed];
    this.changed.clear();
    return changed;
  }

  // the player's team when they enter: on their first visit a new solo
  // team. Their members' entries take the display name they have now.
  ensureTeam(userId: string, displayName: string, now: Date): TeamRecord {
    const solo = this.ensureSolo(userId, displayName, now);
    const team = this.teamOf(userId) ?? solo;
    for (const { teamId } of new Set([solo, team])) {
      const member = this.member(teamId, userId);
      if (member === undefined || member.name === displayName) continue;
      member.name = displayName;
      this.changed.add(teamId);
    }
    return team;
  }

  // a player's solo team; a new, empty one if they have none
  ensureSolo(userId: string, displayName: string, now: Date): TeamRecord {
    const existing = this.soloOf(userId);
    if (existing) return existing;
    const team: TeamRecord = {
      worldId: this.worldId,
      teamId: this.nextTeamId,
      name: soloTeamName(displayName),
      solo: true,
      members: [{ userId, role: "owner", joinedAt: now, name: displayName }],
    };
    this.keep(team);
    this.changed.add(team.teamId);
    return team;
  }

  rename(teamId: number, name: string): void {
    const team = this.teams.get(teamId);
    if (team === undefined || team.name === name) return;
    team.name = name;
    this.changed.add(teamId);
  }

  setRole(teamId: number, userId: string, role: TeamRole): void {
    const member = this.member(teamId, userId);
    if (member === undefined || member.role === role) return;
    member.role = role;
    this.changed.add(teamId);
  }

  // The player joins a team from their solo team. If the team was its
  // owner's solo team, it is a shared one now, and the owner gets a new
  // solo team (#242).
  join(teamId: number, userId: string, now: Date): void {
    const team = this.teams.get(teamId);
    const solo = this.soloOf(userId);
    if (team === undefined || solo === undefined) return;
    const { solo: wasSolo, members } = team;
    const name = solo.members[0]?.name;
    this.apply(
      joinTeam(this.stateOf(team), userId, this.stateOf(solo), now.getTime()),
      new Map([[userId, name]]),
    );
    this.sharedByUser.set(userId, teamId);
    if (!wasSolo) return;
    for (const founder of members) {
      this.soloByUser.delete(founder.userId);
      this.sharedByUser.set(founder.userId, teamId);
      this.ensureSolo(founder.userId, founder.name ?? team.name, now);
    }
  }

  // The player leaves their shared team, by choice, removed or banned
  // (#33, #37, #97); null if they are in none. pick chooses among the
  // admins when an owner leaves without a successor.
  leave(
    userId: string,
    successor: string | null,
    now: Date,
    pick: (count: number) => number,
  ): LeaveOutcome | null {
    const teamId = this.sharedByUser.get(userId);
    const team = teamId === undefined ? undefined : this.teams.get(teamId);
    if (team === undefined) return null;
    const names = new Map(team.members.map((m) => [m.userId, m.name]));
    const result = leaveTeam(
      this.stateOf(team),
      userId,
      (id) => this.stateOf(this.ensureSolo(id, names.get(id) ?? "", now)),
      successor,
      pick,
    );
    const left = result.disbanded
      ? team.members.map((member) => member.userId)
      : [userId];
    for (const id of left) this.sharedByUser.delete(id);
    this.apply(result.team, names);
    for (const solo of result.solos) this.apply(solo, names);
    const { disbanded, newOwner } = result;
    return { team, left, disbanded, newOwner };
  }

  // what core's rules work on
  stateOf(team: TeamRecord): TeamState {
    const progress = this.progress.get(team.teamId);
    return {
      teamId: team.teamId,
      solo: team.solo,
      members: team.members.map(({ userId, role, joinedAt }) => ({
        userId,
        role,
        joinedAt: joinedAt.getTime(),
      })),
      obtained: [...(progress?.obtained ?? [])],
      phases: (progress?.phases ?? []).map(({ phase, completedAt }) => ({
        phase,
        completedAt: completedAt.getTime(),
      })),
    };
  }

  // a state after a change, back into the records
  private apply(
    state: TeamState,
    names: ReadonlyMap<string, string | undefined>,
  ): void {
    const team = this.teams.get(state.teamId);
    if (team === undefined) return;
    const before = new Map(team.members.map((m) => [m.userId, m]));
    team.solo = state.solo;
    team.members = state.members.map(({ userId, role, joinedAt }) => {
      const name = before.get(userId)?.name ?? names.get(userId);
      const member = { userId, role, joinedAt: new Date(joinedAt) };
      return name === undefined ? member : { ...member, name };
    });
    this.progress.set(state.teamId, {
      obtained: new Set(state.obtained),
      phases: state.phases.map(({ phase, completedAt }) => ({
        phase,
        completedAt: new Date(completedAt),
      })),
    });
    this.changed.add(state.teamId);
  }

  // records the items as obtained by the team; true if any was new
  recordObtained(teamId: number, items: readonly ItemId[]): boolean {
    let progress = this.progress.get(teamId);
    if (!progress) {
      progress = { obtained: new Set(), phases: [] };
      this.progress.set(teamId, progress);
    }
    const { obtained } = progress;
    const before = obtained.size;
    for (const item of items) obtained.add(item);
    return obtained.size > before;
  }

  obtainedBy(teamId: number): ReadonlySet<string> {
    return this.progress.get(teamId)?.obtained ?? new Set();
  }

  // the team's highest open tier: tiers 0 and 1, and one more per completed
  // engine phase (#64), of which there are none before Stage 4
  tierOf(teamId: number): number {
    const phases = this.progress.get(teamId)?.phases ?? [];
    return teamTier(completedInOrder(phases.map(({ phase }) => phase)));
  }

  unlocksOf(teamId: number): TeamUnlocks {
    return { tier: this.tierOf(teamId), obtained: this.obtainedBy(teamId) };
  }

  // the Unlocks message: the items this catalogue knows, in its order
  unlocksMessage(teamId: number): Unlocks {
    const obtained = this.obtainedBy(teamId);
    return {
      type: "Unlocks",
      tier: this.tierOf(teamId),
      obtained: ITEM_IDS.filter((item) => obtained.has(item)),
    };
  }

  progressRecord(teamId: number): TeamProgressRecord {
    const phases = this.progress.get(teamId)?.phases ?? [];
    return {
      worldId: this.worldId,
      teamId,
      obtained: [...this.obtainedBy(teamId)],
      ...(phases.length === 0
        ? {}
        : { phases: phases.map((phase) => ({ ...phase })) }),
    };
  }
}
