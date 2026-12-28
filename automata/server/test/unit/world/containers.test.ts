import {
  type BuildOp,
  type BuildingId,
  type ContainerOp,
  type ContainerView,
  DEFAULT_BUILDING_LIMITS,
  type Entity,
  type GatherOp,
  type GridCell,
  HEIGHT,
  type InventoryOp,
  type InventoryView,
  type Message,
  PILE_KIND,
  PLANT_KIND,
  PhysicsWorld,
  type Slots,
  bodyBlocked,
  createTerrain,
  decodeMessage,
  emptySlots,
  eyeOf,
  plantVerdict,
  plantedId,
  plantedYields,
  refundOf,
  regionCoords,
  regionOfCell,
  slotItems,
} from "@learn-sdn-hub/automata-core";

import type {
  EntityRecord,
  PlayerRecord,
  StoredSlot,
  TeamRecord,
} from "../../../src/store/Store";
import {
  type RuntimeOptions,
  WorldRuntime,
} from "../../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../../fixtures";

// Stage 3 Task 6 in a loaded world: who opens, takes, puts, configures and
// removes a chest (#24, #28, #31, #32, #133), what viewers see, ground
// piles (#140, #141, #148), and saplings that grow and are felled (#41,
// #72, #83). Alice owns the world. Unless a test makes a team, everyone is
// in their own solo team.

interface Sent {
  to: number[];
  message: Message;
}

interface Pose {
  x: number;
  y: number;
  z: number;
}

const M = 256;
const MINUTE = 60_000;
const world = worldRecord("w1", "alice");
const terrain = createTerrain(world.settings, world.generatorVersion);
const physics = new PhysicsWorld(terrain, 64);
const NOW = CREATED_AT.getTime() + 60 * MINUTE;

function ground(x: number, z: number): number {
  const surface = terrain.surfaceHeightQ(Math.floor(x / M), Math.floor(z / M));
  return terrain.findGround(x, Math.floor(surface / M) + 4 * M, z) as number;
}

const spawn: Pose = {
  x: terrain.spawn.x,
  y: ground(terrain.spawn.x, terrain.spawn.z),
  z: terrain.spawn.z,
};
if (bodyBlocked(physics, spawn.x, spawn.y, spawn.z, HEIGHT)) {
  throw new Error("the spawn is blocked");
}
const px = Math.floor(spawn.x / M);
const pz = Math.floor(spawn.z / M);
const py = Math.floor(spawn.y / M);
// two metres beside the players
const beside = (dx = 2, dz = 0): GridCell => ({
  x: px + dx,
  y: py,
  z: pz + dz,
});

let sent: Sent[];
let clock: number;
let runtime: WorldRuntime;
let stored: Map<number, EntityRecord>;

function start(options: RuntimeOptions = {}, limits = DEFAULT_BUILDING_LIMITS) {
  runtime?.stop();
  sent = [];
  runtime = new WorldRuntime(
    { ...world, buildingLimits: { ...limits } },
    (sessionIds, frame) =>
      sent.push({ to: [...sessionIds], message: decodeMessage(frame) }),
    () => clock,
    () => {},
    {
      saveEntity: (entity) => stored.set(entity.entityId, entity),
      deleteEntity: (_, entityId) => stored.delete(entityId),
      ...options,
    },
  );
}

beforeEach(() => {
  clock = NOW;
  stored = new Map();
  start();
});

afterEach(() => runtime.stop());

const slots = (...stacks: [string, number][]): StoredSlot[] =>
  stacks.map(([item, count], slot) => ({ slot, item, count }));

const FULL = slots(
  ...Array.from({ length: 40 }, (): [string, number] => ["resin", 100]),
);

// alice is session 1, bob 2, carol 3 and the teacher, a platform admin, 4
const SESSIONS = { alice: 1, bob: 2, carol: 3, teacher: 4 } as const;
type Name = keyof typeof SESSIONS;

function join(
  name: Name,
  inventory: StoredSlot[] = [],
  at: Pose = spawn,
  hotbar = 0,
): number {
  const record: PlayerRecord = {
    worldId: "w1",
    userId: name,
    ...at,
    yaw: 0,
    inventory,
    hotbar,
    updatedAt: new Date(clock),
  };
  const displayName = name[0].toUpperCase() + name.slice(1);
  runtime.join(
    SESSIONS[name],
    { userId: name, displayName, platformAdmin: name === "teacher" },
    record,
  );
  return SESSIONS[name];
}

