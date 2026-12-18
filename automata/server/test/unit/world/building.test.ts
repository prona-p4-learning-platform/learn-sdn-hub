import {
  type BuildOp,
  type BuildingId,
  DEFAULT_BUILDING_LIMITS,
  type Deposit,
  type Entity,
  EntitySet,
  type GridCell,
  HEIGHT,
  type InventoryView,
  type Message,
  ObjectKind,
  PhysicsWorld,
  type RegionCoords,
  type Rotation,
  bodyBlocked,
  crateItems,
  createTerrain,
  decodeMessage,
  eyeOf,
  groundLevel,
  groundUnder,
  placeCost,
  placementVerdict,
  regionCoords,
  regionOfCell,
} from "@learn-sdn-hub/automata-core";

import type { PlayerRecord, StoredSlot } from "../../../src/store/Store";
import {
  type RuntimeOptions,
  WorldRuntime,
} from "../../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../../fixtures";

// Stage 3 Task 4 in a loaded world: placing with the rules and the cost,
// removing with the refund and the dismantle crate, protection of a team's
// buildings and the world owner's rights, the limits and their changes,
// and the action limit (#52). Alice owns the world; Bob is in his own solo
// team.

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

const spawn = freeSpot(terrain.spawn.x, terrain.spawn.z) as Pose;

let sent: Sent[];
let clock: number;
let runtime: WorldRuntime;

function start(options: RuntimeOptions = {}, limits = DEFAULT_BUILDING_LIMITS) {
  runtime?.stop();
  sent = [];
  runtime = new WorldRuntime(
    { ...world, buildingLimits: { ...limits } },
    (sessionIds, frame) =>
      sent.push({ to: [...sessionIds], message: decodeMessage(frame) }),
    () => clock,
    () => {},
    options,
  );
}

beforeEach(() => {
  clock = NOW;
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

function count(sessionId: number, item: string): number {
  const view = messages(sessionId, "InventoryView").at(-1) as InventoryView;
  return view.slots
    .filter((s) => s.item === item)
    .reduce((sum, s) => sum + s.count, 0);
}

let nextRequestId = 1;

function build(sessionId: number, op: BuildOp): number {
  const requestId = nextRequestId++;
  runtime.build(sessionId, { type: "Build", requestId, ...op });
  return requestId;
}

function take(sessionId: number, entityId: number): number {
  const requestId = nextRequestId++;
  runtime.container(sessionId, {
    type: "Container",
    requestId,
    op: "takeAll",
    entityId,
  });
  return requestId;
}

function result(sessionId: number, requestId: number) {
  return messages(sessionId, "Result").find((r) => r.requestId === requestId);
}

function code(sessionId: number, requestId: number): string | undefined {
  return result(sessionId, requestId)?.code;
}

function record(
  at: Pose,
  inventory: StoredSlot[] = [],
  userId = "alice",
): PlayerRecord {
  return {
    worldId: "w1",
    userId,
    ...at,
    yaw: 0,
    inventory,
    hotbar: 0,
    updatedAt: new Date(NOW),
  };
}

const slots = (...stacks: [string, number][]): StoredSlot[] =>
  stacks.map(([item, n], slot) => ({ slot, item, count: n }));

// 39 slots of resin and the given stack in the last one
const fullWith = (item: string, n: number): StoredSlot[] => [
  ...Array.from({ length: 39 }, (_, slot) => ({
    slot,
    item: "resin",
    count: 100,
  })),
  { slot: 39, item, count: n },
];

// steps the world forward, past the action limit's refill
function later(ms = 1000): void {
  clock += ms;
}

// a cell where the kind may stand for a player at pose, by core's verdict,
// as near as possible to the player but at least `from` metres away
function siteFor(
  kind: BuildingId,
  pose: Pose,
  within = 12,
  from = 2,
  rotation: Rotation = 0,
): GridCell {
  const eye = eyeOf(pose.x, pose.y, pose.z, false);
  const px = Math.floor(pose.x / M);
  const pz = Math.floor(pose.z / M);
  const bodies = [{ ...pose, crouched: false }];
  for (let r = from; r <= within; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cell = { x: px + dx, y: Math.floor(pose.y / M), z: pz + dz };
        const v = placementVerdict(
          { kind, cell, rotation },
          { world: terrain, entities: runtime.entities.set, eye, bodies },
        );
        if (v.ok && v.collected.length === 0) return v.cell;
      }
    }
  }
  throw new Error(`no site for ${kind}`);
}

