// The open team invitations of a loaded world (Stage 3 Task 7, #46): only in
// memory, since they last 5 minutes at most and only while both players
// stay in the world (rules/teams.ts INVITE_MS). WorldRuntime decides when
// one ends.

export interface TeamInvite {
  teamId: number;
  userId: string; // who is invited
  by: string; // who invited, by user id
  from: string; // and by display name
  expiresAt: number;
}

export class TeamInvites {
  private open: TeamInvite[] = []; // oldest first

  // a new invitation replaces the team's earlier one to the same player
  add(invite: TeamInvite): void {
    this.remove(
      ({ teamId, userId }) =>
        teamId === invite.teamId && userId === invite.userId,
    );
    this.open.push(invite);
  }

  find(teamId: number, userId: string): TeamInvite | undefined {
    return this.open.find(
      (invite) => invite.teamId === teamId && invite.userId === userId,
    );
  }

  // the players a team has invited
  ofTeam(teamId: number): TeamInvite[] {
    return this.open.filter((invite) => invite.teamId === teamId);
  }

  // a player's own invitations, newest first
  ofUser(userId: string): TeamInvite[] {
    return this.open.filter((invite) => invite.userId === userId).reverse();
  }

  // takes out and returns those that match
  remove(ended: (invite: TeamInvite) => boolean): TeamInvite[] {
    const removed = this.open.filter(ended);
    if (removed.length > 0) {
      this.open = this.open.filter((invite) => !removed.includes(invite));
    }
    return removed;
  }
}