// bob owns a team with carol as an admin or a member
function teamOfBob(carol: "admin" | "member"): TeamRecord {
  const member = (userId: string, role: "owner" | "admin" | "member") => ({
    userId,
    role,
    joinedAt: CREATED_AT,
  });
  return {
    worldId: "w1",
    teamId: 5,
    name: "Bob & Carol",
    solo: false,
    members: [member("bob", "owner"), member("carol", carol)],
  };
}

function messages<T extends Message["type"]>(
  sessionId: number,
  type: T,
): Extract<Message, { type: T }>[] {
  return sent
    .filter((s) => s.to.includes(sessionId) && s.message.type === type)
    .map((s) => s.message as Extract<Message, { type: T }>);
}

let nextRequestId = 1;

// every request a second after the last, past the action limit
function request(sessionId: number, send: (requestId: number) => void) {
  clock += 1000;
  const requestId = nextRequestId++;
  send(requestId);
  const result = messages(sessionId, "Result").find(
    (r) => r.requestId === requestId,
  );
  if (!result) throw new Error("no answer");
  return result;
}

const container = (sessionId: number, op: ContainerOp) =>
  request(sessionId, (requestId) =>
    runtime.container(sessionId, { type: "Container", requestId, ...op }),
  );
const inventory = (sessionId: number, op: InventoryOp) =>
  request(sessionId, (requestId) =>
    runtime.inventory(sessionId, { type: "Inventory", requestId, ...op }),
  );
const build = (sessionId: number, op: BuildOp) =>
  request(sessionId, (requestId) =>
    runtime.build(sessionId, { type: "Build", requestId, ...op }),
  );
const gather = (sessionId: number, op: GatherOp) =>
  request(sessionId, (requestId) =>
    runtime.gather(sessionId, { type: "Gather", requestId, ...op }),
  );

function count(sessionId: number, item: string): number {
  const view = messages(sessionId, "InventoryView").at(-1) as InventoryView;
  return view.slots
    .filter((s) => s.item === item)
    .reduce((sum, s) => sum + s.count, 0);
}

const lastView = (sessionId: number): ContainerView | undefined =>
  messages(sessionId, "ContainerView").at(-1);

function held(entityId: number): { item: string; count: number }[] {
  return slotItems(runtime.entities.contentsOf(entityId)?.slots ?? []);
}

const entitiesOf = (kind: BuildingId): Entity[] =>
  [...runtime.entities.set.values()].filter((e) => e.kind === kind);

function put(
  kind: BuildingId,
  cell: GridCell,
  name: Name,
  extra: { config?: Entity["config"]; slots?: Slots } = {},
): number {
  const entity = runtime.placeEntity({
    kind,
    cell,
    rotation: 0,
    teamId: messages(SESSIONS[name], "Welcome")[0].teamId,
    builder: name,
    ...extra,
  });
  if (entity === null) throw new Error("occupied");
  return entity.entityId;
}

function chestWith(name: Name, ...stacks: [string, number][]): number {
  const filled = emptySlots("woodenChest");
  stacks.forEach(([item, n], i) => {
    filled[i] = { item, count: n } as Slots[number];
  });
  return put("woodenChest", beside(), name, { slots: filled });
}

function subscribe(sessionId: number): void {
  const [rx, rz] = regionCoords(regionOfCell(beside()));
  const regions = [-1, 0, 1].flatMap((dx) =>
    [-1, 0, 1].map((dz) => ({ rx: rx + dx, rz: rz + dz })),
  );
  runtime.subscribe(sessionId, { type: "SubscribeRegions", regions });
}

// walks along x at 5 m/s, a move every 50 ms
function walk(sessionId: number, from: Pose, metres: number): Pose {
  const step = Math.sign(metres) * 60;
  let at = from;
  for (let i = 1; i <= Math.ceil((Math.abs(metres) * M) / 60); i++) {
    clock += 50;
    const x = from.x + i * step;
    at = { x, y: ground(x, from.z), z: from.z };
    runtime.move(sessionId, {
      type: "Move",
      seq: i,
      correction: 0,
      flags: 0,
      ...at,
      yaw: 0,
    });
    runtime.step();
  }
  expect(messages(sessionId, "PositionCorrection")).toEqual([]);
  return at;
}