function placeAt(
  sessionId: number,
  kind: BuildingId,
  cell: GridCell,
  rotation: Rotation = 0,
): number {
  return build(sessionId, { op: "place", kind, ...cell, rotation });
}

function placed(sessionId: number, requestId: number): Entity {
  const data = result(sessionId, requestId)?.data;
  const entity = runtime.entities.get(data?.entityId as number);
  if (entity === undefined) {
    throw new Error(`not placed: ${code(sessionId, requestId)}`);
  }
  return entity;
}

function subscribeAll(sessionId: number, cell: GridCell): void {
  const [rx, rz] = regionCoords(regionOfCell(cell));
  const regions: RegionCoords[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) regions.push({ rx: rx + dx, rz: rz + dz });
  }
  runtime.subscribe(sessionId, { type: "SubscribeRegions", regions });
}

describe("placing (#1, #56)", () => {
  it("pays the cost in the same step and tells the region", () => {
    runtime.join(1, alice, record(spawn, slots(["stoneBrick", 20])));
    runtime.join(2, bob, record(spawn, [], "bob"));
    const cell = siteFor("foundation", spawn);
    subscribeAll(2, cell);
    sent = [];
    const id = placeAt(1, "foundation", cell);
    expect(result(1, id)).toMatchObject({
      code: "ok",
      data: { voided: 0 },
    });
    const entity = placed(1, id);
    expect(entity).toMatchObject({ kind: "foundation", cell, teamId: 1 });
    expect(count(1, "stoneBrick")).toBe(16);
    expect(messages(2, "EntityAdded").map((m) => m.entity)).toEqual([entity]);
  });

  it("refuses what the inventory cannot pay, and changes nothing", () => {
    runtime.join(1, alice, record(spawn, slots(["stoneBrick", 3])));
    const id = placeAt(1, "foundation", siteFor("foundation", spawn));
    expect(code(1, id)).toBe("build.cost");
    expect(runtime.entities.size).toBe(0);
    expect(messages(1, "InventoryView")).toHaveLength(1); // after Welcome
  });

  it("answers the verdict's reason", () => {
    runtime.join(1, alice, record(spawn, slots(["stoneBrick", 20])));
    const cell = siteFor("foundation", spawn);
    expect(code(1, placeAt(1, "engineLink", cell))).toBe("build.notPlaceable");
    // where alice stands (#104)
    const feet = {
      x: Math.floor(spawn.x / M) - 1,
      y: Math.floor(spawn.y / M),
      z: Math.floor(spawn.z / M) - 1,
    };
    expect(code(1, placeAt(1, "foundation", feet))).toMatch(/^build\./);
    // far beyond reach
    const far = { ...cell, x: cell.x + 200 };
    expect(code(1, placeAt(1, "foundation", far))).not.toBe("ok");
    expect(runtime.entities.size).toBe(0);
  });

  it("collects stones in the footprint, and voids what does not fit (#99)", () => {
    // the nearest stone with a free spot near it
    const stones = [];
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        stones.push(
          ...terrain
            .objectsIn(
              terrain.regionOf(Math.floor(spawn.x / M)) + dx,
              terrain.regionOf(Math.floor(spawn.z / M)) + dz,
            )
            .filter((o) => o.kind === ObjectKind.stone),
        );
      }
    }
    const d = (o: { x: number; z: number }) =>
      Math.abs(o.x - spawn.x / M) + Math.abs(o.z - spawn.z / M);
    stones.sort((a, b) => d(a) - d(b));
    let tried = 0;
    for (const stone of stones) {
      if (tried++ > 40) break;
      const pose = freeSpot((stone.x + 5) * M, stone.z * M);
      if (pose === null) continue;
      const eye = eyeOf(pose.x, pose.y, pose.z, false);
      for (let dx = 0; dx < 4; dx++) {
        for (let dz = 0; dz < 4; dz++) {
          const x = Math.floor(stone.x) - dx;
          const z = Math.floor(stone.z) - dz;
          // a foundation on the ground: at its lowest point, as the ghost
          // puts it
          const cell = {
            x,
            y: groundLevel(groundUnder(terrain, x, z, 4, 4).min),
            z,
          };
          const v = placementVerdict(
            { kind: "foundation", cell, rotation: 0 },
            {
              world: terrain,
              entities: runtime.entities.set,
              eye,
              bodies: [{ ...pose, crouched: false }],
            },
          );
          if (!v.ok || !v.collected.some((o) => o.id === stone.id)) continue;
          const stonesThere = v.collected.filter(
            (o) => o.kind === ObjectKind.stone,
          ).length;
          // room for them: collected into the inventory
          runtime.join(1, alice, record(pose, slots(["stoneBrick", 8])));
          const id = placeAt(1, "foundation", cell);
          expect(result(1, id)).toMatchObject({ data: { voided: 0 } });
          expect(count(1, "stone")).toBe(stonesThere);
          expect(runtime.entities.set.isHarvested(stone.id)).toBe(true);
          // again with a full inventory: voided
          start();
          runtime.join(1, alice, record(pose, fullWith("stoneBrick", 8)));
          const full = placeAt(1, "foundation", cell);
          expect(result(1, full)).toMatchObject({
            code: "ok",
            data: { voided: v.collected.length },
          });
          return;
        }
      }
    }
    throw new Error("no stone to build over near the spawn");
  });
});

