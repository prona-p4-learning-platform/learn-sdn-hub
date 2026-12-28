import {
  type BuildOp,
  type Entity,
  HEIGHT,
  type Health,
  type InventoryView,
  type Message,
  PhysicsWorld,
  RESPAWN_MS,
  USE_MS,
  bodyBlocked,
  createTerrain,
  decodeMessage,
} from "@learn-sdn-hub/automata-core";

import type {
  PlayerRecord,
  StoredSlot,
  TeamRecord,
} from "../../../src/store/Store";
import {
  type RuntimeOptions,
  TICK_MS,
  WorldRuntime,
} from "../../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../../fixtures";

// Stage 3 Task 8 in a loaded world: falls and hazard zones (#143), healing
// (#144, #247), death, the death crate (#146, #248) and coming back (#246).
// Everyone is in their own solo team unless a test makes a team; Alice owns
// the world.

const M = 256;
const world = worldRecord("w1", "alice");
const terrain = createTerrain(world.settings, world.generatorVersion);
const { spawn } = terrain;
const NOW = CREATED_AT.getTime() + 3_600_000;

interface Pose {
  x: number;
  y: number;
  z: number;
}

function ground(x: number, z: number): number {
  const surface = terrain.surfaceHeightQ(Math.floor(x / M), Math.floor(z / M));
  return terrain.findGround(x, Math.floor(surface / M) + 4 * M, z) as number;
}

// 20 m from the spawn, so coming back is a move
const there: Pose = (() => {
  const [x, z] = [spawn.x + 20 * M, spawn.z];
  return { x, y: ground(x, z), z };
})();
const above = (metres: number): Pose => ({ ...there, y: there.y + metres * M });

let sent: { to: number[]; message: Message }[];
let clock: number;
let runtime: WorldRuntime;
let saved: Map<string, PlayerRecord>;

function start(options: RuntimeOptions = {}, of = world) {
  runtime?.stop();
  sent = [];
  runtime = new WorldRuntime(
    of,
    (to, frame) => sent.push({ to: [...to], message: decodeMessage(frame) }),
    () => clock,
    (record) => saved.set(record.userId, record),
    options,
  );
}

beforeEach(() => {
  clock = NOW;
  saved = new Map();
  start();
});

afterEach(() => {
  runtime.stop();
  jest.restoreAllMocks();
});

const SESSIONS = { alice: 1, bob: 2, carol: 3, teacher: 4 } as const;
type Name = keyof typeof SESSIONS;

const stacks = (...held: [number, string, number][]): StoredSlot[] =>
  held.map(([slot, item, count]) => ({ slot, item, count }));

function join(
  name: Name,
  at: Pose = there,
  record: Partial<PlayerRecord> = {},
): number {
  runtime.join(
    SESSIONS[name],
    {
      userId: name,
      displayName: name[0].toUpperCase() + name.slice(1),
      platformAdmin: name === "teacher",
    },
    {
      worldId: "w1",
      userId: name,
      ...at,
      yaw: 0,
      updatedAt: new Date(clock),
      ...record,
    },
  );
  return SESSIONS[name];
}

function messages<T extends Message["type"]>(sessionId: number, type: T) {
  return sent
    .filter((s) => s.to.includes(sessionId) && s.message.type === type)
    .map((s) => s.message as Extract<Message, { type: T }>);
}

const health = (sessionId: number): Health =>
  messages(sessionId, "Health").at(-1) as Health;

const view = (sessionId: number): InventoryView =>
  messages(sessionId, "InventoryView").at(-1) as InventoryView;

const crates = (): Entity[] =>
  [...runtime.entities.set.values()].filter((e) => e.kind === "deathCrate");

let seq = 0;

function moveTo(sessionId: number, at: Pose, flags = 0): void {
  const correction =
    messages(sessionId, "PositionCorrection").at(-1)?.correction ?? 0;
  runtime.move(sessionId, {
    type: "Move",
    seq: ++seq,
    correction,
    flags,
    ...at,
    yaw: 0,
  });
}