describe("sharing (#133, #140)", () => {
  it("two teams share through a public chest", () => {
    join("bob", slots(["wood", 30]));
    join("carol");
    const entityId = put("woodenChest", beside(), "bob");
    expect(container(3, { op: "open", entityId }).code).toBe("protected");
    expect(
      container(2, { op: "setAccess", entityId, access: "public" }).code,
    ).toBe("ok");

    expect(container(3, { op: "open", entityId }).code).toBe("ok");
    expect(lastView(3)).toEqual({
      type: "ContainerView",
      entityId,
      open: true,
      take: true,
      put: true,
      configure: false,
      access: "public",
      owner: null,
      size: 16,
      slots: [],
    });
    expect(container(2, { op: "put", entityId, from: 0, count: 20 }).code).toBe(
      "ok",
    );
    // whoever has it open sees every change
    expect(lastView(3)?.slots).toEqual([{ slot: 0, item: "wood", count: 20 }]);
    expect(container(3, { op: "take", entityId, from: 0, to: 9 }).code).toBe(
      "ok",
    );
    expect(lastView(3)?.slots).toEqual([]);
    expect(count(3, "wood")).toBe(20);
    expect(count(2, "wood")).toBe(10);
    // picking up another team's item counts as obtained (#74)
    expect(messages(3, "Unlocks").at(-1)?.obtained).toEqual(["wood"]);
  });

  it("two teams share through a pile, and an empty one is gone", () => {
    join("bob", slots(["wood", 30], ["stone", 5]));
    join("carol");
    subscribe(3);
    expect(inventory(2, { op: "drop", slot: 0 }).code).toBe("ok");
    expect(inventory(2, { op: "drop", slot: 1, count: 2 }).code).toBe("ok");
    expect([count(2, "wood"), count(2, "stone")]).toEqual([0, 3]);
    const [pile, ...more] = entitiesOf(PILE_KIND);
    expect(more).toEqual([]);
    expect(pile.cell).toEqual({ x: px, y: py, z: pz });
    // everyone near sees what lies there
    expect(messages(3, "EntityUpdated").at(-1)?.entity.config.items).toEqual([
      "wood",
      "stone",
    ]);
    const { entityId } = pile;
    expect(container(3, { op: "takeAll", entityId })).toMatchObject({
      code: "ok",
      data: { left: 0 },
    });
    expect([count(3, "wood"), count(3, "stone")]).toEqual([30, 2]);
    expect(entitiesOf(PILE_KIND)).toEqual([]);
    expect(messages(3, "EntityRemoved").at(-1)?.entityId).toBe(entityId);
    expect(container(3, { op: "takeAll", entityId }).code).toBe(
      "container.notFound",
    );
  });
});

describe("private chests (#28, #31, #32)", () => {
  beforeEach(() => {
    start({ teams: [teamOfBob("member")] });
    join("alice");
    join("bob");
    join("carol", slots(["copperSheet", 50]));
    join("teacher", slots(["wood", 10]));
  });

  // carol, a member of bob's team, makes a chest hers
  function carols(): number {
    const entityId = put("woodenChest", beside(), "bob");
    container(3, { op: "put", entityId, from: 0 });
    expect(
      container(3, { op: "setAccess", entityId, access: "private" }).code,
    ).toBe("ok");
    return entityId;
  }

  it("refuse the team's owner and the world's, and let a platform admin look", () => {
    const entityId = carols();
    for (const session of [1, 2]) {
      for (const op of ["open", "takeAll"] as const) {
        expect(container(session, { op, entityId }).code).toBe(
          "container.private",
        );
      }
      expect(
        container(session, { op: "setAccess", entityId, access: "team" }).code,
      ).toBe("container.private");
      expect(messages(session, "ContainerView")).toEqual([]);
    }
    expect(container(4, { op: "open", entityId }).code).toBe("ok");
    expect(lastView(4)).toMatchObject({
      open: true,
      take: false,
      put: false,
      configure: false,
      access: "private",
      owner: "Carol",
      slots: [{ slot: 0, item: "copperSheet", count: 50 }],
    });
    for (const op of [
      { op: "take", entityId, from: 0 },
      { op: "takeAll", entityId },
      { op: "put", entityId, from: 0 },
    ] as const) {
      expect(container(4, op).code).toBe("container.readOnly");
    }
    expect(held(entityId)).toEqual([{ item: "copperSheet", count: 50 }]);
    expect(container(3, { op: "open", entityId }).code).toBe("ok");
    expect(lastView(3)).toMatchObject({ take: true, configure: true });
  });

  it("close for a teammate who has them open when they become private", () => {
    const entityId = put("woodenChest", beside(), "bob");
    container(2, { op: "open", entityId });
    container(3, { op: "setAccess", entityId, access: "private" });
    expect(lastView(2)).toMatchObject({ entityId, open: false, slots: [] });
    const views = messages(2, "ContainerView").length;
    container(3, { op: "put", entityId, from: 0 });
    expect(messages(2, "ContainerView")).toHaveLength(views);
  });

  it("go with their contents, once the team's or world's owner confirms (#32)", () => {
    for (const session of [1, 2]) {
      const entityId = carols();
      const asked = build(session, { op: "remove", entityId });
      expect(asked).toMatchObject({
        code: "container.confirm",
        data: { owner: "Carol" },
      });
      expect(held(entityId)).toHaveLength(1);
      expect(
        build(session, { op: "remove", entityId, destroy: true }),
      ).toMatchObject({ code: "ok", data: {} });
      expect(runtime.entities.get(entityId)).toBeUndefined();
      // the chest's cost comes back, what was in it does not
      expect(count(session, "wood")).toBe(8);
      expect(count(session, "copperSheet")).toBe(0);
      runtime.leave(3);
      join("carol", slots(["copperSheet", 50]));
    }
    expect(entitiesOf("dismantleCrate")).toEqual([]);
  });

  it("are not a plain member's or another team's to remove, and come back whole to their owner", () => {
    const entityId = put("woodenChest", beside(), "bob");
    container(2, { op: "setAccess", entityId, access: "private" });
    for (const destroy of [undefined, true] as const) {
      expect(build(3, { op: "remove", entityId, destroy }).code).toBe(
        "container.private",
      );
      expect(build(4, { op: "remove", entityId, destroy }).code).toBe(
        "protected",
      );
    }
    container(2, { op: "setAccess", entityId, access: "team" });
    container(3, { op: "setAccess", entityId, access: "private" });
    container(3, { op: "put", entityId, from: 0 });
    expect(build(3, { op: "remove", entityId }).code).toBe("ok");
    expect([count(3, "wood"), count(3, "copperSheet")]).toEqual([8, 50]);
  });
});