describe("removing (#4, #89, #94)", () => {
  it("gives the whole cost back", () => {
    runtime.join(1, alice, record(spawn, slots(["stoneBrick", 20])));
    const entity = placed(
      1,
      placeAt(1, "foundation", siteFor("foundation", spawn)),
    );
    later();
    const id = build(1, { op: "remove", entityId: entity.entityId });
    expect(result(1, id)).toMatchObject({ code: "ok", data: {} });
    expect(count(1, "stoneBrick")).toBe(20);
    expect(runtime.entities.size).toBe(0);
    expect(code(1, build(1, { op: "remove", entityId: entity.entityId }))).toBe(
      "build.notFound",
    );
  });

  it("puts what does not fit into a crate the team empties", () => {
    // alice, the world owner, has room for one more brick
    runtime.join(1, alice, record(spawn, fullWith("stoneBrick", 99)));
    runtime.join(2, bob, record(spawn, slots(["stoneBrick", 20]), "bob"));
    subscribeAll(2, siteFor("foundation", spawn, 4));
    const entity = placed(
      2,
      placeAt(2, "foundation", siteFor("foundation", spawn, 4)),
    );
    later();
    const removeId = build(1, { op: "remove", entityId: entity.entityId });
    expect(code(1, removeId)).toBe("ok");
    expect(count(1, "stoneBrick")).toBe(100);
    const crateId = result(1, removeId)?.data?.crateId as number;
    const crate = runtime.entities.get(crateId) as Entity;
    expect(crate).toMatchObject({
      kind: "dismantleCrate",
      cell: entity.cell,
      teamId: 1, // the remover's team (#89)
    });
    expect(crateItems(crate)).toEqual([{ item: "stoneBrick", count: 3 }]);
    expect(
      messages(2, "EntityAdded").some((m) => m.entity.entityId === crateId),
    ).toBe(true);
    // another team cannot take from it
    later();
    expect(code(2, take(2, crateId))).toBe("protected");
    // full: nothing moves, also with X (Build{remove} on a crate)
    expect(code(1, take(1, crateId))).toBe("inventory.full");
    expect(code(1, build(1, { op: "remove", entityId: crateId }))).toBe(
      "inventory.full",
    );
    // with room: taken, and the empty crate goes
    later();
    placed(1, placeAt(1, "foundation", siteFor("foundation", spawn, 12, 6)));
    expect(count(1, "stoneBrick")).toBe(96);
    later();
    expect(code(1, take(1, crateId))).toBe("ok");
    expect(count(1, "stoneBrick")).toBe(99);
    expect(runtime.entities.get(crateId)).toBeUndefined();
    expect(
      messages(2, "EntityRemoved").some((m) => m.entityId === crateId),
    ).toBe(true);
    expect(code(1, take(1, crateId))).toBe("container.notFound");
  });
});

