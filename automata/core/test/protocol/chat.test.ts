import {
  type ChatMessage,
  type ControlMessage,
  MAX_FRAME_BYTES,
  type Ping,
  Tag,
  controlGuards,
  decodeMessage,
  encodeMessage,
  isClientMessage,
  isServerMessage,
  isWorldControlTag,
} from "../../src/protocol";
import { MAX_CHAT_LENGTH } from "../../src/world/chat";

// chat, pings and going to a player on the wire (Stage 3 Task 9, #107, #228)

describe("Chat", () => {
  it.each([
    { op: "say", channel: "team", text: "Hallo" },
    { op: "say", channel: "world", text: "Grüße 🙂" },
    { op: "ping", x: -5376, y: 2052, z: 13_312 },
  ])("passes %j and drops unknown fields", (op) => {
    const request = { requestId: 1, ...op };
    const message = { type: "Chat", ...request } as ControlMessage;
    expect(controlGuards.Chat({ ...request, extra: 1 })).toEqual(message);
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
    expect(isClientMessage(message)).toBe(true);
    expect(isServerMessage(message)).toBe(false);
  });

  it.each([
    {},
    { op: "say", channel: "team" },
    { op: "say", text: "Hallo" },
    { op: "say", channel: "all", text: "Hallo" },
    { op: "say", channel: "world", text: "" },
    { op: "say", channel: "world", text: " Hallo" },
    { op: "say", channel: "world", text: "two\nlines" },
    { op: "say", channel: "world", text: "x".repeat(MAX_CHAT_LENGTH + 1) },
    { op: "ping", x: 0, z: 0 },
    { op: "ping", x: 0.5, y: 0, z: 0 },
    { op: "ping", x: 2 ** 31, y: 0, z: 0 },
  ])("refuses %j", (op) => {
    expect(controlGuards.Chat({ requestId: 1, ...op })).toBeNull();
  });

  it("goes to the world's worker on tag 0x3a", () => {
    expect(Tag.Chat).toBe(0x3a);
    expect(isWorldControlTag(Tag.Chat)).toBe(true);
  });
});

describe("ChatMessage", () => {
  const message: ChatMessage = {
    type: "ChatMessage",
    channel: "world",
    from: "Zoë",
    text: "Hallo",
    agoMs: 0,
  };

  it("round-trips on tag 0x3e, from the server only", () => {
    expect(Tag.ChatMessage).toBe(0x3e);
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
    expect(isServerMessage(message)).toBe(true);
    expect(isClientMessage(message)).toBe(false);
  });

  it.each([
    { channel: "all" },
    { from: "" },
    { text: "" },
    { text: "x".repeat(MAX_CHAT_LENGTH + 1) },
    { agoMs: -1 },
    { agoMs: 0.5 },
  ])("refuses %j", (change) => {
    const { type: _type, ...payload } = message;
    expect(controlGuards.ChatMessage({ ...payload, ...change })).toBeNull();
  });

  it("fits one frame at its largest", () => {
    const largest = {
      ...message,
      from: "𠀀".repeat(32),
      text: "𠀀".repeat(MAX_CHAT_LENGTH),
      agoMs: 0xffff_ffff,
    };
    const frame = encodeMessage(largest);
    expect(frame.length).toBeLessThan(MAX_FRAME_BYTES);
    expect(decodeMessage(frame)).toEqual(largest);
  });
});

describe("Ping", () => {
  const ping: Ping = {
    type: "Ping",
    playerId: 7,
    x: -5376,
    y: 2052,
    z: 13_312,
  };

  it("is 16 bytes on tag 0x51, from the server only", () => {
    const frame = encodeMessage(ping);
    expect(frame[0]).toBe(0x51);
    expect(frame).toHaveLength(17);
    expect(decodeMessage(frame)).toEqual(ping);
    expect(isServerMessage(ping)).toBe(true);
    expect(isClientMessage(ping)).toBe(false);
  });
});

describe("Player{goTo} (#228)", () => {
  it("names the player by their id in the world", () => {
    const message: ControlMessage = {
      type: "Player",
      requestId: 1,
      op: "goTo",
      playerId: 4,
    };
    expect(
      controlGuards.Player({ requestId: 1, op: "goTo", playerId: 4, x: 1 }),
    ).toEqual(message);
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
  });

  it.each([{}, { playerId: "bob" }, { playerId: -1 }])(
    "refuses %j",
    (fields) => {
      expect(
        controlGuards.Player({ requestId: 1, op: "goTo", ...fields }),
      ).toBeNull();
    },
  );
});

describe("Mute and Unmute (#107)", () => {
  it("are requests to the lobby, by member id", () => {
    expect([Tag.Mute, Tag.Unmute]).toEqual([0x28, 0x29]);
    for (const type of ["Mute", "Unmute"] as const) {
      const message = { type, requestId: 1, worldId: "w1", memberId: "m1" };
      expect(isWorldControlTag(Tag[type])).toBe(false);
      expect(decodeMessage(encodeMessage(message))).toEqual(message);
      expect(isClientMessage(message)).toBe(true);
    }
  });
});