describe("containers", () => {
  it("send what they hold only to who has them open", () => {
    join("bob");
    join("carol");
    subscribe(3);
    const entityId = chestWith("bob", ["copperWire", 7]);
    container(2, { op: "open", entityId });
    container(2, { op: "take", entityId, from: 0, count: 1 });
    expect(lastView(2)?.slots).toEqual([
      { slot: 0, item: "copperWire", count: 6 },
    ]);
    const others = sent.filter((s) => s.to.includes(3));
    expect(JSON.stringify(others)).not.toContain("copperWire");
  });

  it("stop sending once closed, and close out of reach (#113)", () => {
    join("bob", slots(["wood", 10]));
    join("carol");
    const entityId = chestWith("bob", ["stone", 5]);
    container(2, { op: "setAccess", entityId, access: "public" });
    container(3, { op: "open", entityId });
    container(3, { op: "close" });
    const views = messages(3, "ContainerView").length;
    container(2, { op: "put", entityId, from: 0 });
    expect(messages(3, "ContainerView")).toHaveLength(views);

    container(3, { op: "open", entityId });
    walk(3, spawn, -3);
    expect(lastView(3)?.open).toBe(true);
    walk(3, { ...spawn, x: messages(3, "Welcome")[0].x - 13 * 60 }, -3);
    expect(lastView(3)?.open).toBe(false);
    expect(container(3, { op: "open", entityId }).code).toBe("container.reach");
    expect(container(3, { op: "takeAll", entityId }).code).toBe(
      "container.reach",
    );
  });

  it("tell their viewers when they are removed, and give everything back (#75)", () => {
    join("bob");
    const entityId = chestWith("bob", ["stone", 100], ["stone", 20]);
    container(2, { op: "open", entityId });
    expect(build(2, { op: "remove", entityId })).toMatchObject({
      code: "ok",
      data: {},
    });
    expect(lastView(2)).toMatchObject({ entityId, open: false });
    expect([count(2, "stone"), count(2, "wood")]).toEqual([120, 8]);
  });

  it("leave a crate with what does not fit, which only gives (#89)", () => {
    join("bob", [...FULL.slice(0, 39), { slot: 39, item: "stone", count: 90 }]);
    const entityId = chestWith("bob", ["stone", 100], ["coal", 3]);
    const { data } = build(2, { op: "remove", entityId });
    const crateId = data?.crateId as number;
    expect(held(crateId)).toEqual([
      { item: "wood", count: 8 },
      { item: "stone", count: 90 },
      { item: "coal", count: 3 },
    ]);
    expect(container(2, { op: "open", entityId: crateId }).code).toBe("ok");
    expect(lastView(2)).toMatchObject({ take: true, put: false, size: 3 });
    expect(container(2, { op: "put", entityId: crateId, from: 0 }).code).toBe(
      "container.takeOnly",
    );
    expect(
      container(2, { op: "take", entityId: crateId, from: 2, to: 0 }).code,
    ).toBe("container.takeOnly");
    // some of it fits: the rest stays, and the answer counts it
    inventory(2, { op: "drop", slot: 0 });
    expect(container(2, { op: "takeAll", entityId: crateId })).toMatchObject({
      code: "ok",
      data: { left: 2 },
    });
    expect(container(2, { op: "takeAll", entityId: crateId }).code).toBe(
      "inventory.full",
    );
  });

  it("answer for what is no container, and refuse settings a crate has not", () => {
    join("bob");
    const bench = put("workbench", beside(), "bob");
    for (const entityId of [bench, 999]) {
      expect(container(2, { op: "open", entityId }).code).toBe(
        "container.notFound",
      );
    }
    const entityId = put("dismantleCrate", beside(0, 2), "bob");
    expect(
      container(2, { op: "setAccess", entityId, access: "public" }).code,
    ).toBe("build.config");
  });

  it("count towards the 10 actions a second, but for closing (#52)", () => {
    join("bob");
    const entityId = chestWith("bob", ["stone", 100]);
    const codes = Array.from({ length: 11 }, () => {
      const requestId = nextRequestId++;
      runtime.container(2, {
        type: "Container",
        requestId,
        op: "open",
        entityId,
      });
      return messages(2, "Result").at(-1)?.code;
    });
    expect(codes.slice(9)).toEqual(["ok", "rate.limited"]);
    runtime.container(2, { type: "Container", requestId: 1, op: "close" });
    expect(messages(2, "Result").at(-1)?.code).toBe("ok");
    runtime.inventory(2, {
      type: "Inventory",
      requestId: 1,
      op: "drop",
      slot: 0,
    });
    expect(messages(2, "Result").at(-1)?.code).toBe("rate.limited");
  });

  it("keep contents, access and owner across a reload", () => {
    start({ teams: [teamOfBob("member")] });
    join("bob");
    join("carol", slots(["stone", 9]));
    const entityId = put("woodenChest", beside(), "bob");
    container(3, { op: "put", entityId, from: 0, to: 15 });
    container(3, { op: "setAccess", entityId, access: "private" });
    inventory(3, { op: "drop", slot: 0 }); // empty: nothing happens
    runtime.flush();
    expect(stored.get(entityId)).toMatchObject({
      config: { access: "private" },
      slots: [{ slot: 15, item: "stone", count: 9 }],
      owner: { userId: "carol", name: "Carol" },
    });

    start({ entities: [...stored.values()], teams: [teamOfBob("member")] });
    join("bob");
    join("carol");
    expect(container(2, { op: "open", entityId }).code).toBe(
      "container.private",
    );
    container(3, { op: "open", entityId });
    expect(lastView(3)?.slots).toEqual([{ slot: 15, item: "stone", count: 9 }]);
  });

  it("read crates written by Task 4, and drop stacks they do not know", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const base = (entityId: number, dx: number): EntityRecord => ({
      worldId: "w1",
      entityId,
      region: regionOfCell(beside()),
      kind: "dismantleCrate",
      ...beside(dx),
      rotation: 0,
      height: 1,
      teamId: 1,
      builder: "bob",
      config: {},
      placedAt: new Date(NOW),
    });
    const old = {
      ...base(1, 2),
      config: { items: [{ item: "wood", count: 130 }] },
    };
    const odd = {
      ...base(2, 3),
      slots: [
        { slot: 0, item: "unobtainium", count: 1 },
        { slot: 1, item: "wood", count: 101 },
        { slot: 4, item: "wood", count: 1 },
      ],
    };
    start({ entities: [old, odd] });
    expect(held(1).map((s) => s.count)).toEqual([100, 30]);
    expect(held(2)).toEqual([{ item: "wood", count: 1 }]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("2 unreadable stack(s) in containers"),
    );
    warn.mockRestore();
  });
});

