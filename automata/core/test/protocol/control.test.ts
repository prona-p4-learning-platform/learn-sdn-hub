import {
  type ControlMessage,
  type ControlType,
  type Message,
  ProtocolError,
  REASON_CODES,
  Tag,
  controlGuards,
  decodeMessage,
  encodeMessage,
  isClientMessage,
  isServerMessage,
} from "../../src/protocol";
import { encodeUtf8 } from "../../src/util/utf8";
import { DEFAULT_USER_SETTINGS } from "../../src/world/userSettings";

const savedSettings = {
  ...DEFAULT_USER_SETTINGS,
  keys: { ...DEFAULT_USER_SETTINGS.keys, forward: "KeyI" },
  sprint: "toggle" as const,
  fieldOfView: 100,
  alwaysDay: true,
};

const examples: ControlMessage[] = [
  { type: "Hello", protocolVersion: 1 },
  { type: "Notice", code: "server.unavailable" },
  { type: "Result", requestId: 1, code: "ok" },
  {
    type: "Result",
    requestId: 2,
    code: "ok",
    data: {
      invites: [{ code: "K7QF-2M9X-HT4P", expiresAt: 1_767_225_600_000 }],
      revoked: false,
      note: null,
    },
  },
  { type: "ListWorlds", requestId: 3, scope: "mine" },
  {
    type: "WorldList",
    requestId: 3,
    scope: "mine",
    worlds: [
      {
        worldId: "w_3Fz9-kQ2xYb7",
        name: "Ölmühle",
        playerCount: 3,
        maxPlayers: 32,
        preset: "standard",
        role: "owner",
      },
      {
        worldId: "w9",
        name: "Gone Soon",
        playerCount: 0,
        maxPlayers: 32,
        preset: "custom",
        role: "player",
        purgeAt: 1_767_225_600_000,
      },
    ],
  },
  {
    type: "WorldList",
    requestId: 4,
    scope: "public",
    worlds: [
      {
        worldId: "w2",
        name: "Café Plains",
        playerCount: 0,
        maxPlayers: 64,
        preset: "scarce",
      },
    ],
  },
  { type: "WorldList", requestId: 5, scope: "public", worlds: [] },
  {
    type: "CreateWorld",
    requestId: 6,
    name: "Class 3b",
    visibility: "private",
    settings: { seed: "Grüße", worldSize: 2, deposits: 0 },
  },
  { type: "JoinWithCode", requestId: 7, code: "K7QF-2M9X-HT4P" },
  { type: "EnterWorld", requestId: 8, worldId: "w1" },
  { type: "LeaveWorld", requestId: 9 },
  {
    type: "UpdateWorldSettings",
    requestId: 10,
    worldId: "w1",
    changes: {
      name: "Renamed",
      visibility: "public",
      maxPlayers: 40,
      buildingLimits: { perPlayer: 2_000, perTeam: 6_000, perWorld: 20_000 },
      itemsOnDeath: "keepEverything",
      worldChat: false,
    },
  },
  { type: "CreateInvite", requestId: 11, worldId: "w1", expiresInHours: 48 },
  {
    type: "RevokeInvite",
    requestId: 12,
    worldId: "w1",
    code: "K7QF-2M9X-HT4P",
  },
  { type: "ListInvites", requestId: 13, worldId: "w1" },
  { type: "ListMembers", requestId: 14, worldId: "w1", offset: 100 },
  {
    type: "SetWorldRole",
    requestId: 15,
    worldId: "w1",
    memberId: "m_8sKq2",
    role: "admin",
  },
  { type: "Kick", requestId: 16, worldId: "w1", memberId: "m_8sKq2" },
  { type: "Ban", requestId: 17, worldId: "w1", memberId: "m_8sKq2" },
  { type: "Unban", requestId: 18, worldId: "w1", memberId: "m_8sKq2" },
  {
    type: "RemoveBuildings",
    requestId: 54,
    worldId: "w1",
    memberId: "m_8sKq2",
  },
  { type: "Mute", requestId: 57, worldId: "w1", memberId: "m_8sKq2" },
  { type: "Unmute", requestId: 58, worldId: "w1", memberId: "m_8sKq2" },
  {
    type: "TransferOwnership",
    requestId: 19,
    worldId: "w1",
    memberId: "m_8sKq2",
  },
  {
    type: "DeleteWorld",
    requestId: 20,
    worldId: "w1",
    confirmName: "Ölmühle",
  },
  { type: "RestoreWorld", requestId: 21, worldId: "w1" },
  { type: "SetDisplayName", requestId: 22, name: "Jürgen Müßig" },
  { type: "QuitWorld", requestId: 23, worldId: "w1" },
  { type: "GetWorld", requestId: 24, worldId: "w1" },
  { type: "ReturnToSpawn", requestId: 25 },
  {
    type: "AddMapMarker",
    requestId: 26,
    x: -5376,
    z: 13_312,
    label: "Höhle 2",
  },
  { type: "RemoveMapMarker", requestId: 27, markerId: 3 },
  { type: "GetProfile", requestId: 28 },
  { type: "SaveSettings", requestId: 29, settings: savedSettings },
  {
    type: "MapMarkers",
    markers: [
      { id: 1, x: 0, z: 0, label: "" },
      { id: 3, x: -5376, z: 13_312, label: "Höhle 2" },
    ],
  },
  { type: "Inventory", requestId: 30, op: "move", from: 0, to: 40 },
  { type: "Inventory", requestId: 31, op: "split", from: 39, to: 1, count: 50 },
  { type: "Inventory", requestId: 32, op: "select", slot: 7 },
  {
    type: "Inventory",
    requestId: 33,
    op: "give",
    item: "copperSheet",
    count: 4000,
  },
  {
    type: "Build",
    requestId: 40,
    op: "devPlace",
    kind: "foundation",
    x: -12,
    y: -160,
    z: 64,
    rotation: 3,
  },
  {
    type: "Build",
    requestId: 41,
    op: "devPlace",
    kind: "verticalBelt",
    x: 0,
    y: 4,
    z: 0,
    rotation: 0,
    height: 16,
  },
  { type: "Build", requestId: 42, op: "devRemove", entityId: 0xffff_ffff },
  {
    type: "Build",
    requestId: 43,
    op: "place",
    kind: "woodenSupport",
    x: 5,
    y: 10,
    z: -7,
    rotation: 1,
    height: 8,
  },
  { type: "Build", requestId: 44, op: "remove", entityId: 7 },
  {
    type: "Build",
    requestId: 47,
    op: "drag",
    kind: "beltT1",
    from: { x: -5, y: 10, z: 7 },
    to: { x: 5, y: 12, z: 70 },
    first: "z",
  },
  { type: "Build", requestId: 48, op: "remove", entityId: 7, metre: 14 },
  {
    type: "Build",
    requestId: 45,
    op: "configure",
    entityId: 7,
    config: { public: true, filter: ["wood", null] },
  },
  { type: "Container", requestId: 46, op: "takeAll", entityId: 9 },
  { type: "Gather", requestId: 50, op: "pickUp", target: "stone:-1:0:3" },
  { type: "Gather", requestId: 51, op: "start", target: "dep:2:-3:0" },
  { type: "Gather", requestId: 52, op: "stop" },
  { type: "Craft", requestId: 53, recipe: "woodenBeam", count: 12 },
  { type: "Unlocks", tier: 1, obtained: ["wood", "resin", "copperOre"] },
  { type: "Player", requestId: 54, op: "useItem" },
  { type: "Player", requestId: 59, op: "goTo", playerId: 4 },
  {
    type: "Chat",
    requestId: 60,
    op: "say",
    channel: "team",
    text: "Grüße, Zoë",
  },
  { type: "Chat", requestId: 61, op: "ping", x: -5376, y: 2052, z: 13_312 },
  {
    type: "ChatMessage",
    channel: "world",
    from: "Zoë",
    text: "Hallo",
    agoMs: 61_000,
  },
  { type: "Team", requestId: 55, op: "invite", playerId: 4 },
  { type: "Team", requestId: 56, op: "setRole", memberId: 4, role: "admin" },
  {
    type: "TeamView",
    teamId: 3,
    name: "Die Schmiede",
    solo: false,
    you: 1,
    members: [
      { memberId: 1, name: "Zoë", role: "owner", playerId: 9 },
      { memberId: 2, name: "Bob", role: "member" },
    ],
    invited: [],
    invites: [],
    notes: [],
  },
];

