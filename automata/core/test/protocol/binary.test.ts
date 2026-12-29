import {
  type BinaryMessage,
  type ExploredTiles,
  type InventoryView,
  MAX_FRAME_BYTES,
  ProtocolError,
  Tag,
  decodeMessage,
  encodeMessage,
  splitExploredTiles,
} from "../../src/protocol";
import {
  EXPLORED_TILE_BYTES,
  type ExploredTile,
} from "../../src/world/explored";
import { ITEM_IDS, type ItemId } from "../../src/catalog/items";
import { SUIT_SLOT } from "../../src/items/inventory";
import { encodeUtf8 } from "../../src/util/utf8";

const welcome = {
  type: "Welcome",
  protocolVersion: 2,
  worldId: "w1",
  playerId: 1,
  tick: 0,
  settings: {
    seed: 1,
    worldSize: 1,
    relief: 1,
    biomeSize: 1,
    deposits: 1,
    surfaceResources: 1,
  },
  generatorVersion: 1,
  dayTimeMs: 0,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  teamId: 1,
  devCommands: false,
} as const;

const examples: BinaryMessage[] = [
  {
    type: "Welcome",
    protocolVersion: 2,
    worldId: "w_3Fz9-kQ2xYb7",
    playerId: 7,
    tick: 123_456,
    settings: {
      seed: 0xffff_ffff,
      worldSize: 2,
      relief: 0,
      biomeSize: 1,
      deposits: 2,
      surfaceResources: 0,
    },
    generatorVersion: 1,
    dayTimeMs: 1_799_999,
    x: -5376,
    y: 2052,
    z: 13_312,
    yaw: 4096,
    teamId: 0xffff_ffff,
    devCommands: true,
  },
  { type: "Move", seq: 0, correction: 0, flags: 0, x: 0, y: 0, z: 0, yaw: 0 },
  {
    type: "Move",
    seq: 0xffff_ffff,
    correction: 255,
    flags: 3,
    x: -0x8000_0000,
    y: 0x7fff_ffff,
    z: 16_384 * 256,
    yaw: 0xffff,
  },
  { type: "PlayerStates", tick: 42, entries: [] },
  {
    type: "PlayerStates",
    tick: 0xffff_ffff,
    entries: [
      {
        playerId: 1,
        flags: 0,
        x: 256,
        y: -512,
        z: 1_024,
        yaw: 16_384,
        held: "stoneAxe",
      },
      { playerId: 2, flags: 1, x: -1, y: 0, z: 1, yaw: 65_535, held: null },
      {
        playerId: 0xffff_ffff,
        flags: 0,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        held: ITEM_IDS[ITEM_IDS.length - 1],
      },
    ],
  },
  { type: "PlayerJoined", playerId: 3, displayName: "Jürgen Müßig" },
  { type: "PlayerJoined", playerId: 4, displayName: "東京の🙂" },
  { type: "PlayerLeft", playerId: 3 },
  { type: "Ping", playerId: 0xffff_ffff, x: -5376, y: 2052, z: 13_312 },
  {
    type: "PositionCorrection",
    seq: 7,
    correction: 1,
    x: -5376,
    y: 2052,
    z: 13_312,
  },
  {
    type: "PositionCorrection",
    seq: 0xffff_ffff,
    correction: 255,
    x: 0,
    y: 0,
    z: 0,
  },
];

// a binary frame built by hand: tag, then little-endian fields
function frame(tag: number, ...fields: [number, number][]): Uint8Array {
  const size = fields.reduce((sum, [bytes]) => sum + bytes, 1);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out[0] = tag;
  let offset = 1;
  for (const [bytes, value] of fields) {
    if (bytes === 1) view.setUint8(offset, value);
    if (bytes === 2) view.setUint16(offset, value, true);
    if (bytes === 4) view.setInt32(offset, value, true);
    offset += bytes;
  }
  return out;
}

function playerJoinedFrame(nameBytes: Uint8Array): Uint8Array {
  const head = frame(Tag.PlayerJoined, [4, 9], [1, nameBytes.length]);
  const out = new Uint8Array(head.length + nameBytes.length);
  out.set(head);
  out.set(nameBytes, head.length);
  return out;
}

