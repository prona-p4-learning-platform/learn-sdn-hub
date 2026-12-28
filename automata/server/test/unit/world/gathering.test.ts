import {
  type CraftRequest,
  type Deposit,
  DepositKind,
  type GatherOp,
  HEIGHT,
  INTERACT_REACH,
  type InventoryView,
  type Message,
  ObjectKind,
  PILE_KIND,
  PhysicsWorld,
  type ReachCylinder,
  type RegionCoords,
  type WorldObject,
  bodyBlocked,
  createTerrain,
  decodeMessage,
  depositTarget,
  eyeOf,
  objectTarget,
  parseTargetId,
  slotItems,
  treeYields,
  withinReach,
} from "@learn-sdn-hub/automata-core";

import type {
  PlayerRecord,
  StoredSlot,
  TeamProgressRecord,
  WorldObjectRecord,
} from "../../../src/store/Store";
import { BATCH_DELAY_MS } from "../../../src/world/Batch";
import {
  type RuntimeOptions,
  WorldRuntime,
} from "../../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../../fixtures";

// Stage 3 Task 3 in a loaded world: picking up stones and branches,
// felling trees and mining formations and deposits with held progress,
// what stays harvested (#20), crafting by hand and at the team's
// workbench, the team's unlocks, and the action limit (#52)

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
const world = worldRecord("w1", "alice");
const terrain = createTerrain(world.settings, world.generatorVersion);
const physics = new PhysicsWorld(terrain, 64);
const NOW = CREATED_AT.getTime() + 60 * 60_000;
const alice = { userId: "alice", displayName: "Alice", platformAdmin: false };
const bob = { userId: "bob", displayName: "Bob", platformAdmin: false };

// generated objects around the spawn, nearest first
const sx = terrain.spawn.x / M;
const sz = terrain.spawn.z / M;
const around: WorldObject[] = [];
for (let dx = -2; dx <= 2; dx++) {
  for (let dz = -2; dz <= 2; dz++) {
    around.push(
      ...terrain.objectsIn(
        terrain.regionOf(Math.floor(sx)) + dx,
        terrain.regionOf(Math.floor(sz)) + dz,
      ),
    );
  }
}
const distance = (o: { x: number; z: number }) =>
  Math.hypot(o.x - sx, o.z - sz);
around.sort((a, b) => distance(a) - distance(b));

function nearest(kind: number, skip = 0): WorldObject {
  const found = around.filter((o) => o.kind === kind)[skip];
  if (!found) throw new Error(`no object of kind ${kind} near the spawn`);
  return found;
}

// where a body stands free, on the ground, near (x, z) in 1/256 m
function freeSpot(x: number, z: number): Pose | null {
  const above =
    Math.floor(
      terrain.surfaceHeightQ(Math.floor(x / M), Math.floor(z / M)) / M,
    ) +
    4 * M;
  const y = terrain.findGround(x, above, z);
  if (y === null || bodyBlocked(physics, x, y, z, HEIGHT)) return null;
  return { x, y, z };
}

// a free spot whose eyes reach every target
function standNear(...targets: ReachCylinder[]): Pose {
  const [first] = targets;
  for (let d = 0.6; d <= 3.2; d += 0.2) {
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8;
      const spot = freeSpot(
        Math.round(first.x + Math.cos(angle) * (first.radius + d * M)),
        Math.round(first.z + Math.sin(angle) * (first.radius + d * M)),
      );
      if (spot === null) continue;
      const eye = eyeOf(spot.x, spot.y, spot.z, false);
      if (targets.every((t) => withinReach(eye, t, INTERACT_REACH - 16))) {
        return spot;
      }
    }
  }
  throw new Error("no spot within reach");
}

function regionOf(id: string): RegionCoords {
  const parts = parseTargetId(id);
  if (parts === null) throw new Error(`no target id: ${id}`);
  return { rx: parts.rx, rz: parts.rz };
}

let sent: Sent[];
let clock: number;
let runtime: WorldRuntime;
let savedObjects: WorldObjectRecord[];
let savedProgress: TeamProgressRecord[];