// optional top-level fields; every other field is required
const optional: Partial<Record<ControlType, string[]>> = {
  Result: ["data"],
  ListMembers: ["offset"],
  // place and devPlace: the shape's own height; remove: the whole entity
  Build: ["height", "metre"],
};

type Payload = Record<string, unknown>;

function payloadOf(message: ControlMessage): Payload {
  const { type: _type, ...payload } = message;
  return payload;
}

function guard(type: ControlType): (payload: unknown) => ControlMessage | null {
  return controlGuards[type];
}

function check(type: ControlType, payload: unknown): ControlMessage | null {
  return guard(type)(payload);
}

function withField(
  message: ControlMessage,
  field: string,
  value: unknown,
): Payload {
  return { ...payloadOf(message), [field]: value };
}

function wrongType(value: unknown): unknown {
  if (typeof value === "string") return 1;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return {};
  return "x";
}

function controlFrame(tag: number, json: string): Uint8Array {
  const payload = encodeUtf8(json);
  const frame = new Uint8Array(1 + payload.length);
  frame[0] = tag;
  frame.set(payload, 1);
  return frame;
}

const cases = examples.map((message) => [message.type, message] as const);

describe("control messages", () => {
  it("has an example for every control message", () => {
    expect(new Set(examples.map((message) => message.type))).toEqual(
      new Set(Object.keys(controlGuards)),
    );
  });

  it.each(cases)("accepts and round-trips a valid %s", (type, message) => {
    expect(check(type, payloadOf(message))).toEqual(message);
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
  });

  it.each(cases)("rejects %s without a required field", (type, message) => {
    for (const field of Object.keys(payloadOf(message))) {
      const payload = payloadOf(message);
      delete payload[field];
      const result = check(type, payload);

      if (optional[type]?.includes(field)) {
        expect(result).not.toBeNull();
      } else {
        expect(result).toBeNull();
      }
    }
  });

  it.each(cases)("rejects %s with a mistyped field", (type, message) => {
    for (const [field, value] of Object.entries(payloadOf(message))) {
      expect(
        check(type, withField(message, field, wrongType(value))),
      ).toBeNull();
    }
  });

  it.each(cases)("rejects %s with an extra large string", (type, message) => {
    for (const [field, value] of Object.entries(payloadOf(message))) {
      if (typeof value !== "string") continue;
      expect(
        check(type, withField(message, field, "x".repeat(10_000))),
      ).toBeNull();
    }
  });

  it.each(cases)("rejects %s that is not a JSON object", (type) => {
    for (const payload of [null, [], "x", 1, true]) {
      expect(check(type, payload)).toBeNull();
    }
  });

  it("drops fields it does not know", () => {
    expect(
      check("EnterWorld", { requestId: 1, worldId: "w1", admin: true }),
    ).toEqual({ type: "EnterWorld", requestId: 1, worldId: "w1" });
  });

  describe("field rules", () => {
    const hello = { type: "Hello", protocolVersion: 1 } as const;
    const displayName = {
      type: "SetDisplayName",
      requestId: 1,
      name: "a",
    } as const;

    it.each([-1, 1.5, 65_536, Number.NaN])(
      "rejects protocol version %p",
      (version) => {
        expect(
          check("Hello", withField(hello, "protocolVersion", version)),
        ).toBeNull();
      },
    );

    it.each([-1, 2 ** 32, 0.5])("rejects request id %p", (requestId) => {
      expect(
        check("SetDisplayName", withField(displayName, "requestId", requestId)),
      ).toBeNull();
    });

    it("counts display names in characters, umlauts and emoji once each", () => {
      for (const name of ["ü".repeat(32), "🙂".repeat(32), "Jürgen Müßig"]) {
        expect(
          check("SetDisplayName", withField(displayName, "name", name)),
        ).not.toBeNull();
      }
      for (const name of ["ü".repeat(33), "🙂".repeat(33), "", "a\ud800b"]) {
        expect(
          check("SetDisplayName", withField(displayName, "name", name)),
        ).toBeNull();
      }
    });

    it("accepts only known reason codes", () => {
      for (const code of REASON_CODES) {
        expect(check("Notice", { code })).toEqual({ type: "Notice", code });
      }
      expect(check("Notice", { code: "world.unknownCode" })).toBeNull();
    });

    it("limits invite codes to 16 letters, digits and dashes", () => {
      const join = { type: "JoinWithCode", requestId: 1, code: "x" } as const;

      expect(
        check("JoinWithCode", withField(join, "code", "ABCD-EFGH-JKLM-N")),
      ).not.toBeNull();
      for (const code of ["ABCD-EFGH-JKLM-NP", "ABCD EFGH", "ÄBCD", ""]) {
        expect(check("JoinWithCode", withField(join, "code", code))).toBeNull();
      }
    });

    it("limits world and member ids to 32 letters, digits, - and _", () => {
      const kick = {
        type: "Kick",
        requestId: 1,
        worldId: "w1",
        memberId: "m1",
      } as const;

      expect(
        check("Kick", withField(kick, "memberId", "a".repeat(32))),
      ).not.toBeNull();
      for (const id of ["a".repeat(33), "a b", "a/b", "", "ü"]) {
        expect(check("Kick", withField(kick, "memberId", id))).toBeNull();
        expect(check("Kick", withField(kick, "worldId", id))).toBeNull();
      }
    });

    it("pages ListMembers from an optional offset (#191)", () => {
      const list = {
        type: "ListMembers",
        requestId: 1,
        worldId: "w1",
      } as const;

      expect(check("ListMembers", payloadOf(list))).toEqual(list);
      expect(check("ListMembers", withField(list, "offset", 0))).toEqual({
        ...list,
        offset: 0,
      });
      for (const offset of [-1, 1.5, 2 ** 32]) {
        expect(check("ListMembers", withField(list, "offset", offset))).toBe(
          null,
        );
      }
    });

    it("lets SetWorldRole grant admin or player, never owner", () => {
      const setRole = {
        type: "SetWorldRole",
        requestId: 1,
        worldId: "w1",
        memberId: "m1",
        role: "admin",
      } as const;

      expect(
        check("SetWorldRole", withField(setRole, "role", "player")),
      ).not.toBeNull();
      expect(
        check("SetWorldRole", withField(setRole, "role", "owner")),
      ).toBeNull();
    });

    it("checks world summaries entry by entry", () => {
      const list = examples[5];
      const world = {
        worldId: "w1",
        name: "World",
        playerCount: 1,
        maxPlayers: 32,
        preset: "standard",
      };

      expect(
        check("WorldList", withField(list, "worlds", [world])),
      ).not.toBeNull();
      for (const broken of [
        { ...world, name: "x".repeat(33) },
        { ...world, role: "king" },
        { ...world, playerCount: -1 },
        { ...world, preset: "huge" },
        { ...world, purgeAt: -1 },
        { ...world, purgeAt: "soon" },
        { worldId: "w1", name: "World", playerCount: 1, maxPlayers: 32 },
      ]) {
        expect(
          check("WorldList", withField(list, "worlds", [world, broken])),
        ).toBeNull();
      }
    });

    it("needs at least one valid settings change", () => {
      const update = examples[12];

      for (const changes of [
        { maxPlayers: 10 },
        { buildingLimits: { perTeam: 0 } },
        { itemsOnDeath: "deathCrate" },
        { worldChat: true },
      ]) {
        expect(
          check("UpdateWorldSettings", withField(update, "changes", changes)),
        ).not.toBeNull();
      }
      for (const changes of [
        {},
        { maxPlayers: 0 },
        { visibility: "hidden" },
        { buildingLimits: {} },
        { buildingLimits: { perWorld: -1 } },
        { itemsOnDeath: "destroy" },
        { worldChat: "off" },
        { name: "" },
      ]) {
        expect(
          check("UpdateWorldSettings", withField(update, "changes", changes)),
        ).toBeNull();
      }
    });

    it("takes creation settings within core's bounds (#45)", () => {
      const create = examples[8];

      for (const settings of [
        {},
        { seed: 0 },
        { seed: 2 ** 32 - 1 },
        { seed: "x".repeat(64) },
        {
          worldSize: 2,
          relief: 0,
          biomeSize: 2,
          deposits: 0,
          surfaceResources: 2,
        },
      ]) {
        expect(
          check("CreateWorld", withField(create, "settings", settings)),
        ).toEqual({ ...create, settings });
      }
      for (const settings of [
        { nested: { a: 1 } },
        { worldSize: 3 },
        { relief: -1 },
        { deposits: 1.5 },
        { surfaceResources: "rich" },
        { seed: 2 ** 32 },
        { seed: -1 },
        { seed: 1.5 },
        { seed: "x".repeat(65) },
        { seed: "" },
        { seed: true },
        { preset: "standard" },
      ]) {
        expect(
          check("CreateWorld", withField(create, "settings", settings)),
        ).toBeNull();
      }
      expect(
        check("CreateWorld", withField(create, "visibility", "secret")),
      ).toBeNull();
    });
  });

  describe("decoding", () => {
    it("pins the Notice frame the backend proxy writes by hand (#162)", () => {
      const frame = controlFrame(0x02, '{"code":"server.unavailable"}');

      expect(
        encodeMessage({ type: "Notice", code: "server.unavailable" }),
      ).toEqual(frame);
      expect(decodeMessage(frame)).toEqual({
        type: "Notice",
        code: "server.unavailable",
      });
    });

    it.each([
      ["invalid JSON", controlFrame(Tag.Hello, '{"protocolVersion":')],
      ["a JSON array", controlFrame(Tag.Hello, "[1]")],
      ["a guard failure", controlFrame(Tag.Hello, '{"protocolVersion":"1"}')],
      ["an empty payload", controlFrame(Tag.LeaveWorld, "")],
      ["invalid UTF-8", Uint8Array.from([Tag.Hello, 0x7b, 0xc3, 0x7d])],
    ])("throws a ProtocolError for %s", (_name, frame) => {
      expect(() => decodeMessage(frame)).toThrow(ProtocolError);
    });

    it("refuses to encode a message its guard rejects", () => {
      expect(() =>
        encodeMessage({
          type: "SetDisplayName",
          requestId: 1,
          name: "x".repeat(33),
        }),
      ).toThrow(ProtocolError);
    });
  });

  describe("direction", () => {
    it("knows who sends each message", () => {
      expect(isClientMessage({ type: "Hello", protocolVersion: 1 })).toBe(true);
      expect(isServerMessage({ type: "Hello", protocolVersion: 1 })).toBe(true);
      expect(
        isClientMessage({
          type: "Kick",
          requestId: 1,
          worldId: "w",
          memberId: "m",
        }),
      ).toBe(true);
      expect(
        isServerMessage({
          type: "Kick",
          requestId: 1,
          worldId: "w",
          memberId: "m",
        }),
      ).toBe(false);
      expect(
        isClientMessage({ type: "Result", requestId: 1, code: "ok" }),
      ).toBe(false);
      expect(
        isClientMessage({
          type: "Move",
          seq: 0,
          correction: 0,
          flags: 0,
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
        }),
      ).toBe(true);
      expect(
        isServerMessage({
          type: "PositionCorrection",
          seq: 0,
          correction: 1,
          x: 0,
          y: 0,
          z: 0,
        }),
      ).toBe(true);
      expect(isClientMessage({ type: "ReturnToSpawn", requestId: 1 })).toBe(
        true,
      );
      expect(isServerMessage({ type: "PlayerLeft", playerId: 1 })).toBe(true);
      expect(isClientMessage({ type: "PlayerLeft", playerId: 1 })).toBe(false);
    });

    it("assigns every message type to at least one side", () => {
      for (const type of Object.keys(Tag) as (keyof typeof Tag)[]) {
        const sides = [
          isClientMessage({ type } as never),
          isServerMessage({ type } as never),
        ];
        expect(sides).toContain(true);
      }
    });
  });
});

