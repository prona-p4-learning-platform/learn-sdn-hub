// The chat of this stay (Stage 3 Task 9, #107): the lines the server sent,
// both channels in one list (#253), those written before the player entered
// too (#251), and the channel they write to. Times are the receiver's clock
// (performance.now), since the server sends how long ago a line was written.

import type { ChatChannel, ChatMessage } from "@learn-sdn-hub/automata-core";

export const CHAT_SHOWN_MS = 10_000; // while playing (#253)
export const MAX_LINES = 200;

export interface ChatLine {
  id: number;
  channel: ChatChannel;
  from: string;
  text: string;
  at: number;
}

export class ChatState {
  lines: readonly ChatLine[] = [];
  private nextId = 1;
  private chosen: ChatChannel | null = null;
  // grows with every line, for React
  version = 0;
  private readonly listeners = new Set<() => void>();

  receive({ channel, from, text, agoMs }: ChatMessage, now: number): void {
    const line = { id: this.nextId++, channel, from, text, at: now - agoMs };
    this.lines = [...this.lines, line].slice(-MAX_LINES);
    this.version++;
    for (const listener of this.listeners) listener();
  }

  // the lines of the last 10 s
  recent(now: number, shownMs = CHAT_SHOWN_MS): ChatLine[] {
    return this.lines.filter(({ at }) => now - at < shownMs);
  }

  // the player's last choice, else the team of a shared team, and the world
  // for a player on their own
  channel(solo: boolean): ChatChannel {
    return this.chosen ?? (solo ? "world" : "team");
  }

  choose(channel: ChatChannel): void {
    this.chosen = channel;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