function start(options: RuntimeOptions = {}): void {
  runtime?.stop();
  sent = [];
  runtime = new WorldRuntime(
    world,
    (sessionIds, frame) =>
      sent.push({ to: [...sessionIds], message: decodeMessage(frame) }),
    () => clock,
    () => {},
    {
      saveWorldObject: (object) => savedObjects.push(object),
      saveProgress: (progress) => savedProgress.push(progress),
      ...options,
    },
  );
}

beforeEach(() => {
  clock = NOW;
  savedObjects = [];
  savedProgress = [];
  start();
});

afterEach(() => runtime.stop());

function messages<T extends Message["type"]>(
  sessionId: number,
  type: T,
): Extract<Message, { type: T }>[] {
  return sent
    .filter((s) => s.to.includes(sessionId) && s.message.type === type)
    .map((s) => s.message as Extract<Message, { type: T }>);
}

function lastView(sessionId: number): InventoryView {
  return messages(sessionId, "InventoryView").at(-1) as InventoryView;
}

function count(sessionId: number, item: string): number {
  return lastView(sessionId)
    .slots.filter((s) => s.item === item)
    .reduce((sum, s) => sum + s.count, 0);
}

let nextRequestId = 1;

function gather(sessionId: number, op: GatherOp): number {
  const requestId = nextRequestId++;
  runtime.gather(sessionId, { type: "Gather", requestId, ...op });
  return requestId;
}

function craft(
  sessionId: number,
  recipe: CraftRequest["recipe"],
  count = 1,
): number {
  const requestId = nextRequestId++;
  runtime.craft(sessionId, { type: "Craft", requestId, recipe, count });
  return requestId;
}

function code(sessionId: number, requestId: number): string | undefined {
  return messages(sessionId, "Result").find((r) => r.requestId === requestId)
    ?.code;
}

function record(
  at: Pose,
  inventory: StoredSlot[] = [],
  userId = "alice",
  hotbar = 0,
): PlayerRecord {
  return {
    worldId: "w1",
    userId,
    ...at,
    yaw: 0,
    inventory,
    hotbar,
    updatedAt: new Date(NOW),
  };
}

// what the ground piles hold
function piles(): { item: string; count: number }[][] {
  return [...runtime.entities.set.values()]
    .filter((entity) => entity.kind === PILE_KIND)
    .map(({ entityId }) =>
      slotItems(runtime.entities.contentsOf(entityId)?.slots ?? []),
    );
}

// steps the world forward
function advance(ms: number): void {
  clock += ms;
  runtime.step();
}

const fullOf = (item: string, from = 0): StoredSlot[] =>
  Array.from({ length: 40 - from }, (_, i) => ({
    slot: from + i,
    item,
    count: 100,
  }));