describe("settings messages (Task 7b)", () => {
  it("fills missing settings with their defaults", () => {
    expect(check("SaveSettings", { requestId: 1, settings: {} })).toEqual({
      type: "SaveSettings",
      requestId: 1,
      settings: DEFAULT_USER_SETTINGS,
    });
  });

  it("refuses settings out of range or with a key used twice", () => {
    const save = (settings: unknown) =>
      check("SaveSettings", { requestId: 1, settings });
    expect(save({ fieldOfView: 120 })).toBeNull();
    expect(save({ mouseSensitivity: 0 })).toBeNull();
    expect(save({ keys: { forward: "KeyW", jump: "KeyW" } })).toBeNull();
  });

  it("are requests from the client", () => {
    expect(isClientMessage({ type: "GetProfile", requestId: 1 })).toBe(true);
    expect(isServerMessage({ type: "GetProfile", requestId: 1 })).toBe(false);
    expect(Tag.GetProfile).toBe(0x25);
    expect(Tag.SaveSettings).toBe(0x26);
  });
});

describe("map marker messages (Task 7a)", () => {
  const marker = { id: 1, x: 0, z: 0, label: "" };

  it("allows an empty label but applies the name rules otherwise", () => {
    const add = { requestId: 1, x: 0, z: 0 };
    expect(check("AddMapMarker", { ...add, label: "" })).not.toBeNull();
    expect(check("AddMapMarker", { ...add, label: " Base" })).toBeNull();
    expect(check("AddMapMarker", { ...add, label: "x".repeat(33) })).toBeNull();
  });

  it("takes positions as i32 in 1/256 m", () => {
    const add = { requestId: 1, z: 0, label: "" };
    expect(check("AddMapMarker", { ...add, x: -(2 ** 31) })).not.toBeNull();
    expect(check("AddMapMarker", { ...add, x: 2 ** 31 })).toBeNull();
    expect(check("AddMapMarker", { ...add, x: 0.5 })).toBeNull();
  });

  it("sends at most 100 valid markers", () => {
    const many = Array.from({ length: 100 }, (_, id) => ({ ...marker, id }));
    expect(check("MapMarkers", { markers: many })).not.toBeNull();
    expect(
      check("MapMarkers", { markers: [...many, { ...marker, id: 100 }] }),
    ).toBeNull();
    expect(
      check("MapMarkers", { markers: [{ ...marker, label: 3 }] }),
    ).toBeNull();
    expect(check("MapMarkers", { markers: [] })).toEqual({
      type: "MapMarkers",
      markers: [],
    });
  });

  it("drops unknown fields of markers", () => {
    expect(
      check("MapMarkers", { markers: [{ ...marker, colour: "red" }] }),
    ).toEqual({ type: "MapMarkers", markers: [marker] });
  });
});