describe("binary messages", () => {
  it.each(examples.map((message) => [message.type, message]))(
    "round-trips %s",
    (_type, message) => {
      const encoded = encodeMessage(message);

      expect(encoded[0]).toBe(Tag[message.type]);
      expect(decodeMessage(encoded)).toEqual(message);
    },
  );

  it("lays out Move as little-endian fields (positions in 1/256 m)", () => {
    const encoded = encodeMessage({
      type: "Move",
      seq: 5,
      correction: 3,
      flags: 1,
      x: -256,
      y: 512,
      z: 1,
      yaw: 0x1234,
    });

    expect(encoded).toEqual(
      frame(
        Tag.Move,
        [4, 5],
        [1, 3],
        [1, 1],
        [4, -256],
        [4, 512],
        [4, 1],
        [2, 0x1234],
      ),
    );
  });

  it.each(examples.map((message) => [message.type, message]))(
    "rejects a truncated %s",
    (_type, message) => {
      const encoded = encodeMessage(message);

      expect(() =>
        decodeMessage(encoded.subarray(0, encoded.length - 1)),
      ).toThrow(ProtocolError);
    },
  );

  it.each(examples.map((message) => [message.type, message]))(
    "rejects %s with trailing bytes",
    (_type, message) => {
      const encoded = encodeMessage(message);
      const longer = new Uint8Array(encoded.length + 1);
      longer.set(encoded);

      expect(() => decodeMessage(longer)).toThrow(ProtocolError);
    },
  );

  it("rejects PlayerStates whose count exceeds its entries", () => {
    const encoded = encodeMessage({
      type: "PlayerStates",
      tick: 1,
      entries: [
        { playerId: 1, flags: 0, x: 0, y: 0, z: 0, yaw: 0, held: null },
      ],
    });
    new DataView(encoded.buffer).setUint16(5, 2, true);

    expect(() => decodeMessage(encoded)).toThrow(ProtocolError);
  });

  it("rejects unknown flag bits in Move and PlayerStates", () => {
    const move = encodeMessage({
      type: "Move",
      seq: 1,
      correction: 0,
      flags: 2,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
    });
    move[6] = 4; // the flags byte after tag, seq and correction
    expect(() => decodeMessage(move)).toThrow(ProtocolError);
    const states = encodeMessage({
      type: "PlayerStates",
      tick: 1,
      entries: [
        { playerId: 1, flags: 0, x: 0, y: 0, z: 0, yaw: 0, held: null },
      ],
    });
    states[11] = 0x80; // tag, tick, count, playerId, then flags
    expect(() => decodeMessage(states)).toThrow(ProtocolError);
  });

  it("sends the item in hand in one byte and rejects an unknown one", () => {
    const states = (held: ItemId | null) =>
      encodeMessage({
        type: "PlayerStates",
        tick: 1,
        entries: [{ playerId: 1, flags: 0, x: 0, y: 0, z: 0, yaw: 0, held }],
      });
    expect(states(null).at(-1)).toBe(0);
    expect(states(ITEM_IDS[0]).at(-1)).toBe(1);
    expect(states("salve")).toHaveLength(states(null).length);

    const unknown = states(null);
    unknown[unknown.length - 1] = ITEM_IDS.length + 1;
    expect(() => decodeMessage(unknown)).toThrow(ProtocolError);
    // Object.prototype's names are no items
    expect(() => states("constructor" as ItemId)).toThrow(ProtocolError);
    // every item, and none, fits the byte
    expect(ITEM_IDS.length).toBeLessThan(256);
  });

  it("checks display names on decode: length, emptiness and UTF-8", () => {
    const valid = encodeUtf8("ä".repeat(32));
    const tooLong = encodeUtf8("ä".repeat(33));

    expect(decodeMessage(playerJoinedFrame(valid))).toEqual({
      type: "PlayerJoined",
      playerId: 9,
      displayName: "ä".repeat(32),
    });
    expect(() => decodeMessage(playerJoinedFrame(tooLong))).toThrow(
      ProtocolError,
    );
    expect(() => decodeMessage(playerJoinedFrame(new Uint8Array(0)))).toThrow(
      ProtocolError,
    );
    expect(() =>
      decodeMessage(playerJoinedFrame(Uint8Array.from([0x41, 0xc3]))),
    ).toThrow(ProtocolError);
  });

  it.each<[string, BinaryMessage]>([
    [
      "x beyond i32",
      {
        type: "Move",
        seq: 0,
        correction: 0,
        flags: 0,
        x: 2 ** 31,
        y: 0,
        z: 0,
        yaw: 0,
      },
    ],
    [
      "a fractional y",
      {
        type: "Move",
        seq: 0,
        correction: 0,
        flags: 0,
        x: 0,
        y: 1.5,
        z: 0,
        yaw: 0,
      },
    ],
    [
      "yaw beyond u16",
      {
        type: "Move",
        seq: 0,
        correction: 0,
        flags: 0,
        x: 0,
        y: 0,
        z: 0,
        yaw: 65_536,
      },
    ],
    [
      "a negative seq",
      {
        type: "Move",
        seq: -1,
        correction: 0,
        flags: 0,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
      },
    ],
    [
      "NaN in z",
      {
        type: "Move",
        seq: 0,
        correction: 0,
        flags: 0,
        x: 0,
        y: 0,
        z: Number.NaN,
        yaw: 0,
      },
    ],
    [
      "an unknown flag",
      {
        type: "Move",
        seq: 0,
        correction: 0,
        flags: 8,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
      },
    ],
    [
      "a correction beyond u8",
      {
        type: "Move",
        seq: 0,
        correction: 256,
        flags: 0,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
      },
    ],
    [
      "a correction beyond u8",
      { type: "PositionCorrection", seq: 0, correction: 300, x: 0, y: 0, z: 0 },
    ],
    [
      "a display name over 32 characters",
      { type: "PlayerJoined", playerId: 1, displayName: "x".repeat(33) },
    ],
    [
      "an empty display name",
      { type: "PlayerJoined", playerId: 1, displayName: "" },
    ],
    ["a world id with spaces", { ...welcome, worldId: "a b" }],
    [
      "a world size out of range",
      { ...welcome, settings: { ...welcome.settings, worldSize: 3 } },
    ],
    ["a time of day past the cycle", { ...welcome, dayTimeMs: 1_800_000 }],
    ["a team id beyond u32", { ...welcome, teamId: 2 ** 32 }],
  ])("refuses to encode %s", (_name, message) => {
    expect(() => encodeMessage(message)).toThrow(ProtocolError);
  });
});