describe("picking up (#13)", () => {
  it("moves a stone into the inventory, and every subscriber stops seeing it", () => {
    const stone = nearest(ObjectKind.stone);
    const at = standNear(objectTarget(stone));
    runtime.join(1, alice, record(at));
    runtime.join(2, bob, record(at, [], "bob"));
    const welcome = messages(1, "Welcome")[0];
    expect([welcome.x, welcome.y, welcome.z]).toEqual([at.x, at.y, at.z]);
    for (const session of [1, 2]) {
      runtime.subscribe(session, {
        type: "SubscribeRegions",
        regions: [regionOf(stone.id)],
      });
    }
    sent = [];

    const id = gather(1, { op: "pickUp", target: stone.id });
    expect(code(1, id)).toBe("ok");
    expect(lastView(1).slots).toEqual([{ slot: 0, item: "stone", count: 1 }]);
    for (const session of [1, 2]) {
      expect(messages(session, "ObjectHarvested")).toEqual([
        { type: "ObjectHarvested", objectId: stone.id },
      ]);
    }
    // gone for good
    expect(code(1, gather(1, { op: "pickUp", target: stone.id }))).toBe(
      "gather.notFound",
    );
  });

  it("gives wood for a branch", () => {
    const branch = nearest(ObjectKind.branch);
    runtime.join(1, alice, record(standNear(objectTarget(branch))));
    expect(code(1, gather(1, { op: "pickUp", target: branch.id }))).toBe("ok");
    expect(count(1, "wood")).toBe(1);
  });

  it("refuses what does not fit, and leaves it lying (inventory.full)", () => {
    const stone = nearest(ObjectKind.stone);
    const at = standNear(objectTarget(stone));
    runtime.join(1, alice, record(at, fullOf("stoneBrick")));
    expect(code(1, gather(1, { op: "pickUp", target: stone.id }))).toBe(
      "inventory.full",
    );
    expect(messages(1, "InventoryView")).toHaveLength(1);
    runtime.join(2, bob, record(at, [], "bob"));
    expect(code(2, gather(2, { op: "pickUp", target: stone.id }))).toBe("ok");
  });

  it("refuses objects out of reach and objects that do not exist", () => {
    const stone = nearest(ObjectKind.stone);
    const far = around.find(
      (o) =>
        o.kind === ObjectKind.stone &&
        Math.hypot(o.x - stone.x, o.z - stone.z) > 12,
    ) as WorldObject;
    runtime.join(1, alice, record(standNear(objectTarget(stone))));
    expect(code(1, gather(1, { op: "pickUp", target: far.id }))).toBe(
      "gather.reach",
    );
    const { rx, rz } = regionOf(stone.id);
    expect(
      code(1, gather(1, { op: "pickUp", target: `stone:${rx}:${rz}:9999` })),
    ).toBe("gather.notFound");
    // a region far outside the world is not generated for a request
    expect(
      code(1, gather(1, { op: "pickUp", target: "stone:30000:30000:0" })),
    ).toBe("gather.reach");
  });
});

describe("felling (#103)", () => {
  const axe: StoredSlot[] = [{ slot: 0, item: "stoneAxe", count: 1 }];

  it("takes 6 s of held progress with the axe in hand", () => {
    const tree = nearest(ObjectKind.tree);
    runtime.join(1, alice, record(standNear(objectTarget(tree)), axe));
    runtime.subscribe(1, {
      type: "SubscribeRegions",
      regions: [regionOf(tree.id)],
    });
    sent = [];
    expect(code(1, gather(1, { op: "start", target: tree.id }))).toBe("ok");
    expect(messages(1, "GatherProgress")).toEqual([
      {
        type: "GatherProgress",
        target: tree.id,
        working: true,
        stepMs: 6000,
        elapsedMs: 0,
        remaining: 1,
        code: "ok",
      },
    ]);

    advance(5950);
    expect(messages(1, "ObjectHarvested")).toEqual([]);
    advance(50);
    expect(messages(1, "ObjectHarvested")).toEqual([
      { type: "ObjectHarvested", objectId: tree.id },
    ]);
    const yields = treeYields(tree.id);
    expect(lastView(1).slots).toEqual([
      { slot: 0, item: "stoneAxe", count: 1 },
      { slot: 1, item: "wood", count: 6 },
      { slot: 2, item: "sapling", count: yields[1].count },
      { slot: 3, item: "resin", count: 1 },
    ]);
    expect(messages(1, "GatherProgress").at(-1)).toEqual(
      expect.objectContaining({ working: false, remaining: 0, code: "ok" }),
    );
  });

  it("starts over when the target changes", () => {
    const trees = around.filter((o) => o.kind === ObjectKind.tree).slice(0, 80);
    let pair: [WorldObject, WorldObject] | null = null;
    for (const a of trees) {
      const b = trees.find(
        (o) => o !== a && Math.hypot(o.x - a.x, o.z - a.z) < 6,
      );
      if (b) {
        pair = [a, b];
        break;
      }
    }
    if (pair === null) throw new Error("no two trees close together");
    const [a, b] = pair;
    runtime.join(
      1,
      alice,
      record(standNear(objectTarget(a), objectTarget(b)), axe),
    );
    gather(1, { op: "start", target: a.id });
    advance(4000);
    // the same target again keeps the progress
    gather(1, { op: "start", target: a.id });
    advance(1000);
    gather(1, { op: "start", target: b.id });
    expect(
      messages(1, "GatherProgress")
        .slice(-2)
        .map((p) => [p.target, p.working]),
    ).toEqual([
      [a.id, false],
      [b.id, true],
    ]);
    advance(1000);
    expect(count(1, "wood")).toBe(0);
    gather(1, { op: "start", target: a.id });
    advance(5950);
    expect(count(1, "wood")).toBe(0);
    advance(50);
    expect(count(1, "wood")).toBe(6);
  });

  it("needs the axe in hand, and stops when it is put away", () => {
    const tree = nearest(ObjectKind.tree);
    const at = standNear(objectTarget(tree));
    runtime.join(1, alice, record(at, axe, "alice", 1));
    expect(code(1, gather(1, { op: "start", target: tree.id }))).toBe(
      "gather.tool",
    );
    runtime.inventory(1, {
      type: "Inventory",
      requestId: nextRequestId++,
      op: "select",
      slot: 0,
    });
    expect(code(1, gather(1, { op: "start", target: tree.id }))).toBe("ok");
    advance(1000);
    runtime.inventory(1, {
      type: "Inventory",
      requestId: nextRequestId++,
      op: "select",
      slot: 2,
    });
    advance(50);
    expect(messages(1, "GatherProgress").at(-1)).toEqual(
      expect.objectContaining({ working: false, code: "gather.tool" }),
    );
    advance(6000);
    expect(count(1, "wood")).toBe(0);
  });

  it("stops when the button is released", () => {
    const tree = nearest(ObjectKind.tree);
    runtime.join(1, alice, record(standNear(objectTarget(tree)), axe));
    gather(1, { op: "start", target: tree.id });
    advance(3000);
    expect(code(1, gather(1, { op: "stop" }))).toBe("ok");
    expect(messages(1, "GatherProgress").at(-1)).toEqual(
      expect.objectContaining({ working: false, code: "ok", remaining: 1 }),
    );
    advance(6000);
    expect(count(1, "wood")).toBe(0);
  });
});

