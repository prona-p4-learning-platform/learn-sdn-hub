import type { Entity } from "../../src/grid/entities";
import {
  type BinaryMessage,
  MAX_CONFIG_BYTES,
  MAX_FRAME_BYTES,
  MAX_SUBSCRIBED_REGIONS,
  ProtocolError,
  type RegionSnapshot,
  Tag,
  decodeMessage,
  encodeMessage,
  isClientMessage,
  isServerMessage,
  splitRegionSnapshot,
} from "../../src/protocol";
import { encodeUtf8 } from "../../src/util/utf8";

// regions and entities on the wire (Stage 3 Task 2): SubscribeRegions,
// RegionSnapshot split under 64 KiB, EntityAdded, EntityRemoved and
// EntityUpdated

const furnace: Entity = {
  entityId: 1,
  kind: "furnace",
  cell: { x: -70, y: -3, z: 12 },
  rotation: 3,
  height: 2,
  teamId: 4,
  config: {},
};

const support: Entity = {
  entityId: 0xffff_ffff,
  kind: "woodenSupport",
  cell: { x: 1_048_000, y: 180, z: -1_048_000 },
  rotation: 0,
  height: 8,
  teamId: 0,
  config: { label: "Höhe 8", list: [1, null, true], nested: { a: "b" } },
};

// a sloped belt with its last metres cut off (Task 5)
const run: Entity = {
  entityId: 7,
  kind: "beltT1",
  cell: { x: -3, y: 12, z: 60 },
  rotation: 2,
  height: 1,
  teamId: 1,
  config: { length: 15, rise: -7, from: 0, to: 9 },
};

const examples: BinaryMessage[] = [
  { type: "SubscribeRegions", regions: [] },
  {
    type: "SubscribeRegions",
    regions: [
      { rx: 0, rz: 0 },
      { rx: -2, rz: 7 },
      { rx: -32_768, rz: 32_767 },
    ],
  },
  {
    type: "RegionSnapshot",
    rx: -2,
    rz: 0,
    part: 0,
    parts: 1,
    entities: [furnace],
    harvested: ["tree:-2:0:0", "stone:-2:0:17", "wall:-2:0:65535"],
  },
  {
    type: "RegionSnapshot",
    rx: 5,
    rz: -9,
    part: 2,
    parts: 3,
    entities: [],
    harvested: [],
  },
  { type: "EntityAdded", entity: furnace },
  { type: "EntityAdded", entity: run },
  { type: "EntityUpdated", entity: support },
  { type: "EntityRemoved", entityId: 0xffff_ffff },
];

function withPayload(tag: number, payload: number[]): Uint8Array {
  return Uint8Array.from([tag, ...payload]);
}

// an EntityAdded frame with one field replaced (offsets in the payload)
function entityFrame(patch: (view: DataView) => void, config = ""): Uint8Array {
  const frame = encodeMessage({ type: "EntityAdded", entity: furnace });
  const bytes = encodeUtf8(config);
  const out = new Uint8Array(frame.length + bytes.length);
  out.set(frame);
  out.set(bytes, frame.length);
  const view = new DataView(out.buffer, 1);
  view.setUint16(21, bytes.length, true);
  patch(view);
  return out;
}