// falls from where the player stands in the air onto the ground
function land(sessionId: number, metres: number, onto: Pose = there): void {
  const steps = Math.max(2, Math.ceil(metres / 2));
  for (let i = 1; i <= steps; i++) {
    clock += 60;
    const left = Math.round(((steps - i) * metres * M) / steps);
    moveTo(sessionId, { ...onto, y: onto.y + left });
  }
}

// ticks at 20 Hz
function wait(ms: number): void {
  for (let t = 0; t < ms; t += TICK_MS) {
    clock += TICK_MS;
    runtime.step();
  }
}

let nextRequestId = 1;

function ask(send: (requestId: number) => void): number {
  const requestId = nextRequestId++;
  send(requestId);
  return requestId;
}

const answer = (sessionId: number, requestId: number) =>
  messages(sessionId, "Result").find((r) => r.requestId === requestId);

const useItem = (sessionId: number) =>
  ask((requestId) =>
    runtime.playerAction(sessionId, {
      type: "Player",
      requestId,
      op: "useItem",
    }),
  );

const takeAll = (sessionId: number, entityId: number) => {
  clock += 1000;
  const requestId = ask((id) =>
    runtime.container(sessionId, {
      type: "Container",
      requestId: id,
      op: "takeAll",
      entityId,
    }),
  );
  return answer(sessionId, requestId)?.code;
};

function hazard(zone: "heat" | "cold" | null): void {
  jest.spyOn(runtime.terrain, "hazardZone").mockReturnValue(zone);
}

describe("health", () => {
  it("is sent after Welcome and kept over a visit (#147)", () => {
    join("bob", there, { health: 60 });
    expect(health(2)).toEqual({
      type: "Health",
      health: 60,
      zone: null,
      suit: "none",
      cause: null,
      dead: null,
    });
    expect(runtime.leave(2)?.health).toBe(60);
  });

  it("falls cost 10 HP per metre beyond 5 m (#143)", () => {
    join("bob", above(9));
    land(2, 9);
    expect(messages(2, "PositionCorrection")).toEqual([]);
    expect(health(2)).toMatchObject({ health: 60, cause: "fall", dead: null });
    // written with the batch
    wait(2100);
    expect(saved.get("bob")?.health).toBe(60);
  });

  it("a fall of 5 m costs nothing", () => {
    join("bob", above(5));
    land(2, 5);
    expect(health(2)).toMatchObject({ health: 100, cause: null });
  });

  it("comes back 10 s after the last damage (#144)", () => {
    join("bob", above(9));
    land(2, 9);
    wait(10_000);
    expect(health(2).health).toBe(60);
    wait(10_000);
    expect(health(2)).toMatchObject({ health: 65, cause: null });
    // a message per whole HP, not per tick
    expect(messages(2, "Health").length).toBeLessThan(10);
  });
});

describe("hazard zones (#143, #145)", () => {
  it("cost 5 HP a second, and warn", () => {
    join("bob");
    hazard("heat");
    wait(2000);
    expect(health(2)).toMatchObject({
      health: 90,
      zone: "heat",
      cause: "heat",
    });
    hazard(null);
    wait(TICK_MS);
    expect(health(2)).toMatchObject({ health: 90, zone: null, cause: null });
  });

  it("a suit of a locked tier does not protect (#141)", () => {
    join("bob", there, { suit: { item: "heatSuit", count: 1 } });
    hazard("heat");
    wait(1000);
    expect(health(2)).toMatchObject({ health: 95, suit: "locked" });
  });

  it("kill after 20 s", () => {
    join("bob");
    hazard("cold");
    wait(20_000);
    expect(health(2)).toMatchObject({ health: 0, cause: "cold" });
  });

  it("do not hurt a platform admin who flies (#212)", () => {
    join("teacher");
    hazard("heat");
    clock += TICK_MS;
    moveTo(4, there, 2);
    wait(1000);
    expect(health(4)).toMatchObject({ health: 100, zone: null });
  });
});

