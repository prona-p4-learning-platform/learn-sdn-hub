import {
  type BuildOp,
  type BuildingId,
  DEFAULT_BUILDING_LIMITS,
  type Deposit,
  type DragRequest,
  type Entity,
  EntitySet,
  type GridCell,
  HEIGHT,
  type InventoryView,
  type Message,
  ObjectKind,
  PhysicsWorld,
  type PlannedPiece,
  type RegionCoords,
  type Rotation,
  bodyBlocked,
  createTerrain,
  dragCost,
  decodeMessage,
  eyeOf,
  groundLevel,
  groundUnder,
  placeCost,
  placementVerdict,
  planDrag,
  refundOf,
  regionCoords,
  regionOfCell,
  runShape,
  slotItems,
} from "@learn-sdn-hub/automata-core";

import type { PlayerRecord, StoredSlot } from "../../../src/store/Store";
import {
  type RuntimeOptions,
  WorldRuntime,
} from "../../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../../fixtures";

// Stage 3 Tasks 4 and 5 in a loaded world: placing with the rules and the cost,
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

// what a container holds
function held(entityId: number): { item: string; count: number }[] {
  return slotItems(runtime.entities.contentsOf(entityId)?.slots ?? []);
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

  it("raises a lantern to the ground it stands on (#258)", () => {
    const cost = placeCost("lantern").map(
      ({ item, count: n }): [string, number] => [item, n],
    );
    runtime.join(1, alice, record(spawn, slots(...cost)));
    const cell = siteFor("lantern", spawn);
    const { min, max } = groundUnder(terrain, cell.x, cell.z, 1, 1);
    const rise = Math.floor((min + max) / 2 / 256) - cell.y * M;
    expect(rise).toBeGreaterThan(0); // the ground here is off the grid
    const { config } = placed(1, placeAt(1, "lantern", cell));
    expect(config).toEqual({ rise });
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
    expect(held(crateId)).toEqual([{ item: "stoneBrick", count: 3 }]);
    // its items stay on the server; only who opens it sees them
    expect(crate.config).toEqual({});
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

describe("belts (#61, #167, #236-#239)", () => {
  // a straight drag of this many metres near the pose that core's plan
  // accepts without stones in the way, and its pieces
  function dragSite(
    metres: number,
    pose: Pose = spawn,
    teamId = 1,
  ): { request: DragRequest; pieces: PlannedPiece[] } {
    const px = Math.floor(pose.x / M);
    const pz = Math.floor(pose.z / M);
    for (let r = 2; r <= 14; r++) {
      for (const dz of [r, -r]) {
        for (let dx = -14; dx + metres <= 14; dx++) {
          const cell = (x: number): GridCell => ({
            x,
            y: groundLevel(groundUnder(terrain, x, pz + dz, 1, 1).min),
            z: pz + dz,
          });
          const request: DragRequest = {
            kind: "beltT1",
            from: cell(px + dx),
            to: cell(px + dx + metres),
            first: "x",
          };
          const plan = planDrag(request, {
            world: terrain,
            entities: runtime.entities.set,
            eye: eyeOf(pose.x, pose.y, pose.z, false),
            bodies: [{ ...pose, crouched: false }],
            teamId,
          });
          if (plan.ok && plan.collected.length === 0) {
            return { request, pieces: plan.pieces };
          }
        }
      }
    }
    throw new Error("no site for a belt");
  }

  const drag = (sessionId: number, request: DragRequest): number =>
    build(sessionId, { op: "drag", ...request });

  const dragged = (sessionId: number, requestId: number): Entity[] => {
    const ids = result(sessionId, requestId)?.data?.entityIds as number[];
    return ids.map((id) => runtime.entities.get(id) as Entity);
  };

  const beltsOf = () =>
    [...runtime.entities.set.values()].filter((e) => e.kind === "beltT1");

  const KIT = slots(["wood", 40], ["copperSheet", 80]);

  it("are paid and placed in one step, and the region learns every piece", () => {
    runtime.join(1, alice, record(spawn, KIT));
    runtime.join(2, bob, record(spawn, [], "bob"));
    const { request, pieces } = dragSite(10);
    subscribeAll(2, request.from);
    sent = [];

    const id = drag(1, request);

    expect(result(1, id)).toMatchObject({ code: "ok", data: { voided: 0 } });
    const entities = dragged(1, id);
    expect(entities.map(({ kind }) => kind)).toEqual([
      "woodenSupport",
      "beltT1",
      "woodenSupport",
    ]);
    expect(entities).toMatchObject(pieces);
    expect(entities.every((e) => e.teamId === 1)).toBe(true);
    expect(count(1, "copperSheet")).toBe(80 - 9);
    expect(count(1, "wood")).toBe(40 - 4);
    expect(messages(2, "EntityAdded").map((m) => m.entity)).toEqual(entities);
    // the run is one building (#167), and so is each support
    expect(runtime.entities.builtBy("alice")).toBe(3);
  });

  it("are refused as a whole when one part cannot be paid (#61)", () => {
    // enough belt, one support short
    runtime.join(
      1,
      alice,
      record(spawn, slots(["wood", 3], ["copperSheet", 80])),
    );
    const { request, pieces } = dragSite(10);
    expect(dragCost(pieces)).toContainEqual({ item: "wood", count: 4 });
    expect(code(1, drag(1, request))).toBe("build.cost");
    expect(runtime.entities.size).toBe(0);
    expect(messages(1, "InventoryView")).toHaveLength(1); // after Welcome
  });

  it("count every piece towards the limits, or none is placed", () => {
    start({}, { perPlayer: 2, perTeam: 6000, perWorld: 20000 });
    runtime.join(1, alice, record(spawn, KIT));
    const { request } = dragSite(10);
    expect(code(1, drag(1, request))).toBe("limit.player");
    expect(runtime.entities.size).toBe(0);
    expect(count(1, "copperSheet")).toBe(80);
  });

  it("answer the plan's reason", () => {
    runtime.join(1, alice, record(spawn, KIT));
    const { request } = dragSite(10);
    expect(code(1, drag(1, { ...request, to: request.from }))).toBe(
      "build.short",
    );
    expect(code(1, drag(1, request))).toBe("ok");
    // both ends have a belt already
    expect(code(1, drag(1, request))).toBe("build.taken");
  });

  it("lose a metre and stay as two runs, then a whole stretch (#238)", () => {
    runtime.join(1, alice, record(spawn, KIT));
    const { request } = dragSite(10);
    const run = dragged(1, drag(1, request))[1];
    later();
    subscribeAll(1, request.from);
    sent = [];

    const cut = build(1, { op: "remove", entityId: run.entityId, metre: 4 });

    expect(result(1, cut)).toMatchObject({ code: "ok", data: {} });
    expect(count(1, "copperSheet")).toBe(80 - 8);
    expect(beltsOf().map((e) => runShape(e.config))).toEqual([
      { length: 9, rise: run.config.rise, from: 0, to: 4 },
      { length: 9, rise: run.config.rise, from: 5, to: 9 },
    ]);
    expect(messages(1, "EntityUpdated")).toHaveLength(1);
    expect(messages(1, "EntityAdded")).toHaveLength(1);
    expect(runtime.entities.builtBy("alice")).toBe(4);
    // the metre is gone
    expect(
      code(1, build(1, { op: "remove", entityId: run.entityId, metre: 4 })),
    ).toBe("build.notFound");
    // the first stretch as a whole
    later();
    expect(code(1, build(1, { op: "remove", entityId: run.entityId }))).toBe(
      "ok",
    );
    expect(count(1, "copperSheet")).toBe(80 - 4);
    expect(beltsOf()).toHaveLength(1);
  });

  it("go metre by metre until nothing is left", () => {
    runtime.join(1, alice, record(spawn, KIT));
    const run = dragged(1, drag(1, dragSite(4).request))[1];
    later();
    for (const metre of [0, 1, 2]) {
      expect(
        code(1, build(1, { op: "remove", entityId: run.entityId, metre })),
      ).toBe("ok");
    }
    expect(beltsOf()).toEqual([]);
    expect(count(1, "copperSheet")).toBe(80);
  });

  it("stay when a support is removed, and connect to it again (#239)", () => {
    runtime.join(1, alice, record(spawn, KIT));
    const { request } = dragSite(10);
    const [support, run] = dragged(1, drag(1, request));
    later();
    expect(
      code(1, build(1, { op: "remove", entityId: support.entityId })),
    ).toBe("ok");
    expect(runtime.entities.get(run.entityId)).toEqual(run);
    expect(
      code(1, placeAt(1, "woodenSupport", support.cell, support.rotation)),
    ).toBe("ok");
    expect(code(1, drag(1, request))).toBe("build.taken");
  });

  it("put the refund of a cut into a crate in the gap (#94)", () => {
    runtime.join(1, alice, record(spawn, KIT));
    const run = dragged(1, drag(1, dragSite(10).request))[1];
    runtime.leave(1);
    runtime.join(1, alice, record(spawn, fullWith("resin", 100)));
    later();
    const cut = build(1, { op: "remove", entityId: run.entityId, metre: 4 });
    const crate = runtime.entities.get(
      result(1, cut)?.data?.crateId as number,
    ) as Entity;
    expect(held(crate.entityId)).toEqual([{ item: "copperSheet", count: 1 }]);
    expect(crate.cell).toEqual({
      ...run.cell,
      x: run.cell.x + 4,
      y: expect.any(Number) as number,
    });
  });

  it("are cut by their team and the world owner only", () => {
    runtime.join(1, alice, record(spawn, []));
    runtime.join(2, bob, record(spawn, KIT, "bob"));
    runtime.join(
      3,
      { ...bob, userId: "carol", displayName: "Carol" },
      record(spawn, [], "carol"),
    );
    const site = dragSite(10, spawn, 2);
    const run = dragged(2, drag(2, site.request))[1];
    later();
    const op = { op: "remove", entityId: run.entityId, metre: 4 } as const;
    expect(code(3, build(3, op))).toBe("protected");
    expect(code(1, build(1, op))).toBe("ok");
    // the refund is the remover's, both parts stay Bob's
    expect(count(1, "copperSheet")).toBe(1);
    expect(beltsOf().map((e) => e.teamId)).toEqual([2, 2]);
    expect(runtime.entities.builtBy("bob")).toBe(4);
    expect(runtime.entities.builtBy("alice")).toBe(0);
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
      const items = [...refundOf(entity), ...held(entity.entityId)];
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
        slots(
          ["stoneBrick", 60],
          ["wood", 60],
          ["woodenBeam", 20],
          ["copperSheet", 60],
        ),
      ),
    );
    const px = Math.floor(spawn.x / M);
    const pz = Math.floor(spawn.z / M);
    const py = Math.floor(spawn.y / M);
    let placedCount = 0;
    for (let step = 0; step < 40; step++) {
      later(200);
      const standing = [...runtime.entities.set.values()];
      const roll = next();
      const run = standing.find((e) => e.kind === "beltT1");
      if (roll < 0.25) {
        const cell = () => ({
          x: px - 10 + Math.floor(next() * 20),
          y: py + Math.floor(next() * 2),
          z: pz - 10 + Math.floor(next() * 20),
        });
        const request = { from: cell(), to: cell(), first: "x" } as const;
        const id = build(1, { op: "drag", kind: "beltT1", ...request });
        if (code(1, id) === "ok") placedCount++;
      } else if (roll < 0.4 && run !== undefined) {
        const metre = runShape(run.config)?.from ?? 0;
        expect(
          code(1, build(1, { op: "remove", entityId: run.entityId, metre })),
        ).toBe("ok");
      } else if (roll < 0.75 || standing.length === 0) {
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
      expect(sum.get("copperSheet")).toBe(60);
      expect(sum.get("wood")).toBeGreaterThanOrEqual(60);
    }
    expect(placedCount).toBeGreaterThan(0);
  });
});