describe("engine parts (#141)", () => {
  it("are neither dropped nor put where another team takes them", () => {
    join("bob", slots(["wiredFrame", 3]));
    const entityId = put("woodenChest", beside(), "bob");
    expect(inventory(2, { op: "drop", slot: 0 }).code).toBe("container.bound");
    container(2, { op: "setAccess", entityId, access: "public" });
    expect(container(2, { op: "put", entityId, from: 0 }).code).toBe(
      "container.bound",
    );
    container(2, { op: "setAccess", entityId, access: "team" });
    expect(container(2, { op: "put", entityId, from: 0 }).code).toBe("ok");
    expect(
      container(2, { op: "setAccess", entityId, access: "public" }).code,
    ).toBe("container.bound");
    expect(entitiesOf(PILE_KIND)).toEqual([]);
  });
});

describe("dropping (#140, #148)", () => {
  it("answers for empty slots and too many items, and changes nothing", () => {
    join("bob", slots(["wood", 5]));
    expect(inventory(2, { op: "drop", slot: 7 }).code).toBe("inventory.empty");
    expect(inventory(2, { op: "drop", slot: 0, count: 6 }).code).toBe(
      "inventory.count",
    );
    expect(entitiesOf(PILE_KIND)).toEqual([]);
  });

  it("counts a pile towards its starter's limit, not what goes into it", () => {
    start({}, { ...DEFAULT_BUILDING_LIMITS, perPlayer: 1 });
    join("bob", slots(["wood", 5], ["stone", 5]));
    join("carol", slots(["wood", 5]));
    expect(inventory(2, { op: "drop", slot: 0 }).code).toBe("ok");
    expect(inventory(2, { op: "drop", slot: 1 }).code).toBe("ok");
    expect(runtime.entities.builtBy("bob")).toBe(1);
    // carol adds to bob's pile
    expect(inventory(3, { op: "drop", slot: 0 }).code).toBe("ok");
    expect(runtime.entities.builtBy("carol")).toBe(0);
    const { entityId } = entitiesOf(PILE_KIND)[0];
    expect(held(entityId)).toEqual([
      { item: "wood", count: 10 },
      { item: "stone", count: 5 },
    ]);
    // a full one would need a second, which bob may not start
    for (let slot = 0; slot < 40; slot++) {
      const { slots: all } = runtime.entities.contentsOf(entityId) ?? {};
      if (all) all[slot] = { item: "coal", count: 100 };
    }
    runtime.leave(2);
    join("bob", slots(["wood", 5]));
    expect(inventory(2, { op: "drop", slot: 0 }).code).toBe("limit.player");
    expect(count(2, "wood")).toBe(5);
    expect(inventory(3, { op: "drop", slot: 0 }).code).toBe("inventory.empty");
  });

  it("is what X does on a pile: taking what fits (#24)", () => {
    join("alice", FULL);
    join("bob", slots(["wood", 5]));
    inventory(2, { op: "drop", slot: 0 });
    const [{ entityId }] = entitiesOf(PILE_KIND);
    expect(build(1, { op: "remove", entityId }).code).toBe("inventory.full");
    expect(build(2, { op: "remove", entityId }).code).toBe("ok");
    expect(count(2, "wood")).toBe(5);
  });
});