describe("inventory messages (Stage 3 Task 1)", () => {
  it("takes the slots 0-39 and the suit slot 40 for moves and splits", () => {
    const move = { requestId: 1, op: "move", from: 0 };
    expect(check("Inventory", { ...move, to: 40 })).not.toBeNull();
    expect(check("Inventory", { ...move, to: 41 })).toBeNull();
    expect(check("Inventory", { ...move, to: -1 })).toBeNull();
    expect(check("Inventory", { ...move, to: 1.5 })).toBeNull();
    const split = { requestId: 1, op: "split", from: 0, to: 1 };
    expect(check("Inventory", { ...split, count: 1 })).not.toBeNull();
    expect(check("Inventory", { ...split, count: 100 })).not.toBeNull();
    expect(check("Inventory", { ...split, count: 0 })).toBeNull();
    expect(check("Inventory", { ...split, count: 101 })).toBeNull();
  });

  it("selects one of the 8 hotbar slots", () => {
    const select = { requestId: 1, op: "select" };
    expect(check("Inventory", { ...select, slot: 0 })).not.toBeNull();
    expect(check("Inventory", { ...select, slot: 8 })).toBeNull();
  });

  it("gives known items, up to a full inventory of them", () => {
    const give = { requestId: 1, op: "give" };
    expect(check("Inventory", { ...give, item: "wood", count: 1 })).toEqual({
      type: "Inventory",
      requestId: 1,
      op: "give",
      item: "wood",
      count: 1,
    });
    expect(
      check("Inventory", { ...give, item: "ironPlate", count: 1 }),
    ).toBeNull();
    expect(
      check("Inventory", { ...give, item: "constructor", count: 1 }),
    ).toBeNull();
    expect(
      check("Inventory", { ...give, item: "wood", count: 4001 }),
    ).toBeNull();
    expect(check("Inventory", { ...give, item: "wood", count: 0 })).toBeNull();
  });

  it("knows only its ops, and keeps only each op's fields", () => {
    expect(check("Inventory", { requestId: 1, op: "craft" })).toBeNull();
    expect(
      check("Inventory", { requestId: 1, op: "select", slot: 2, count: 9 }),
    ).toEqual({ type: "Inventory", requestId: 1, op: "select", slot: 2 });
  });

  it("is a client request on tag 0x34; InventoryView comes from the server", () => {
    const request = { type: "Inventory", requestId: 1, op: "select", slot: 0 };
    expect(isClientMessage(request as ControlMessage)).toBe(true);
    expect(isServerMessage(request as ControlMessage)).toBe(false);
    expect(Tag.Inventory).toBe(0x34);
    const view: Message = { type: "InventoryView", selected: 0, slots: [] };
    expect(isServerMessage(view)).toBe(true);
    expect(isClientMessage(view)).toBe(false);
  });
});