describe("healing items (#144, #247)", () => {
  const salve = stacks([0, "salve", 2], [1, "stone", 5]);

  it("a salve heals 40 HP after a second", () => {
    join("bob", there, { health: 30, inventory: salve });
    const requestId = useItem(2);
    wait(USE_MS - TICK_MS);
    expect(answer(2, requestId)).toBeUndefined();
    expect(health(2).health).toBe(30);
    wait(TICK_MS);
    expect(answer(2, requestId)?.code).toBe("ok");
    expect(health(2)).toMatchObject({ health: 70, cause: "heal" });
    expect(view(2).slots[0]).toEqual({ slot: 0, item: "salve", count: 1 });
  });

  it("another item in hand stops it, and nothing is used up", () => {
    join("bob", there, { health: 30, inventory: salve });
    const requestId = useItem(2);
    wait(500);
    ask((id) =>
      runtime.inventory(2, {
        type: "Inventory",
        requestId: id,
        op: "select",
        slot: 1,
      }),
    );
    wait(1000);
    expect(answer(2, requestId)?.code).toBe("use.stopped");
    expect(health(2).health).toBe(30);
    expect(view(2).slots[0]).toEqual({ slot: 0, item: "salve", count: 2 });
  });

  it("is refused at full health and for anything else in hand", () => {
    join("bob", there, { inventory: salve });
    expect(answer(2, useItem(2))?.code).toBe("use.full");
    join("carol", there, { health: 5, inventory: stacks([0, "stone", 5]) });
    expect(answer(3, useItem(3))?.code).toBe("use.nothing");
  });
});

