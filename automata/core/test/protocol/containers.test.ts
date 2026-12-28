import {
  type ContainerView,
  type ControlMessage,
  type GatherProgress,
  ProtocolError,
  Tag,
  controlGuards,
  decodeMessage,
  encodeMessage,
  isClientMessage,
  isServerMessage,
} from "../../src/protocol";

// containers, dropping and planting on the wire (Stage 3 Task 6)

const check = (
  type: "Build" | "Container" | "Gather" | "Inventory",
  v: unknown,
) => controlGuards[type](v);

const round = (message: ContainerView | GatherProgress) =>
  decodeMessage(encodeMessage(message));

describe("Container", () => {
  it.each([
    { op: "open", entityId: 4 },
    { op: "close" },
    { op: "takeAll", entityId: 4 },
    { op: "take", entityId: 4, from: 60 },
    { op: "take", entityId: 4, from: 0, to: 40, count: 100 },
    { op: "put", entityId: 4, from: 40, to: 60 },
    { op: "put", entityId: 4, from: 3, count: 1 },
    { op: "setAccess", entityId: 4, access: "private" },
  ])("passes %j and drops unknown fields", (op) => {
    const request = { requestId: 1, ...op };
    const message = { type: "Container", ...request } as ControlMessage;
    expect(check("Container", { ...request, extra: 1 })).toEqual(message);
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
    expect(isClientMessage(message)).toBe(true);
  });

  it.each([
    { op: "open" },
    { op: "open", entityId: 0 },
    { op: "take", entityId: 4 },
    { op: "take", entityId: 4, from: -1 },
    { op: "take", entityId: 4, from: 0, to: 41 }, // no slot of the inventory
    { op: "take", entityId: 4, from: 0, count: 101 },
    { op: "take", entityId: 4, from: 0, to: null },
    { op: "put", entityId: 4, from: 41 },
    { op: "put", entityId: 4, from: 0, count: 0 },
    { op: "setAccess", entityId: 4 },
    { op: "setAccess", entityId: 4, access: "constructor" },
    { op: "drop", entityId: 4 },
  ])("refuses %j", (op) => {
    expect(check("Container", { requestId: 1, ...op })).toBeNull();
  });
});

describe("Inventory drop, Build plant and remove with destroy", () => {
  it("drops a stack or part of it, also a worn suit", () => {
    const drop = { requestId: 1, op: "drop", slot: 40 };
    expect(check("Inventory", drop)).toEqual({ type: "Inventory", ...drop });
    expect(check("Inventory", { ...drop, count: 7 })).toEqual({
      type: "Inventory",
      ...drop,
      count: 7,
    });
    expect(check("Inventory", { ...drop, slot: 41 })).toBeNull();
    expect(check("Inventory", { ...drop, count: 101 })).toBeNull();
  });

  it("plants in a column of the grid", () => {
    const plant = { requestId: 1, op: "plant", x: -5, z: 70 };
    expect(check("Build", plant)).toEqual({ type: "Build", ...plant });
    expect(check("Build", { ...plant, x: 0.5 })).toBeNull();
    expect(check("Build", { ...plant, z: undefined })).toBeNull();
  });

  it("confirms destroying a whole container, never a metre", () => {
    const remove = { requestId: 1, op: "remove", entityId: 3, destroy: true };
    expect(check("Build", remove)).toEqual({ type: "Build", ...remove });
    expect(check("Build", { ...remove, destroy: false })).toBeNull();
    expect(check("Build", { ...remove, metre: 0 })).toBeNull();
  });
});

describe("ContainerView", () => {
  const view: ContainerView = {
    type: "ContainerView",
    entityId: 0xffff_ffff,
    open: true,
    take: true,
    put: false,
    configure: true,
    access: "private",
    owner: "Zoë",
    size: 60,
    slots: [
      { slot: 0, item: "wood", count: 100 },
      { slot: 59, item: "ice", count: 1 },
    ],
  };
  const closed: ContainerView = {
    ...view,
    open: false,
    take: false,
    configure: false,
    access: "team",
    owner: null,
    size: 0,
    slots: [],
  };

  it("round-trips on tag 0x4e, from the server only", () => {
    expect(Tag.ContainerView).toBe(0x4e);
    expect(round(view)).toEqual(view);
    expect(round(closed)).toEqual(closed);
    expect(isServerMessage(view)).toBe(true);
    expect(isClientMessage(view)).toBe(false);
  });

  it.each<[string, Partial<ContainerView>]>([
    ["a slot past its size", { size: 59 }],
    ["slots out of order", { slots: [...view.slots].reverse() }],
    ["an empty stack", { slots: [{ slot: 0, item: "wood", count: 0 }] }],
    ["too large a stack", { slots: [{ slot: 0, item: "stoneAxe", count: 2 }] }],
    ["an unknown item", { slots: [{ slot: 0, item: "x" as never, count: 1 }] }],
    ["an unknown access", { access: "x" as never }],
    ["an empty owner", { owner: "" }],
  ])("refuses %s", (_, change) => {
    expect(() => encodeMessage({ ...view, ...change })).toThrow(ProtocolError);
  });

  it("checks what it reads", () => {
    const frame = encodeMessage(closed);
    const withByte = (at: number, value: number) => {
      const copy = frame.slice();
      copy[at] = value;
      return copy;
    };
    expect(() => decodeMessage(withByte(5, 16))).toThrow(ProtocolError); // flags
    expect(() => decodeMessage(withByte(6, 3))).toThrow(ProtocolError); // access
    expect(() => decodeMessage(frame.slice(0, -1))).toThrow(ProtocolError);
  });
});

describe("gathering a planted tree", () => {
  it("starts by its id, and is never picked up", () => {
    const start = { requestId: 1, op: "start", target: "planted:12" };
    expect(check("Gather", start)).toEqual({ type: "Gather", ...start });
    expect(check("Gather", { ...start, op: "pickUp" })).toBeNull();
    expect(check("Gather", { ...start, target: "planted:0" })).toBeNull();
  });

  it("carries the whole entity id in GatherProgress", () => {
    const progress: GatherProgress = {
      type: "GatherProgress",
      target: "planted:4294967295",
      working: true,
      stepMs: 6000,
      elapsedMs: 50,
      remaining: 1,
      code: "ok",
    };
    expect(round(progress)).toEqual(progress);
    const other = { ...progress, target: "tree:-3:4:5" };
    expect(round(other)).toEqual(other);
    expect(encodeMessage(progress)).toHaveLength(encodeMessage(other).length);
    // kinds past the planted trees are unknown
    const frame = encodeMessage(progress);
    frame[2] = 7;
    expect(() => decodeMessage(frame)).toThrow(ProtocolError);
  });
});