describe("build messages (Stage 3 Task 2)", () => {
  const place = {
    requestId: 1,
    op: "devPlace",
    kind: "furnace",
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
  };

  it("takes a building, a cell in the grid, a rotation and a valid height", () => {
    expect(check("Build", place)).toEqual({ type: "Build", ...place });
    expect(check("Build", { ...place, kind: "toString" })).toBeNull();
    expect(check("Build", { ...place, kind: "belt" })).toBeNull();
    expect(check("Build", { ...place, rotation: 4 })).toBeNull();
    expect(check("Build", { ...place, rotation: 1.5 })).toBeNull();
    expect(check("Build", { ...place, y: 192 })).toBeNull();
    expect(check("Build", { ...place, y: -161 })).toBeNull();
    expect(check("Build", { ...place, x: 2 ** 21 })).toBeNull();
    // a fixed piece only at its own height, adjustable ones in their range
    expect(check("Build", { ...place, height: 2 })).not.toBeNull();
    expect(check("Build", { ...place, height: 3 })).toBeNull();
    const support = { ...place, kind: "woodenSupport" };
    expect(check("Build", { ...support, height: 8 })).not.toBeNull();
    expect(check("Build", { ...support, height: 9 })).toBeNull();
    expect(check("Build", { ...support, height: "8" })).toBeNull();
  });

  it("removes by entity id, and knows only its ops", () => {
    expect(
      check("Build", { requestId: 1, op: "devRemove", entityId: 9 }),
    ).toEqual({ type: "Build", requestId: 1, op: "devRemove", entityId: 9 });
    expect(
      check("Build", { requestId: 1, op: "devRemove", entityId: 0 }),
    ).toBeNull();
    expect(check("Build", { ...place, op: "build" })).toBeNull();
  });

  it("places, removes and configures as players do (Task 4)", () => {
    const asPlayer = { ...place, op: "place" };
    expect(check("Build", asPlayer)).toEqual({ type: "Build", ...asPlayer });
    expect(check("Build", { ...asPlayer, rotation: 4 })).toBeNull();
    expect(check("Build", { requestId: 1, op: "remove", entityId: 3 })).toEqual(
      { type: "Build", requestId: 1, op: "remove", entityId: 3 },
    );
    expect(check("Build", { requestId: 1, op: "remove" })).toBeNull();
    const configure = { requestId: 1, op: "configure", entityId: 3 };
    expect(check("Build", { ...configure, config: { a: 1 } })).not.toBeNull();
    // a plain object whose JSON fits an entity's configuration
    expect(check("Build", { ...configure, config: [1] })).toBeNull();
    expect(check("Build", { ...configure, config: "a" })).toBeNull();
    expect(
      check("Build", { ...configure, config: { a: "x".repeat(1100) } }),
    ).toBeNull();
  });

  it("drags runs between two cells, one axis first (Task 5)", () => {
    const drag = {
      requestId: 1,
      op: "drag",
      kind: "beltT1",
      from: { x: 0, y: 0, z: 0 },
      to: { x: 9, y: 1, z: 0 },
      first: "x",
    };
    expect(check("Build", drag)).toEqual({ type: "Build", ...drag });
    expect(check("Build", { ...drag, kind: "furnace" })).toBeNull();
    expect(check("Build", { ...drag, first: "y" })).toBeNull();
    expect(check("Build", { ...drag, to: { x: 9, y: 1 } })).toBeNull();
    expect(check("Build", { ...drag, to: { x: 9, y: 192, z: 0 } })).toBeNull();
    expect(
      check("Build", { ...drag, from: { x: 0.5, y: 0, z: 0 } }),
    ).toBeNull();
    // unknown fields never reach the server
    expect(
      check("Build", { ...drag, to: { x: 9, y: 1, z: 0, team: 2 } }),
    ).toEqual({ type: "Build", ...drag });
  });

  it("removes one metre of a run (Task 5)", () => {
    const remove = { requestId: 1, op: "remove", entityId: 3, metre: 0 };
    expect(check("Build", remove)).toEqual({ type: "Build", ...remove });
    expect(check("Build", { ...remove, metre: 15 })).toBeNull();
    expect(check("Build", { ...remove, metre: -1 })).toBeNull();
  });

  it("takes all from a container on tag 0x38", () => {
    const take = { requestId: 1, op: "takeAll", entityId: 4 };
    expect(check("Container", take)).toEqual({ type: "Container", ...take });
    expect(check("Container", { ...take, entityId: 0 })).toBeNull();
    expect(
      isClientMessage({ type: "Container", ...take } as ControlMessage),
    ).toBe(true);
    expect(Tag.Container).toBe(0x38);
  });

  it("is a client request on tag 0x37", () => {
    const request = { type: "Build", ...place };
    expect(isClientMessage(request as ControlMessage)).toBe(true);
    expect(isServerMessage(request as ControlMessage)).toBe(false);
    expect(Tag.Build).toBe(0x37);
  });
});