describe("ExploredTiles (Task 7a)", () => {
  function tile(tx: number, tz: number, fill: number): ExploredTile {
    return { tx, tz, bits: new Uint8Array(EXPLORED_TILE_BYTES).fill(fill) };
  }

  it("round-trips tiles with negative indices", () => {
    const message: BinaryMessage = {
      type: "ExploredTiles",
      tiles: [tile(-16, 16, 0xff), tile(0, -1, 0x5a)],
    };
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
    expect(
      decodeMessage(encodeMessage({ type: "ExploredTiles", tiles: [] })),
    ).toEqual({ type: "ExploredTiles", tiles: [] });
  });

  it("splits a fully explored large world into frames under 64 KiB", () => {
    // 16 384 m radius: tiles -16..16 on both axes
    const tiles: ExploredTile[] = [];
    for (let tz = -16; tz <= 16; tz++) {
      for (let tx = -16; tx <= 16; tx++) tiles.push(tile(tx, tz, 0xff));
    }
    const messages = splitExploredTiles(tiles);
    expect(messages.length).toBeGreaterThan(1);
    let count = 0;
    for (const message of messages) {
      const bytes = encodeMessage(message);
      expect(bytes.length).toBeLessThanOrEqual(MAX_FRAME_BYTES);
      count += (decodeMessage(bytes) as ExploredTiles).tiles.length;
    }
    expect(count).toBe(33 * 33);
    expect(splitExploredTiles([])).toEqual([]);
  });

  it("copies the bits it splits off", () => {
    const own = tile(0, 0, 0);
    const [message] = splitExploredTiles([own]);
    own.bits[0] = 1;
    expect(message.tiles[0].bits[0]).toBe(0);
  });

  it("refuses tiles of the wrong size and truncated frames", () => {
    expect(() =>
      encodeMessage({
        type: "ExploredTiles",
        tiles: [{ tx: 0, tz: 0, bits: new Uint8Array(3) }],
      }),
    ).toThrow(ProtocolError);
    const bytes = encodeMessage({
      type: "ExploredTiles",
      tiles: [tile(0, 0, 1)],
    });
    expect(() => decodeMessage(bytes.subarray(0, bytes.length - 1))).toThrow(
      ProtocolError,
    );
  });
});

