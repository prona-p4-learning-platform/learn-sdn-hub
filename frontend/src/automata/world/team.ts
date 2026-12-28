// The player's team as the server last sent it (Stage 3 Task 7, TeamView):
// its members, the players it invited, the player's own invitations and
// what happened to it. Buildings are the player's own team's by teamId,
// which changes when they join or leave one during a stay; Welcome's holds
// until the first TeamView. Times are the receiver's clock
// (performance.now), since the server sends how long an invitation lasts.

import type {
  ReasonCode,
  TeamMemberView,
  TeamRole,
  TeamView,
} from "@learn-sdn-hub/automata-core";

export const NEWS_SHOWN_MS = 8_000;

export interface Invitation {
  teamId: number;
  team: string;
  from: string; // who invited
  leftMs: number;
}

export interface TeamNews {
  id: number;
  code: ReasonCode; // team.joined and the like
  name: string; // of the player or team it is about
  until: number;
}

export class TeamState {
  private shown: TeamView | null = null;
  private receivedAt = 0;
  private news: TeamNews[] = [];
  private nextNewsId = 1;
  // grows with every change, for React
  version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly welcomeTeamId: number) {}

  get teamId(): number {
    return this.shown?.teamId ?? this.welcomeTeamId;
  }

  get view(): TeamView | null {
    return this.shown;
  }

  get you(): TeamMemberView | null {
    const { shown } = this;
    return shown?.members.find((m) => m.memberId === shown.you) ?? null;
  }

  get role(): TeamRole {
    return this.you?.role ?? "member";
  }

  // the player's open invitations, newest first
  invitations(now: number): Invitation[] {
    return (this.shown?.invites ?? [])
      .map(({ teamId, team, from, expiresInMs }) => ({
        teamId,
        team,
        from,
        leftMs: this.left(expiresInMs, now),
      }))
      .filter(({ leftMs }) => leftMs > 0);
  }

  // how long the team's invitation to this player still lasts, or 0
  invitedFor(playerId: number, now: number): number {
    const invited = this.shown?.invited.find((i) => i.playerId === playerId);
    return invited === undefined ? 0 : this.left(invited.expiresInMs, now);
  }

  newsAt(now: number): TeamNews[] {
    return this.news.filter(({ until }) => until > now);
  }

  receive(view: TeamView, now: number): void {
    this.shown = view;
    this.receivedAt = now;
    this.news = [
      ...this.newsAt(now),
      ...view.notes.map(({ code, name }) => ({
        id: this.nextNewsId++,
        code,
        name,
        until: now + NEWS_SHOWN_MS,
      })),
    ];
    this.version++;
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private left(expiresInMs: number, now: number): number {
    return Math.max(0, expiresInMs - (now - this.receivedAt));
  }
}