describe("death (#146)", () => {
  const inventory = stacks(
    [0, "stoneAxe", 1],
    [7, "wood", 20],
    [8, "wood", 100],
    [30, "wiredFrame", 3],
  );
  const suit = { item: "heatSuit", count: 1 };

  function die(name: Name = "bob", record: Partial<PlayerRecord> = {}): void {
    join(name, above(16), { inventory, suit, ...record });
    land(SESSIONS[name], 16);
  }

  it("leaves the 32 other slots in a crate; hotbar and suit stay", () => {
    die();
    expect(health(2)).toMatchObject({
      health: 0,
      cause: "fall",
      dead: { respawnMs: RESPAWN_MS, crate: true },
    });
    const [crate] = crates();
    expect(runtime.entities.contentsOf(crate.entityId)?.slots).toEqual([
      { item: "wood", count: 100 },
      { item: "wiredFrame", count: 3 },
    ]);
    expect(crate.cell).toEqual({
      x: Math.floor(there.x / M),
      y: Math.floor(there.y / M),
      z: Math.floor(there.z / M),
    });
    expect(view(2).slots).toEqual([
      { slot: 0, item: "stoneAxe", count: 1 },
      { slot: 7, item: "wood", count: 20 },
      { slot: 40, item: "heatSuit", count: 1 },
    ]);
    // on the player's own map
    expect(messages(2, "MapMarkers").at(-1)?.crates).toEqual([
      {
        entityId: crate.entityId,
        x: crate.cell.x * M + M / 2,
        z: crate.cell.z * M + M / 2,
      },
    ]);
  });

  it("without anything beyond the hotbar leaves no crate", () => {
    die("bob", { inventory: stacks([0, "stoneAxe", 1]) });
    expect(health(2).dead).toEqual({ respawnMs: RESPAWN_MS, crate: false });
    expect(crates()).toEqual([]);
  });

  it("keeps everything with the world setting, which may change (#149)", () => {
    runtime.updateWorld({ itemsOnDeath: "keepEverything" });
    die();
    expect(health(2).dead?.crate).toBe(false);
    expect(crates()).toEqual([]);
    expect(view(2).slots).toHaveLength(5);
    start({}, { ...world, itemsOnDeath: "keepEverything" });
    die("carol");
    expect(crates()).toEqual([]);
  });

  it("brings the player back to the spawn after 5 s with full health", () => {
    die();
    wait(RESPAWN_MS - TICK_MS);
    expect(messages(2, "PositionCorrection")).toEqual([]);
    expect(health(2).health).toBe(0);
    wait(TICK_MS);
    expect(messages(2, "PositionCorrection").at(-1)).toMatchObject({
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
    });
    expect(health(2)).toMatchObject({ health: 100, cause: null, dead: null });
    // moves on from there
    clock += 100;
    moveTo(2, { x: spawn.x, y: spawn.y, z: spawn.z });
    expect(messages(2, "PositionCorrection")).toHaveLength(1);
  });

  it("a dead player does nothing, and others do not see them", () => {
    die();
    join("alice", there);
    const [rx, rz] = [
      Math.floor(there.x / M / 64),
      Math.floor(there.z / M / 64),
    ];
    runtime.subscribe(1, { type: "SubscribeRegions", regions: [{ rx, rz }] });
    const codes = [
      ask((requestId) =>
        runtime.inventory(2, {
          type: "Inventory",
          requestId,
          op: "drop",
          slot: 0,
        }),
      ),
      ask((requestId) =>
        runtime.gather(2, {
          type: "Gather",
          requestId,
          op: "pickUp",
          target: "stone:0:0:0",
        }),
      ),
      ask((requestId) =>
        runtime.craft(2, {
          type: "Craft",
          requestId,
          recipe: "stoneAxe",
          count: 1,
        }),
      ),
      ask((requestId) => {
        const op: BuildOp = { op: "remove", entityId: 1 };
        runtime.build(2, { type: "Build", requestId, ...op });
      }),
      ask((requestId) =>
        runtime.container(2, {
          type: "Container",
          requestId,
          op: "takeAll",
          entityId: 1,
        }),
      ),
      ask((requestId) =>
        runtime.returnToSpawn(2, { type: "ReturnToSpawn", requestId }),
      ),
      useItem(2),
    ].map((requestId) => answer(2, requestId)?.code);
    expect(codes).toEqual(codes.map(() => "player.dead"));
    wait(200);
    expect(messages(1, "PlayerStates").at(-1)?.entries).toEqual([]);
    // moves sent before the client knew are dropped
    moveTo(2, above(1));
    expect(messages(2, "PositionCorrection")).toEqual([]);
  });

  it("ends what the player was doing", () => {
    // standing still in a hazard zone, waiting for the way back (#210)
    join("bob", there, { health: 1, inventory: stacks([0, "salve", 1]) });
    const [rx, rz] = [there.x, there.z].map((v) => Math.floor(v / M / 64));
    runtime.subscribe(2, { type: "SubscribeRegions", regions: [{ rx, rz }] });
    const chest = runtime.placeEntity({
      kind: "woodenChest",
      cell: {
        x: Math.floor(there.x / M) + 2,
        y: Math.floor(there.y / M),
        z: Math.floor(there.z / M),
      },
      rotation: 0,
      teamId: messages(2, "Welcome")[0].teamId,
      builder: "bob",
    });
    const entityId = chest?.entityId ?? 0;
    ask((requestId) =>
      runtime.container(2, {
        type: "Container",
        requestId,
        op: "open",
        entityId,
      }),
    );
    expect(messages(2, "ContainerView").at(-1)?.open).toBe(true);
    const using = useItem(2);
    const returning = ask((requestId) =>
      runtime.returnToSpawn(2, { type: "ReturnToSpawn", requestId }),
    );
    hazard("heat");
    wait(500);
    expect(health(2)).toMatchObject({ health: 0, cause: "heat" });
    expect(answer(2, using)?.code).toBe("use.stopped");
    expect(answer(2, returning)?.code).toBe("player.dead");
    expect(messages(2, "ContainerView").at(-1)?.open).toBe(false);
    wait(2000);
    expect(health(2).health).toBe(0);
    expect(view(2).slots).toEqual([{ slot: 0, item: "salve", count: 1 }]);
  });

  it("leaving while dead ends at the spawn on the next visit", () => {
    die();
    const record = runtime.leave(2);
    expect(record?.health).toBe(0);
    sent = [];
    runtime.join(
      2,
      { userId: "bob", displayName: "Bob", platformAdmin: false },
      record,
    );
    expect(messages(2, "Welcome")[0]).toMatchObject({ x: spawn.x, z: spawn.z });
    expect(health(2)).toMatchObject({ health: 100, dead: null });
    // still marked
    expect(messages(2, "MapMarkers").at(-1)?.crates).toHaveLength(1);
  });

  it("does not put the player into what was built on the spawn", () => {
    const physics = new PhysicsWorld(terrain, 64);
    const [x, y, z] = [spawn.x, spawn.y, spawn.z].map((v) => Math.floor(v / M));
    runtime.placeEntity({
      kind: "foundation",
      cell: { x: x - 2, y, z: z - 2 },
      rotation: 0,
      teamId: 9,
      builder: "carol",
    });
    runtime.entities.set.attach(physics);
    die();
    wait(RESPAWN_MS);
    const at = messages(2, "PositionCorrection").at(-1) as Pose;
    expect(bodyBlocked(physics, spawn.x, spawn.y, spawn.z, HEIGHT)).toBe(true);
    expect(bodyBlocked(physics, at.x, at.y, at.z, HEIGHT)).toBe(false);
  });
});

