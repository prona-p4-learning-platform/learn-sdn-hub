import {
  type ControlMessage,
  type GatherProgress,
  type Message,
  ProtocolError,
  Tag,
  controlGuards,
  decodeMessage,
  encodeMessage,
  isClientMessage,
  isServerMessage,
} from "../../src/protocol";
import { REASON_CODES } from "../../src/protocol/codes";

// gathering and crafting on the wire (Stage 3 Task 3): the Gather and Craft
// requests, Unlocks, and the binary GatherProgress and ObjectHarvested

const check = (type: "Gather" | "Craft" | "Unlocks", payload: unknown) =>
  controlGuards[type](payload);

describe("Gather", () => {
  it("picks up loose stones and branches only", () => {
    const pickUp = { requestId: 1, op: "pickUp" };
    expect(check("Gather", { ...pickUp, target: "stone:-1:2:30" })).toEqual({
      type: "Gather",
      requestId: 1,
      op: "pickUp",
      target: "stone:-1:2:30",
    });
    expect(
      check("Gather", { ...pickUp, target: "branch:0:0:0" }),
    ).not.toBeNull();
    for (const target of [
      "tree:0:0:0",
      "rock:0:0:0",
      "wall:0:0:0",
      "dep:0:0:0",
    ]) {
      expect([target, check("Gather", { ...pickUp, target })]).toEqual([
        target,
        null,
      ]);
    }
  });

  it("starts on trees, formations and deposits only", () => {
    const start = { requestId: 1, op: "start" };
    for (const target of [
      "tree:0:0:0",
      "rock:3:-4:5",
      "wall:0:0:1",
      "dep:-9:9:12",
    ]) {
      expect([target, check("Gather", { ...start, target })]).toEqual([
        target,
        { type: "Gather", requestId: 1, op: "start", target },
      ]);
    }
    for (const target of ["stone:0:0:0", "branch:0:0:0"]) {
      expect(check("Gather", { ...start, target })).toBeNull();
    }
  });

  it("refuses ids that are not canonical, too long or out of the wire's range", () => {
    const start = { requestId: 1, op: "start" };
    for (const target of [
      "tree:00:0:0",
      "tree:0:0",
      "ruin:0:0:0",
      "tree:32768:0:0",
      "dep:0:-32769:0",
      "tree:0:0:65536",
      "tree:0:0:" + "1".repeat(40),
      7,
    ]) {
      expect([target, check("Gather", { ...start, target })]).toEqual([
        target,
        null,
      ]);
    }
    expect(
      check("Gather", { ...start, target: "tree:32767:-32768:65535" }),
    ).not.toBeNull();
  });

  it("stops without a target, and knows only its ops", () => {
    expect(check("Gather", { requestId: 2, op: "stop", target: "x" })).toEqual({
      type: "Gather",
      requestId: 2,
      op: "stop",
    });
    expect(
      check("Gather", { requestId: 2, op: "fell", target: "tree:0:0:0" }),
    ).toBeNull();
  });
});

describe("Craft", () => {
  it("takes a known recipe and 1-100 of it", () => {
    expect(
      check("Craft", { requestId: 1, recipe: "stoneAxe", count: 1 }),
    ).toEqual({
      type: "Craft",
      requestId: 1,
      recipe: "stoneAxe",
      count: 1,
    });
    expect(
      check("Craft", { requestId: 1, recipe: "salve", count: 100 }),
    ).not.toBeNull();
    expect(
      check("Craft", { requestId: 1, recipe: "salve", count: 101 }),
    ).toBeNull();
    expect(
      check("Craft", { requestId: 1, recipe: "salve", count: 0 }),
    ).toBeNull();
    expect(
      check("Craft", { requestId: 1, recipe: "constructor", count: 1 }),
    ).toBeNull();
    expect(
      check("Craft", { requestId: 1, recipe: "ironPlate", count: 1 }),
    ).toBeNull();
  });
});

describe("Unlocks", () => {
  it("names the team's tier and the known items it obtained, each once", () => {
    expect(check("Unlocks", { tier: 1, obtained: ["wood", "stone"] })).toEqual({
      type: "Unlocks",
      tier: 1,
      obtained: ["wood", "stone"],
    });
    expect(check("Unlocks", { tier: 6, obtained: [] })).not.toBeNull();
    expect(check("Unlocks", { tier: 16, obtained: [] })).toBeNull();
    expect(
      check("Unlocks", { tier: 1, obtained: ["wood", "wood"] }),
    ).toBeNull();
    expect(check("Unlocks", { tier: 1, obtained: ["steel"] })).toBeNull();
    expect(check("Unlocks", { tier: 1, obtained: "wood" })).toBeNull();
  });
});