describe("InventoryView (Stage 3 Task 1)", () => {
  const view: InventoryView = {
    type: "InventoryView",
    selected: 2,
    slots: [
      { slot: 0, item: "stonePickaxe", count: 1 },
      { slot: 3, item: "wood", count: 100 },
      { slot: 39, item: "wiredFrame", count: 10 },
      { slot: SUIT_SLOT, item: "heatSuit", count: 1 },
    ],
  };

  it("round-trips the slots that hold something, and the selection", () => {
    expect(decodeMessage(encodeMessage(view))).toEqual(view);
    const empty: InventoryView = {
      type: "InventoryView",
      selected: 7,
      slots: [],
    };
    expect(decodeMessage(encodeMessage(empty))).toEqual(empty);
  });

  it("sends items as their catalogue index, two bytes each", () => {
    const bytes = encodeMessage({
      type: "InventoryView",
      selected: 0,
      slots: [{ slot: 5, item: ITEM_IDS[1], count: 7 }],
    });
    expect(bytes).toEqual(
      frame(Tag.InventoryView, [1, 0], [1, 1], [1, 5], [2, 1], [2, 7]),
    );
    expect(Tag.InventoryView).toBe(0x47);
  });

  it.each<[string, InventoryView]>([
    ["a selection beyond the hotbar", { ...view, selected: 8 }],
    [
      "a slot beyond the suit slot",
      { ...view, slots: [{ slot: 41, item: "wood", count: 1 }] },
    ],
    [
      "slots out of order",
      {
        ...view,
        slots: [
          { slot: 3, item: "wood", count: 1 },
          { slot: 1, item: "wood", count: 1 },
        ],
      },
    ],
    [
      "a slot twice",
      {
        ...view,
        slots: [
          { slot: 3, item: "wood", count: 1 },
          { slot: 3, item: "stone", count: 1 },
        ],
      },
    ],
    [
      "more than a stack",
      { ...view, slots: [{ slot: 0, item: "wiredFrame", count: 11 }] },
    ],
    [
      "an empty stack",
      { ...view, slots: [{ slot: 0, item: "wood", count: 0 }] },
    ],
    [
      "wood in the suit slot",
      { ...view, slots: [{ slot: SUIT_SLOT, item: "wood", count: 1 }] },
    ],
    [
      "an unknown item",
      {
        ...view,
        slots: [{ slot: 0, item: "ironPlate" as ItemId, count: 1 }],
      },
    ],
  ])("refuses to encode %s", (_name, message) => {
    expect(() => encodeMessage(message)).toThrow(ProtocolError);
  });

  it("refuses an item index past the catalogue on decode", () => {
    const bytes = frame(
      Tag.InventoryView,
      [1, 0],
      [1, 1],
      [1, 0],
      [2, ITEM_IDS.length],
      [2, 1],
    );
    expect(() => decodeMessage(bytes)).toThrow(ProtocolError);
  });

  it("refuses slots out of order and counts beyond a stack on decode", () => {
    const wood = ITEM_IDS.indexOf("wood");
    expect(() =>
      decodeMessage(
        frame(
          Tag.InventoryView,
          [1, 0],
          [1, 2],
          [1, 4],
          [2, wood],
          [2, 1],
          [1, 4],
          [2, wood],
          [2, 1],
        ),
      ),
    ).toThrow(ProtocolError);
    expect(() =>
      decodeMessage(
        frame(Tag.InventoryView, [1, 0], [1, 1], [1, 4], [2, wood], [2, 101]),
      ),
    ).toThrow(ProtocolError);
  });
});