describe("mining (#17, #85)", () => {
  const pickaxe: StoredSlot[] = [{ slot: 0, item: "stonePickaxe", count: 1 }];

  it("empties a rock formation after 15 stone", () => {
    const rock = nearest(ObjectKind.rock);
    runtime.join(1, alice, record(standNear(objectTarget(rock)), pickaxe));
    runtime.subscribe(1, {
      type: "SubscribeRegions",
      regions: [regionOf(rock.id)],
    });
    sent = [];
    expect(code(1, gather(1, { op: "start", target: rock.id }))).toBe("ok");
    expect(messages(1, "GatherProgress")[0]).toEqual(
      expect.objectContaining({ stepMs: 2000, remaining: 15, working: true }),
    );
    for (let i = 1; i <= 14; i++) {
      advance(2000);
      expect(count(1, "stone")).toBe(i);
    }
    expect(messages(1, "ObjectHarvested")).toEqual([]);
    advance(2000);
    expect(count(1, "stone")).toBe(15);
    expect(messages(1, "ObjectHarvested")).toEqual([
      { type: "ObjectHarvested", objectId: rock.id },
    ]);
    expect(messages(1, "GatherProgress").at(-1)).toEqual(
      expect.objectContaining({ working: false, remaining: 0, code: "ok" }),
    );
    expect(code(1, gather(1, { op: "start", target: rock.id }))).toBe(
      "gather.notFound",
    );
  });

  it("keeps what was mined of a formation, and harvested objects, across a reload (#20)", () => {
    const rock = nearest(ObjectKind.rock);
    const stone = nearest(ObjectKind.stone);
    const at = standNear(objectTarget(rock));
    runtime.join(1, alice, record(at, pickaxe));
    gather(1, { op: "start", target: rock.id });
    advance(4 * 2000);
    gather(1, { op: "stop" });
    runtime.leave(1);
    runtime.join(1, alice, record(standNear(objectTarget(stone)), pickaxe));
    gather(1, { op: "pickUp", target: stone.id });
    runtime.flush();
    expect(savedObjects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          objectId: rock.id,
          state: "mined",
          mined: 4,
        }),
        expect.objectContaining({ objectId: stone.id, state: "harvested" }),
      ]),
    );

    start({ worldObjects: savedObjects });
    runtime.join(1, alice, record(at, pickaxe));
    runtime.subscribe(1, {
      type: "SubscribeRegions",
      regions: [regionOf(stone.id)],
    });
    const snapshot = messages(1, "RegionSnapshot")[0];
    expect(snapshot.harvested).toContain(stone.id);
    expect(code(1, gather(1, { op: "start", target: rock.id }))).toBe("ok");
    expect(messages(1, "GatherProgress").at(-1)).toEqual(
      expect.objectContaining({ remaining: 11 }),
    );
  });

  it("mines a solid deposit without end", () => {
    const deposit = terrain.generation
      .spawnDeposits()
      .find((d) => d.kind === DepositKind.stone) as Deposit;
    runtime.join(1, alice, record(standNear(depositTarget(deposit)), pickaxe));
    expect(code(1, gather(1, { op: "start", target: deposit.id }))).toBe("ok");
    expect(messages(1, "GatherProgress")[0]).toEqual(
      expect.objectContaining({ remaining: null, stepMs: 2000 }),
    );
    advance(40 * 2000);
    expect(count(1, "stone")).toBe(40);
    expect(messages(1, "GatherProgress").at(-1)).toEqual(
      expect.objectContaining({ working: true, remaining: null }),
    );
  });

  it("drops what does not fit into a pile, stops, and refuses to start then (#240)", () => {
    const rock = nearest(ObjectKind.rock);
    const at = standNear(objectTarget(rock));
    runtime.join(
      1,
      alice,
      record(at, [
        ...pickaxe,
        { slot: 1, item: "stone", count: 99 },
        ...fullOf("stoneBrick", 2),
      ]),
    );
    expect(code(1, gather(1, { op: "start", target: rock.id }))).toBe("ok");
    advance(2000);
    expect(count(1, "stone")).toBe(100);
    expect(piles()).toEqual([]);
    advance(2000);
    expect(messages(1, "GatherProgress").at(-1)).toEqual(
      expect.objectContaining({
        working: false,
        code: "inventory.full",
        remaining: 13, // the step counts: its stone lies in the pile
      }),
    );
    expect(piles()).toEqual([[{ item: "stone", count: 1 }]]);
    advance(10_000);
    expect(piles()).toEqual([[{ item: "stone", count: 1 }]]);
    expect(code(1, gather(1, { op: "start", target: rock.id }))).toBe(
      "inventory.full",
    );
  });
});