describe("saplings (#41, #72, #83)", () => {
  // a column near the player where core says a sapling may stand
  function site(from: Pose = spawn): { x: number; z: number } {
    const eye = eyeOf(from.x, from.y, from.z, false);
    const [cx, cz] = [Math.floor(from.x / M), Math.floor(from.z / M)];
    for (let dx = 2; dx >= -3; dx--) {
      for (const dz of [0, 1, -1, 2, -2]) {
        if (dx === 0 && dz === 0) continue;
        const verdict = plantVerdict(cx + dx, cz + dz, {
          world: terrain,
          entities: runtime.entities.set,
          eye,
        });
        if (verdict.ok && verdict.collected.length === 0) {
          return { x: cx + dx, z: cz + dz };
        }
      }
    }
    throw new Error("nowhere to plant");
  }

  const plant = (session: number, at = site()) =>
    build(session, { op: "plant", ...at });

  const grown = () => entitiesOf(PLANT_KIND)[0]?.config.grown === true;

  function later(ms: number): void {
    clock += ms;
    runtime.step();
  }

  it("are planted from the inventory, with the biome's leaves", () => {
    join("bob", slots(["sapling", 2]));
    const at = site();
    const { code, data } = plant(2, at);
    expect([code, data?.voided]).toEqual(["ok", 0]);
    expect(count(2, "sapling")).toBe(1);
    const entity = runtime.entities.get(data?.entityId as number) as Entity;
    expect(entity).toMatchObject({
      kind: PLANT_KIND,
      cell: at,
      config: { biome: terrain.biomeAt(at.x, at.z) },
    });
    expect(plant(2, at).code).toBe("build.occupied");
    expect(plant(2, { x: at.x + 40, z: at.z }).code).toBe("build.reach");
    plant(2);
    expect(plant(2).code).toBe("build.cost");
    expect(entitiesOf(PLANT_KIND)).toHaveLength(2);
  });

  it("are refused on a foundation", () => {
    join("bob", slots(["sapling", 1]));
    const { x, z } = site();
    put("foundation", { x: x - 1, y: py, z: z - 1 }, "bob");
    expect(plant(2, { x, z }).code).toBe("plant.ground");
  });

  it("grow exactly 10 minutes after planting, seen by everyone near", () => {
    join("bob", slots(["sapling", 1]));
    join("carol");
    subscribe(3);
    plant(2);
    later(10 * MINUTE - 1);
    expect(grown()).toBe(false);
    later(1);
    expect(grown()).toBe(true);
    expect(messages(3, "EntityUpdated").at(-1)?.entity.config.grown).toBe(true);
    const updates = messages(3, "EntityUpdated").length;
    later(MINUTE);
    expect(messages(3, "EntityUpdated")).toHaveLength(updates);
  });

  it("grow while the world is unloaded (#20)", () => {
    join("bob", slots(["sapling", 1]));
    plant(2);
    clock += 4 * MINUTE;
    runtime.flush();
    start({ entities: [...stored.values()] });
    expect(grown()).toBe(false);
    runtime.flush();
    clock += 6 * MINUTE;
    start({ entities: [...stored.values()] });
    expect(grown()).toBe(true);
    runtime.flush();
    expect([...stored.values()][0].config.grown).toBe(true);
  });

  it("wait to grow until nobody stands in the trunk (#104)", () => {
    const own = { x: px, z: pz };
    join("bob", slots(["sapling", 1]));
    expect(plant(2, own).code).toBe("ok");
    later(11 * MINUTE);
    expect(grown()).toBe(false);
    walk(2, spawn, 3);
    expect(grown()).toBe(true);
  });

  it("are dug up as a sapling, and felled as a tree by their team only", () => {
    const axe = slots(["stoneAxe", 1], ["sapling", 1]);
    join("alice", axe);
    join("bob", axe);
    join("carol", axe);
    const planted = plant(2).data?.entityId as number;
    expect(build(3, { op: "remove", entityId: planted }).code).toBe(
      "protected",
    );
    expect(build(2, { op: "remove", entityId: planted }).code).toBe("ok");
    expect(count(2, "sapling")).toBe(1);

    const entityId = plant(2).data?.entityId as number;
    const target = plantedId(entityId);
    expect(gather(2, { op: "start", target }).code).toBe("gather.notFound");
    later(10 * MINUTE);
    expect(build(2, { op: "remove", entityId }).code).toBe("plant.grown");
    expect(gather(3, { op: "start", target }).code).toBe("protected");
    expect(gather(1, { op: "start", target }).code).toBe("ok"); // #24
    expect(gather(1, { op: "stop" }).code).toBe("ok");

    const wood = count(2, "wood");
    expect(gather(2, { op: "start", target }).code).toBe("ok");
    expect(messages(2, "GatherProgress").at(-1)).toMatchObject({
      target,
      working: true,
      stepMs: 6000,
      remaining: 1,
    });
    later(6000);
    expect(messages(2, "GatherProgress").at(-1)).toMatchObject({
      target,
      working: false,
      remaining: 0,
      code: "ok",
    });
    expect(runtime.entities.get(entityId)).toBeUndefined();
    expect(count(2, "wood") - wood).toBe(6);
    expect(count(2, "sapling")).toBe(plantedYields(entityId)[1].count);
    expect(gather(2, { op: "start", target }).code).toBe("gather.notFound");
  });

  it("drop what does not fit when felled (#240)", () => {
    // room for part of the wood, for no sapling and no resin
    join("bob", [
      { slot: 0, item: "stoneAxe", count: 1 },
      ...FULL.slice(1, 39),
      { slot: 39, item: "wood", count: 96 },
    ]);
    const entityId = put(PLANT_KIND, beside(), "bob", {
      config: { biome: 0, rise: 0, grown: true },
    });
    const target = plantedId(entityId);
    // no room for a whole step: refused before it starts
    expect(gather(2, { op: "start", target }).code).toBe("inventory.full");
    runtime.leave(2);
    join("bob", slots(["stoneAxe", 1]));
    expect(gather(2, { op: "start", target }).code).toBe("ok");
    // the inventory fills while the tree falls
    const [, sapling, resin] = plantedYields(entityId);
    runtime.leave(3);
    fill(["wood", 96]);
    later(6000);
    expect(messages(2, "GatherProgress").at(-1)).toMatchObject({
      working: false,
      code: "inventory.full",
    });
    expect(count(2, "wood")).toBe(100);
    expect(runtime.entities.get(entityId)).toBeUndefined();
    const [pile] = entitiesOf(PILE_KIND);
    expect(held(pile.entityId)).toEqual([
      { item: "wood", count: 2 },
      sapling,
      resin,
    ]);
  });

  // fills bob's inventory but for the axe and one stack, out of a pile
  function fill(last: [string, number]): void {
    const pile = put(PILE_KIND, beside(-2), "bob", {
      slots: Array.from({ length: 39 }, (_, i) =>
        i < 38
          ? { item: "coal", count: 100 }
          : ({ item: last[0], count: last[1] } as Slots[number]),
      ),
    });
    const requestId = nextRequestId++;
    runtime.container(2, {
      type: "Container",
      requestId,
      op: "takeAll",
      entityId: pile,
    });
    expect(messages(2, "Result").at(-1)).toMatchObject({ code: "ok" });
  }
});

