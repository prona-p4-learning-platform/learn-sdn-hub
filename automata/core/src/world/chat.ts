// The chat (Stage 3 Task 9, #107): team and world channel, and pings. The
// client sends what chatText makes of the typed line; the wire carries
// nothing else, so a message is always one readable line.

import { isText } from "../protocol/fields";

export const CHAT_CHANNELS = ["team", "world"] as const;
export type ChatChannel = (typeof CHAT_CHANNELS)[number];

export const MAX_CHAT_LENGTH = 200; // code points
export const CHAT_KEPT = 100; // messages per world, in memory only
export const PING_SHOWN_MS = 10_000; // #252

// control characters, and those that change the direction of what follows,
// so no message can disguise the lines around it
const REMOVED = /[\p{Cc}\u{202a}-\u{202e}\u{2066}-\u{2069}]/gu;
// something to see: more than spaces and joiners
const VISIBLE = /[^\s\p{Cf}]/u;

export function isChatChannel(value: unknown): value is ChatChannel {
  return (CHAT_CHANNELS as readonly unknown[]).includes(value);
}

// a typed line as it is sent: one line, single spaces, none at the ends;
// null if nothing is left or it is too long
export function chatText(typed: string): string | null {
  const text = typed
    .replace(/\s+/gu, " ")
    .replace(REMOVED, "")
    .replace(/ {2,}/g, " ")
    .trim();
  return isText(text, MAX_CHAT_LENGTH) && VISIBLE.test(text) ? text : null;
}

export function isChatText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_CHAT_LENGTH * 2 &&
    chatText(value) === value
  );
}