describe("crafting (#77, #110)", () => {
  it("takes the inputs and gives the output", () => {
    runtime.join(
      1,
      alice,
      record(freeSpot(terrain.spawn.x, terrain.spawn.z) as Pose, [
        { slot: 0, item: "wood", count: 5 },
        { slot: 1, item: "stone", count: 2 },
      ]),
    );
    expect(code(1, craft(1, "stoneAxe"))).toBe("ok");
    expect(lastView(1).slots).toEqual([
      { slot: 0, item: "wood", count: 1 },
      { slot: 1, item: "stoneAxe", count: 1 },
    ]);
    expect(code(1, craft(1, "stoneAxe"))).toBe("craft.inputs");
  });

  it("refuses a locked recipe, and a workbench recipe away from the team's workbench", () => {
    const at = freeSpot(terrain.spawn.x, terrain.spawn.z) as Pose;
    runtime.join(1, alice, record(at));
    expect(code(1, craft(1, "salve"))).toBe("craft.locked");
    runtime.leave(1);
    runtime.join(1, alice, record(at, [{ slot: 0, item: "resin", count: 4 }]));
    runtime.join(2, bob, record(at, [], "bob"));
    const team = (session: number) => messages(session, "Welcome")[0].teamId;
    expect(code(1, craft(1, "salve"))).toBe("craft.station");
    const cell = {
      x: Math.floor(at.x / M) + 2,
      y: Math.floor(at.y / M),
      z: Math.floor(at.z / M),
    };
    const bench = (teamId: number, dz: number) =>
      runtime.placeEntity({
        kind: "workbench",
        cell: { ...cell, z: cell.z + dz },
        rotation: 0,
        teamId,
        builder: "x",
      });
    bench(team(2), 0);
    expect(code(1, craft(1, "salve"))).toBe("craft.station");
    bench(team(1), 2);
    expect(code(1, craft(1, "salve", 2))).toBe("ok");
    expect(count(1, "salve")).toBe(2);
  });

  it("records what was crafted as obtained, sends the unlocks and writes them with the batch", () => {
    runtime.join(
      1,
      alice,
      record(freeSpot(terrain.spawn.x, terrain.spawn.z) as Pose, [
        { slot: 0, item: "wood", count: 4 },
        { slot: 1, item: "stone", count: 3 },
      ]),
    );
    expect(messages(1, "Unlocks")).toEqual([
      { type: "Unlocks", tier: 1, obtained: ["wood", "stone"] },
    ]);
    craft(1, "stonePickaxe");
    expect(messages(1, "Unlocks").at(-1)).toEqual({
      type: "Unlocks",
      tier: 1,
      obtained: ["wood", "stone", "stonePickaxe"],
    });
    clock += BATCH_DELAY_MS;
    runtime.step();
    expect(savedProgress.at(-1)?.obtained).toEqual(
      expect.arrayContaining(["wood", "stone", "stonePickaxe"]),
    );
  });
});

