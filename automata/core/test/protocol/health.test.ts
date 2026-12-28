import {
  type ControlMessage,
  type Health,
  Tag,
  controlGuards,
  decodeMessage,
  encodeMessage,
  isClientMessage,
  isServerMessage,
  isWorldControlTag,
} from "../../src/protocol";
import { RESPAWN_MS } from "../../src/rules/health";
import { MAX_SHOWN_CRATES } from "../../src/world/markers";

// health on the wire (Stage 3 Task 8, #143-#147)

const alive: Health = {
  type: "Health",
  health: 80,
  zone: null,
  suit: "none",
  cause: null,
  dead: null,
};

describe("Player", () => {
  it("uses the item in hand", () => {
    const message: ControlMessage = {
      type: "Player",
      requestId: 1,
      op: "useItem",
    };
    expect(
      controlGuards.Player({ requestId: 1, op: "useItem", extra: 1 }),
    ).toEqual(message);
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
    expect(isClientMessage(message)).toBe(true);
    expect(isServerMessage(message)).toBe(false);
    expect(Tag.Player).toBe(0x3b);
    expect(isWorldControlTag(Tag.Player)).toBe(true);
  });

  it.each([{}, { op: "respawn" }, { op: 1 }])("refuses %j", (op) => {
    // players come back by themselves (#246)
    expect(controlGuards.Player({ requestId: 1, ...op })).toBeNull();
  });

  it("refuses a missing request id", () => {
    expect(controlGuards.Player({ op: "useItem" })).toBeNull();
  });
});

describe("Health", () => {
  it.each<Partial<Health>>([
    {},
    { health: 100 },
    { health: 1, cause: "fall" },
    { health: 60, zone: "heat", cause: "heat" },
    { health: 60, zone: "cold", suit: "locked", cause: "cold" },
    { zone: "heat", suit: "protects" },
    { cause: "heal" },
    { health: 0, cause: "fall", dead: { respawnMs: RESPAWN_MS, crate: true } },
    { health: 0, cause: "heat", dead: { respawnMs: 0, crate: false } },
  ])("carries %j", (fields) => {
    const message: Health = { ...alive, ...fields };
    const frame = encodeMessage(message);
    expect(frame[0]).toBe(0x4f);
    expect(decodeMessage(frame)).toEqual(message);
    expect(isServerMessage(message)).toBe(true);
    expect(isClientMessage(message)).toBe(false);
  });

  it.each<Partial<Health>>([
    { health: 101 },
    { health: -1 },
    { health: 0.5 },
    { health: 0 }, // dead without a respawn
    { health: 5, dead: { respawnMs: 100, crate: false } },
    { health: 0, dead: { respawnMs: RESPAWN_MS + 1, crate: false } },
    { suit: "protects" }, // against nothing
  ])("refuses to send %j", (fields) => {
    expect(() => encodeMessage({ ...alive, ...fields })).toThrow();
  });

  it("refuses malformed frames", () => {
    const frame = encodeMessage(alive);
    for (let i = 1; i < frame.length; i++) {
      const broken = frame.slice();
      broken[i] = 0xff;
      expect(() => decodeMessage(broken)).toThrow();
    }
    expect(() => decodeMessage(frame.slice(0, -1))).toThrow();
    expect(() => decodeMessage(new Uint8Array([...frame, 0]))).toThrow();
  });
});

describe("MapMarkers", () => {
  const crate = { entityId: 7, x: 128, z: -384 };

  it("carries the player's death crates (#146)", () => {
    const message: ControlMessage = {
      type: "MapMarkers",
      markers: [],
      crates: [crate],
    };
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
    // left out without any
    const none: ControlMessage = { type: "MapMarkers", markers: [] };
    expect(decodeMessage(encodeMessage(none))).toEqual(none);
  });

  it.each([
    [[{ ...crate, entityId: 0 }]],
    [[{ ...crate, x: 0.5 }]],
    [[{ entityId: 7, x: 0 }]],
    ["crates"],
    [Array.from({ length: MAX_SHOWN_CRATES + 1 }, () => crate)],
  ])("refuses %j", (crates) => {
    expect(controlGuards.MapMarkers({ markers: [], crates })).toBeNull();
  });
});