describe("region and entity messages", () => {
  it.each(examples.map((message) => [message.type, message]))(
    "round-trips %s",
    (_type, message) => {
      const encoded = encodeMessage(message);
      expect(encoded[0]).toBe(Tag[message.type]);
      expect(decodeMessage(encoded)).toEqual(message);
    },
  );

  it("are sent by the right side", () => {
    expect(isClientMessage(examples[0])).toBe(true);
    expect(isServerMessage(examples[0])).toBe(false);
    for (const message of examples.slice(2)) {
      expect(isServerMessage(message)).toBe(true);
      expect(isClientMessage(message)).toBe(false);
    }
  });

  it("lays out an entity as fixed little-endian fields", () => {
    const frame = encodeMessage({ type: "EntityAdded", entity: furnace });
    expect(frame).toHaveLength(1 + 23);
    const view = new DataView(frame.buffer, 1);
    expect(view.getUint32(0, true)).toBe(1); // entityId
    expect(view.getUint8(4)).toBe(0); // furnace, BUILDING_IDS[0]
    expect(view.getInt32(5, true)).toBe(-70);
    expect(view.getInt16(9, true)).toBe(-3);
    expect(view.getInt32(11, true)).toBe(12);
    expect(view.getUint8(15)).toBe(3); // rotation
    expect(view.getUint8(16)).toBe(2); // height
    expect(view.getUint32(17, true)).toBe(4); // team
    expect(view.getUint16(21, true)).toBe(0); // an empty configuration
  });

  it("refuses broken entities", () => {
    const decode = (frame: Uint8Array) => () => decodeMessage(frame);
    expect(decode(entityFrame((v) => v.setUint8(4, 200)))).toThrow(
      ProtocolError,
    );
    expect(decode(entityFrame((v) => v.setUint8(15, 4)))).toThrow(/rotation/);
    expect(decode(entityFrame((v) => v.setUint8(16, 3)))).toThrow(/height/);
    expect(decode(entityFrame((v) => v.setUint32(0, 0, true)))).toThrow(
      /entityId/,
    );
    expect(decode(entityFrame((v) => v.setInt16(9, 191, true)))).toThrow(
      /cell/,
    );
    expect(decode(entityFrame(() => {}, "[1]"))).toThrow(/config/);
    expect(decode(entityFrame(() => {}, "{"))).toThrow(/JSON/);
    expect(decode(entityFrame(() => {}, '{"a":1}'))).not.toThrow();
    const trailing = encodeMessage({ type: "EntityRemoved", entityId: 3 });
    expect(decode(Uint8Array.from([...trailing, 0]))).toThrow(/trailing/);
    expect(() =>
      encodeMessage({
        type: "EntityAdded",
        entity: { ...furnace, config: { text: "x".repeat(MAX_CONFIG_BYTES) } },
      }),
    ).toThrow(/too large/);
    expect(() =>
      encodeMessage({ type: "EntityAdded", entity: { ...furnace, height: 9 } }),
    ).toThrow(ProtocolError);
  });

  it("refuses broken subscriptions and snapshots", () => {
    const tooMany = Array.from({ length: MAX_SUBSCRIBED_REGIONS + 1 }, () => ({
      rx: 0,
      rz: 0,
    }));
    expect(() =>
      encodeMessage({ type: "SubscribeRegions", regions: tooMany }),
    ).toThrow(/too many/);
    // a count above the limit, without the regions
    expect(() =>
      decodeMessage(withPayload(Tag.SubscribeRegions, [0x01, 0x04])),
    ).toThrow(/too many/);
    // part 1 of 1
    expect(() =>
      decodeMessage(
        withPayload(Tag.RegionSnapshot, [0, 0, 0, 0, 1, 1, 0, 0, 0, 0]),
      ),
    ).toThrow(/part/);
    // an object of another region
    const snapshot = examples[2] as RegionSnapshot;
    expect(() =>
      encodeMessage({ ...snapshot, harvested: ["tree:0:0:1"] }),
    ).toThrow(/no object of it/);
    expect(() =>
      encodeMessage({ ...snapshot, harvested: ["dep:-2:0:1"] }),
    ).toThrow(/no object of it/);
    // an object kind past OBJECT_KINDS
    expect(() =>
      decodeMessage(
        withPayload(
          Tag.RegionSnapshot,
          [0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 9, 0, 0],
        ),
      ),
    ).toThrow(/object kind/);
  });

  it("splits a full region into frames under 64 KiB", () => {
    // a region packed with lanterns, some configured, and many harvested
    // objects
    const entities: Entity[] = [];
    for (let y = 0; y < 2; y++) {
      for (let z = 0; z < 64; z++) {
        for (let x = 0; x < 64; x++) {
          entities.push({
            entityId: entities.length + 1,
            kind: "lantern",
            cell: { x: 128 + x, y, z: -64 + z },
            rotation: 0,
            height: 1,
            teamId: 1,
            config: x % 7 === 0 ? { colour: "warm white" } : {},
          });
        }
      }
    }
    const harvested = Array.from(
      { length: 5_000 },
      (_, i) => `${["tree", "stone", "branch"][i % 3]}:2:-1:${i}`,
    );
    const parts = splitRegionSnapshot(2, -1, entities, harvested);

    expect(parts.length).toBeGreaterThan(1);
    const decoded = parts.map((part, index) => {
      expect(part.part).toBe(index);
      expect(part.parts).toBe(parts.length);
      const frame = encodeMessage(part);
      expect(frame.length).toBeLessThanOrEqual(MAX_FRAME_BYTES);
      return decodeMessage(frame) as RegionSnapshot;
    });
    expect(decoded.flatMap((part) => part.entities)).toEqual(entities);
    expect(decoded.flatMap((part) => part.harvested)).toEqual(harvested);
  });

  it("sends an empty region as one part", () => {
    expect(splitRegionSnapshot(0, 0, [], [])).toEqual([
      {
        type: "RegionSnapshot",
        rx: 0,
        rz: 0,
        part: 0,
        parts: 1,
        entities: [],
        harvested: [],
      },
    ]);
  });
});