describe("the death crate (#146, #248)", () => {
  const wood = stacks([8, "wood", 100]);

  // Bob and Carol share a team; Bob dies and is back at the crate
  function crateOfBob(): number {
    const member = (userId: string, role: "owner" | "member") => ({
      userId,
      role,
      joinedAt: CREATED_AT,
    });
    const teams: TeamRecord[] = [
      {
        worldId: "w1",
        teamId: 5,
        name: "Bob & Carol",
        solo: false,
        members: [member("carol", "owner"), member("bob", "member")],
      },
    ];
    start({ teams });
    join("bob", above(16), { inventory: wood });
    land(2, 16);
    const record = runtime.leave(2);
    join("bob", there, { ...record, ...there, health: 100 });
    return crates()[0].entityId;
  }

  it("goes to a member of its team, and then off the map", () => {
    const crate = crateOfBob();
    join("carol");
    expect(messages(3, "MapMarkers").at(-1)?.crates).toBeUndefined();
    expect(takeAll(3, crate)).toBe("ok");
    expect(view(3).slots).toEqual([{ slot: 0, item: "wood", count: 100 }]);
    expect(crates()).toEqual([]);
    expect(messages(2, "MapMarkers").at(-1)?.crates).toBeUndefined();
  });

  it("goes to its player after they left the team", () => {
    const crate = crateOfBob();
    clock += 1000;
    ask((requestId) =>
      runtime.team(2, { type: "Team", requestId, op: "leave", confirm: true }),
    );
    expect(crates()[0].teamId).toBe(5);
    expect(takeAll(2, crate)).toBe("ok");
    expect(view(2).slots).toEqual([{ slot: 0, item: "wood", count: 100 }]);
  });

  it("is closed to other teams, but not to the world's owner (#24)", () => {
    const crate = crateOfBob();
    join("teacher");
    expect(takeAll(4, crate)).toBe("container.readOnly");
    join("alice");
    expect(takeAll(1, crate)).toBe("ok");
  });

  it("survives a reload with its items", () => {
    const crate = crateOfBob();
    const record = runtime.entities.record(crate);
    expect(record).not.toBeNull();
    start({ entities: record ? [record] : [] });
    expect(runtime.entities.contentsOf(crate)?.slots).toEqual([
      { item: "wood", count: 100 },
    ]);
    join("bob");
    expect(messages(2, "MapMarkers").at(-1)?.crates).toHaveLength(1);
  });
});
