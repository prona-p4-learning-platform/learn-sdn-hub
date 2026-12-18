import {
  ITEM_IDS,
  type ItemId,
  type TeamUnlocks,
  type Unlocks,
  soloTeamName,
  teamTier,
} from "@learn-sdn-hub/automata-core";

import type { TeamProgressRecord, TeamRecord } from "../store/Store";

// The teams of a loaded world (#27, #29): read when the world loads, kept
// here and written through the world's batch. Every player is in a team; a
// player without one gets a solo team on their first visit, named after
// their display name (#108). Team ids count up per world. Each team
// records the items its members obtained (#74); ids this server does not
// know stay recorded for a later catalogue. Joining, leaving and the rest
// of team management are Task 7.

export class Teams {
  private readonly teams = new Map<number, TeamRecord>();
  private readonly teamByUser = new Map<string, number>();
  private readonly obtained = new Map<number, Set<string>>();
  private nextTeamId = 1;

  constructor(
    private readonly worldId: string,
    teams: readonly TeamRecord[],
    progress: readonly TeamProgressRecord[],
  ) {
    for (const team of teams) {
      this.teams.set(team.teamId, team);
      for (const member of team.members) {
        this.teamByUser.set(member.userId, team.teamId);
      }
      this.nextTeamId = Math.max(this.nextTeamId, team.teamId + 1);
    }
    for (const record of progress) {
      this.obtained.set(record.teamId, new Set(record.obtained));
    }
  }

  get(teamId: number): TeamRecord | undefined {
    return this.teams.get(teamId);
  }

  teamOf(userId: string): TeamRecord | undefined {
    const teamId = this.teamByUser.get(userId);
    return teamId === undefined ? undefined : this.teams.get(teamId);
  }

  // the player's team, or a new solo team (created: true) to write
  ensureTeam(
    userId: string,
    displayName: string,
    now: Date,
  ): { team: TeamRecord; created: boolean } {
    const existing = this.teamOf(userId);
    if (existing) return { team: existing, created: false };
    const team: TeamRecord = {
      worldId: this.worldId,
      teamId: this.nextTeamId++,
      name: soloTeamName(displayName),
      solo: true,
      members: [{ userId, role: "owner", joinedAt: now }],
    };
    this.teams.set(team.teamId, team);
    this.teamByUser.set(userId, team.teamId);
    return { team, created: true };
  }

  // records the items as obtained by the team; true if any was new
  recordObtained(teamId: number, items: readonly ItemId[]): boolean {
    let obtained = this.obtained.get(teamId);
    if (!obtained) {
      obtained = new Set();
      this.obtained.set(teamId, obtained);
    }
    const before = obtained.size;
    for (const item of items) obtained.add(item);
    return obtained.size > before;
  }

  obtainedBy(teamId: number): ReadonlySet<string> {
    return this.obtained.get(teamId) ?? new Set();
  }

  // the team's highest open tier: tiers 0 and 1 until Stage 4's engine
  // phases open more (#64)
  tierOf(_teamId: number): number {
    return teamTier(0);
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
    return {
      worldId: this.worldId,
      teamId,
      obtained: [...this.obtainedBy(teamId)],
    };
  }
}