describe("protection (#24, #72)", () => {
  it("keeps another team out, and lets the world owner in", () => {
    runtime.join(1, alice, record(spawn, slots(["stoneBrick", 20])));
    runtime.join(2, bob, record(spawn, slots(["stoneBrick", 20]), "bob"));
    const own = placed(
      1,
      placeAt(1, "foundation", siteFor("foundation", spawn)),
    );
    later();
    const bobs = placed(
      2,
      placeAt(2, "foundation", siteFor("foundation", spawn)),
    );
    later();
    expect(code(2, build(2, { op: "remove", entityId: own.entityId }))).toBe(
      "protected",
    );
    expect(
      code(
        2,
        build(2, { op: "configure", entityId: own.entityId, config: {} }),
      ),
    ).toBe("protected");
    expect(runtime.entities.get(own.entityId)).toBeDefined();
    // the world owner removes Bob's foundation; the refund is hers
    expect(code(1, build(1, { op: "remove", entityId: bobs.entityId }))).toBe(
      "ok",
    );
    expect(count(1, "stoneBrick")).toBe(20);
  });

  it("refuses settings a kind does not have", () => {
    runtime.join(1, alice, record(spawn, slots(["stoneBrick", 20])));
    const own = placed(
      1,
      placeAt(1, "foundation", siteFor("foundation", spawn)),
    );
    later();
    const configure = (config: Record<string, number>) =>
      code(1, build(1, { op: "configure", entityId: own.entityId, config }));
    expect(configure({ speed: 2 })).toBe("build.config");
    expect(configure({})).toBe("ok");
  });

  it("follows a new owner", () => {
    runtime.join(1, alice, record(spawn, slots(["stoneBrick", 20])));
    runtime.join(2, bob, record(spawn, [], "bob"));
    const own = placed(
      1,
      placeAt(1, "foundation", siteFor("foundation", spawn)),
    );
    runtime.updateWorld({ ownerId: "bob" });
    expect(code(2, build(2, { op: "remove", entityId: own.entityId }))).toBe(
      "ok",
    );
  });
});

describe("limits (#87, #139)", () => {
  it("refuses at the cap, and a lower limit removes nothing", () => {
    start({}, { perPlayer: 2, perTeam: 6000, perWorld: 20000 });
    runtime.join(1, alice, record(spawn, slots(["stoneBrick", 40])));
    for (let i = 0; i < 2; i++) {
      placed(1, placeAt(1, "foundation", siteFor("foundation", spawn)));
    }
    expect(
      code(1, placeAt(1, "foundation", siteFor("foundation", spawn))),
    ).toBe("limit.player");
    runtime.updateWorld({
      buildingLimits: { perPlayer: 2000, perTeam: 1, perWorld: 20000 },
    });
    expect(runtime.entities.size).toBe(2);
    expect(
      code(1, placeAt(1, "foundation", siteFor("foundation", spawn))),
    ).toBe("limit.team");
    runtime.updateWorld({
      buildingLimits: { perPlayer: 2000, perTeam: 6000, perWorld: 2 },
    });
    expect(
      code(1, placeAt(1, "foundation", siteFor("foundation", spawn))),
    ).toBe("limit.world");
    runtime.updateWorld({ buildingLimits: { ...DEFAULT_BUILDING_LIMITS } });
    expect(
      code(1, placeAt(1, "foundation", siteFor("foundation", spawn))),
    ).toBe("ok");
  });
});

describe("extractors (#72, #230)", () => {
  it("stand on a free solid deposit, one per deposit", () => {
    // the nearest solid surface deposit with a free spot beside it
    const deposits: Deposit[] = [];
    const rx = terrain.regionOf(Math.floor(spawn.x / M));
    const rz = terrain.regionOf(Math.floor(spawn.z / M));
    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        deposits.push(
          ...terrain
            .depositsIn(rx + dx, rz + dz)
            .filter((d) => !d.cave && d.kind <= 10),
        );
      }
    }
    const cost = placeCost("burnerExtractor").map(
      ({ item, count: n }): [string, number] => [item, n * 2],
    );
    for (const d of deposits) {
      const pose = freeSpot((d.x + 4) * M, d.z * M);
      if (pose === null) continue;
      start();
      runtime.join(1, alice, record(pose, slots(...cost)));
      const cell = { x: Math.floor(d.x) - 1, y: 0, z: Math.floor(d.z) - 1 };
      const first = placeAt(1, "burnerExtractor", cell);
      if (code(1, first) !== "ok") continue;
      expect(placed(1, first).config).toEqual({ deposit: d.id });
      later();
      expect(code(1, placeAt(1, "burnerExtractor", cell))).toBe(
        "build.depositTaken",
      );
      later();
      const away = { ...cell, x: cell.x + 12 };
      expect(code(1, placeAt(1, "burnerExtractor", away))).toBe(
        "build.deposit",
      );
      return;
    }
    throw new Error("no deposit to build on near the spawn");
  });
});

