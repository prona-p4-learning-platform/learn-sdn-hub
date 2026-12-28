import {
  CHAT_KEPT,
  type ChatChannel,
  type ChatMessage,
  type ChatOp,
  type ReasonCode,
  U32_MAX,
} from "@learn-sdn-hub/automata-core";

import { RateLimiter } from "../lobby/rateLimit";
import type { MuteRecord } from "../store/Store";

// The chat of a loaded world (Stage 3 Task 9, #107): the last 100 messages
// of both channels, in memory only, so they are gone once the world unloads;
// who is muted (#250) and whether the owner has the world chat on, both part
// of the world's metadata; and the rates of messages and pings, starting
// values of the 2026-12-10 refinement entry.

const SAYS_AT_ONCE = 5;
const SAY_REFILL_MS = 1000;
const PINGS_AT_ONCE = 1;
const PING_REFILL_MS = 2000;

interface KeptMessage {
  channel: ChatChannel;
  teamId: number; // the sender's when it was written
  from: string;
  text: string;
  at: number;
}

export class Chat {
  private readonly kept: KeptMessage[] = [];
  private readonly says: RateLimiter;
  private readonly pings: RateLimiter;
  private muted: ReadonlySet<string> = new Set();
  worldChat = true;

  constructor(private readonly now: () => number) {
    this.says = new RateLimiter(SAYS_AT_ONCE, SAY_REFILL_MS, now);
    this.pings = new RateLimiter(PINGS_AT_ONCE, PING_REFILL_MS, now);
  }

  setMutes(mutes: readonly MuteRecord[]): void {
    this.muted = new Set(mutes.map((mute) => mute.userId));
  }

  // why the player may not say or ping this now, or null; counts it
  // towards their rate if they may
  refusal(userId: string, request: ChatOp): ReasonCode | null {
    if (this.muted.has(userId)) return "chat.muted";
    const says = request.op === "say";
    if (says && request.channel === "world" && !this.worldChat) {
      return "chat.off";
    }
    const rate = says ? this.says : this.pings;
    return rate.take(userId) ? null : "rate.limited";
  }

  say(
    from: string,
    teamId: number,
    channel: ChatChannel,
    text: string,
  ): ChatMessage {
    const message = { channel, teamId, from, text, at: this.now() };
    this.kept.push(message);
    if (this.kept.length > CHAT_KEPT) this.kept.shift();
    return this.wire(message);
  }

  // what a player of the team reads of the kept messages, oldest first: the
  // world chat, unless it is off, and their own team's (#251)
  history(teamId: number): ChatMessage[] {
    return this.kept
      .filter((message) =>
        message.channel === "world"
          ? this.worldChat
          : message.teamId === teamId,
      )
      .map((message) => this.wire(message));
  }

  private wire({ channel, from, text, at }: KeptMessage): ChatMessage {
    const agoMs = Math.min(U32_MAX, Math.max(0, this.now() - at));
    return { type: "ChatMessage", channel, from, text, agoMs };
  }
}