describe("unlocks", () => {
  it("follow Welcome and the inventory, and come again only when something is new", () => {
    const stones = around.filter((o) => o.kind === ObjectKind.stone);
    const a = stones.find((s) =>
      stones.some((o) => o !== s && Math.hypot(o.x - s.x, o.z - s.z) < 7),
    );
    const b = stones.find(
      (o) => a && o !== a && Math.hypot(o.x - a.x, o.z - a.z) < 7,
    );
    if (!a || !b) throw new Error("no two stones close together");
    runtime.join(
      1,
      alice,
      record(standNear(objectTarget(a), objectTarget(b)), [
        { slot: 0, item: "wood", count: 1 },
      ]),
    );
    expect(sent.slice(0, 4).map((s) => s.message.type)).toEqual([
      "Welcome",
      "InventoryView",
      "Health",
      "Unlocks",
    ]);
    gather(1, { op: "pickUp", target: a.id });
    expect(messages(1, "Unlocks").at(-1)?.obtained).toEqual(["wood", "stone"]);
    gather(1, { op: "pickUp", target: b.id });
    expect(messages(1, "Unlocks")).toHaveLength(2);
  });
});

describe("the action limit (#52)", () => {
  it("refuses the 11th gather or craft in a second, but never a stop", () => {
    runtime.join(
      1,
      alice,
      record(freeSpot(terrain.spawn.x, terrain.spawn.z) as Pose),
    );
    const { rx, rz } = regionOf(nearest(ObjectKind.stone).id);
    const target = `stone:${rx}:${rz}:9999`;
    const codes = Array.from({ length: 6 }, () =>
      code(1, gather(1, { op: "pickUp", target })),
    );
    codes.push(
      ...Array.from({ length: 4 }, () => code(1, craft(1, "stoneAxe"))),
    );
    codes.push(code(1, gather(1, { op: "pickUp", target })));
    expect(codes).toEqual([
      ...Array.from({ length: 6 }, () => "gather.notFound"),
      ...Array.from({ length: 4 }, () => "craft.inputs"),
      "rate.limited",
    ]);
    expect(code(1, gather(1, { op: "stop" }))).toBe("ok");
    clock += 100;
    expect(code(1, gather(1, { op: "pickUp", target }))).toBe(
      "gather.notFound",
    );
  });
});
