import type { ChatMessage } from "@learn-sdn-hub/automata-core";
import { describe, expect, it } from "vitest";

import { CHAT_SHOWN_MS, ChatState, MAX_LINES } from "../chat";

// the chat of this stay (Stage 3 Task 9, #107, #251, #253)

const line = (text: string, rest: Partial<ChatMessage> = {}): ChatMessage => ({
  type: "ChatMessage",
  channel: "world",
  from: "Ada",
  text,
  agoMs: 0,
  ...rest,
});

describe("ChatState", () => {
  it("keeps the lines in order and tells React", () => {
    const chat = new ChatState();
    let changes = 0;
    chat.subscribe(() => changes++);
    chat.receive(line("eins", { agoMs: 60_000 }), 100_000);
    chat.receive(line("zwei", { channel: "team", from: "Bob" }), 100_000);
    expect(chat.lines).toMatchObject([
      { channel: "world", from: "Ada", text: "eins", at: 40_000 },
      { channel: "team", from: "Bob", text: "zwei", at: 100_000 },
    ]);
    expect(changes).toBe(2);
    expect(chat.version).toBe(2);
    expect(new Set(chat.lines.map(({ id }) => id)).size).toBe(2);
  });

  it("shows a line for 10 s, and old ones from before entering not at all", () => {
    const chat = new ChatState();
    chat.receive(line("alt", { agoMs: 60_000 }), 1000);
    chat.receive(line("eben", { agoMs: 9_000 }), 1000);
    chat.receive(line("neu"), 1000);
    const shown = (now: number) => chat.recent(now).map(({ text }) => text);
    expect(CHAT_SHOWN_MS).toBe(10_000);
    expect(shown(1000)).toEqual(["eben", "neu"]);
    expect(shown(2500)).toEqual(["neu"]);
    expect(shown(11_000)).toEqual([]);
    expect(chat.lines).toHaveLength(3);
  });

  it("forgets the oldest lines of a long stay", () => {
    const chat = new ChatState();
    for (let i = 0; i <= MAX_LINES; i++) chat.receive(line(`${i}`), i);
    expect(chat.lines).toHaveLength(MAX_LINES);
    expect(chat.lines[0].text).toBe("1");
  });

  it("starts in the team's channel in a shared team, then stays at the last choice", () => {
    const chat = new ChatState();
    expect(chat.channel(false)).toBe("team");
    expect(chat.channel(true)).toBe("world"); // a solo team
    chat.choose("world");
    expect(chat.channel(false)).toBe("world");
    chat.choose("team");
    expect(chat.channel(true)).toBe("team");
  });
});