describe("random moves of two teams keep every item", () => {
  // seeded: mulberry32, for the test only
  function random(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function total(): Record<string, number> {
    const sum: Record<string, number> = {};
    const add = (item: string, n: number) => (sum[item] = (sum[item] ?? 0) + n);
    for (const session of [2, 3]) {
      const view = messages(session, "InventoryView").at(-1) as InventoryView;
      for (const s of view.slots) add(s.item, s.count);
    }
    for (const entity of runtime.entities.set.values()) {
      for (const { item, count: n } of refundOf(entity)) add(item, n);
      for (const { item, count: n } of held(entity.entityId)) add(item, n);
    }
    return sum;
  }

  it.each(Array.from({ length: 12 }, (_, i) => i + 1))("seed %i", (seed) => {
    const next = random(seed);
    const whole = (n: number) => Math.floor(next() * n);
    const start = slots(
      ["wood", 90],
      ["stone", 60],
      ["sapling", 5],
      ["copperWire", 100],
      ["wiredFrame", 4],
    );
    join("bob", start);
    join("carol", [...start, ...FULL.slice(8)]);
    put("woodenChest", beside(), "bob", { config: { access: "public" } });
    put("woodenChest", beside(-2), "carol");
    const before = total();
    const seen: Record<string, number> = {};
    for (let step = 0; step < 250; step++) {
      const session = 2 + whole(2);
      const containers = [...runtime.entities.set.values()].filter(
        ({ entityId }) => runtime.entities.contentsOf(entityId) !== null,
      );
      // chests go only towards the end, so there is something to move into
      const entity = containers[whole(containers.length)] as Entity | undefined;
      const entityId = entity?.entityId ?? 999;
      const last = step > 200 || entity?.kind !== "woodenChest";
      const part = next() < 0.5 ? {} : { count: 1 + whole(40) };
      const to = next() < 0.5 ? {} : { to: whole(16) };
      const roll = next();
      const answer =
        roll < 0.25
          ? inventory(session, { op: "drop", slot: whole(12), ...part })
          : roll < 0.55
            ? container(session, {
                op: "put",
                entityId,
                from: whole(12),
                ...to,
                ...part,
              })
            : roll < 0.8
              ? container(session, {
                  op: "take",
                  entityId,
                  from: whole(8),
                  ...to,
                  ...part,
                })
              : roll < 0.9
                ? container(session, { op: "takeAll", entityId })
                : roll < 0.95 && last
                  ? build(session, { op: "remove", entityId })
                  : build(session, {
                      op: "plant",
                      x: px - 4 + whole(9),
                      z: pz - 4 + whole(9),
                    });
      seen[answer.code] = (seen[answer.code] ?? 0) + 1;
      // loose stones and branches under a sapling join the inventory
      if (answer.data?.voided === 0) {
        const now = total();
        for (const item of ["wood", "stone"]) before[item] = now[item];
      }
      expect(total()).toEqual(before);
    }
    expect(seen.ok).toBeGreaterThan(40);
    // no pile or crate stays once it is empty
    for (const entity of runtime.entities.set.values()) {
      if (entity.kind !== PILE_KIND && entity.kind !== "dismantleCrate") {
        continue;
      }
      expect(held(entity.entityId)).not.toEqual([]);
    }
  });
});