const progress: GatherProgress[] = [
  {
    type: "GatherProgress",
    target: "tree:-3:4:17",
    working: true,
    stepMs: 6000,
    elapsedMs: 0,
    remaining: 1,
    code: "ok",
  },
  {
    type: "GatherProgress",
    target: "dep:32767:-32768:65535",
    working: true,
    stepMs: 2000,
    elapsedMs: 50,
    remaining: null,
    code: "ok",
  },
  {
    type: "GatherProgress",
    target: "rock:0:0:2",
    working: false,
    stepMs: 1125,
    elapsedMs: 1125,
    remaining: 0,
    code: "inventory.full",
  },
];

describe("GatherProgress", () => {
  it.each(progress.map((message) => [message.target, message]))(
    "round-trips %s",
    (_target, message) => {
      const frame = encodeMessage(message);
      expect(frame[0]).toBe(0x4d);
      expect(decodeMessage(frame)).toEqual(message);
    },
  );

  it("lays out the target as kind, region and index", () => {
    const frame = encodeMessage(progress[0]);
    expect([...frame]).toEqual([
      0x4d,
      1, // working
      0, // tree
      0xfd,
      0xff, // rx -3
      4,
      0, // rz
      17,
      0, // index
      0x70,
      0x17, // 6000 ms
      0,
      0,
      1,
      0, // remaining
      0, // ok
    ]);
    // a deposit is kind 5; endless is 0xffff
    const deposit = encodeMessage(progress[1]);
    expect(deposit[2]).toBe(5);
    expect([deposit[13], deposit[14]]).toEqual([0xff, 0xff]);
    // the code is its index in REASON_CODES
    expect(encodeMessage(progress[2]).at(-1)).toBe(
      REASON_CODES.indexOf("inventory.full"),
    );
  });

  it("refuses an elapsed time past the step, and unknown kinds or codes", () => {
    expect(() => encodeMessage({ ...progress[0], elapsedMs: 6001 })).toThrow(
      ProtocolError,
    );
    expect(() => encodeMessage({ ...progress[0], target: "stone" })).toThrow(
      ProtocolError,
    );
    const frame = encodeMessage(progress[0]);
    const badKind = frame.slice();
    badKind[2] = 6;
    expect(() => decodeMessage(badKind)).toThrow(ProtocolError);
    const badCode = frame.slice();
    badCode[badCode.length - 1] = REASON_CODES.length;
    expect(() => decodeMessage(badCode)).toThrow(ProtocolError);
    expect(() => decodeMessage(frame.slice(0, -1))).toThrow(ProtocolError);
  });
});

describe("ObjectHarvested", () => {
  it("round-trips an object id as kind, region and index", () => {
    const message: Message = {
      type: "ObjectHarvested",
      objectId: "branch:-1:2:300",
    };
    const frame = encodeMessage(message);
    expect([...frame]).toEqual([0x50, 2, 0xff, 0xff, 2, 0, 0x2c, 0x01]);
    expect(decodeMessage(frame)).toEqual(message);
    expect(() =>
      encodeMessage({ type: "ObjectHarvested", objectId: "dep:0:0:0" }),
    ).toThrow(ProtocolError);
  });
});

describe("tags and direction", () => {
  it("puts the requests at 0x35 and 0x36, Unlocks at 0x3c", () => {
    expect([Tag.Gather, Tag.Craft, Tag.Unlocks]).toEqual([0x35, 0x36, 0x3c]);
    expect([Tag.GatherProgress, Tag.ObjectHarvested]).toEqual([0x4d, 0x50]);
  });

  it("knows who sends them", () => {
    const gather = {
      type: "Gather",
      requestId: 1,
      op: "stop",
    } as ControlMessage;
    const craft = {
      type: "Craft",
      requestId: 1,
      recipe: "salve",
      count: 1,
    } as ControlMessage;
    const unlocks: Message = { type: "Unlocks", tier: 1, obtained: [] };
    for (const message of [gather, craft]) {
      expect(isClientMessage(message)).toBe(true);
      expect(isServerMessage(message)).toBe(false);
    }
    for (const message of [
      unlocks,
      progress[0],
      { type: "ObjectHarvested", objectId: "tree:0:0:0" } as Message,
    ]) {
      expect(isServerMessage(message)).toBe(true);
      expect(isClientMessage(message)).toBe(false);
    }
  });
});