describe("the action limit (#52)", () => {
  it("counts building with gathering and crafting", () => {
    runtime.join(1, alice, record(spawn, slots(["stoneBrick", 4])));
    const codes: (string | undefined)[] = [];
    for (let i = 0; i < 5; i++) {
      const requestId = nextRequestId++;
      runtime.craft(1, {
        type: "Craft",
        requestId,
        recipe: "stoneAxe",
        count: 1,
      });
      codes.push(code(1, requestId));
    }
    for (let i = 0; i < 5; i++) {
      codes.push(code(1, build(1, { op: "remove", entityId: 999 })));
    }
    codes.push(code(1, build(1, { op: "remove", entityId: 999 })));
    expect(codes).toEqual([
      ...Array.from({ length: 5 }, () => "craft.inputs"),
      ...Array.from({ length: 5 }, () => "build.notFound"),
      "rate.limited",
    ]);
    clock += 100;
    expect(code(1, build(1, { op: "remove", entityId: 999 }))).toBe(
      "build.notFound",
    );
  });
});

describe("random sequences keep items and occupancy", () => {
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

  const KINDS: BuildingId[] = ["foundation", "lantern", "wall", "workbench"];

  function total(sessionId: number): Map<string, number> {
    const sum = new Map<string, number>();
    const add = (item: string, n: number) =>
      sum.set(item, (sum.get(item) ?? 0) + n);
    const view = messages(sessionId, "InventoryView").at(-1) as InventoryView;
    for (const s of view.slots) add(s.item, s.count);
    for (const entity of runtime.entities.set.values()) {
      const items =
        entity.kind === "dismantleCrate"
          ? crateItems(entity)
          : placeCost(entity.kind, entity.height);
      for (const { item, count: n } of items) add(item, n);
    }
    return sum;
  }

  const occupancyOf = (set: EntitySet) =>
    JSON.stringify(
      set.occupancy
        .entries()
        .sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]),
    );

  it.each(Array.from({ length: 12 }, (_, i) => i + 1))("seed %i", (seed) => {
    const next = random(seed);
    runtime.join(
      1,
      alice,
      record(
        spawn,
        slots(["stoneBrick", 60], ["wood", 60], ["woodenBeam", 20]),
      ),
    );
    const px = Math.floor(spawn.x / M);
    const pz = Math.floor(spawn.z / M);
    const py = Math.floor(spawn.y / M);
    let placedCount = 0;
    for (let step = 0; step < 40; step++) {
      later(200);
      const standing = [...runtime.entities.set.values()];
      if (next() < 0.6 || standing.length === 0) {
        const id = placeAt(
          1,
          KINDS[Math.floor(next() * KINDS.length)],
          {
            x: px - 10 + Math.floor(next() * 20),
            y: py,
            z: pz - 10 + Math.floor(next() * 20),
          },
          Math.floor(next() * 4) as Rotation,
        );
        if (code(1, id) === "ok") placedCount++;
      } else {
        const entity = standing[Math.floor(next() * standing.length)];
        expect(
          code(1, build(1, { op: "remove", entityId: entity.entityId })),
        ).toBe("ok");
      }
      // the occupancy is the one rebuilt from the entities
      const rebuilt = new EntitySet();
      for (const entity of runtime.entities.set.values()) rebuilt.add(entity);
      expect(occupancyOf(rebuilt)).toBe(occupancyOf(runtime.entities.set));
      // nothing appears or vanishes; branches under a building add wood
      const sum = total(1);
      expect(sum.get("stoneBrick")).toBe(60);
      expect(sum.get("woodenBeam")).toBe(20);
      expect(sum.get("wood")).toBeGreaterThanOrEqual(60);
    }
    expect(placedCount).toBeGreaterThan(0);
  });
});
