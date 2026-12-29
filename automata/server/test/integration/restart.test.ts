import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import {
  AUTOMATA_PROTOCOL_VERSION,
  type BuildingId,
  type ContainerView,
  type DragRequest,
  type Entity,
  EntitySet,
  type GridCell,
  HEIGHT,
  INTERACT_REACH,
  type Message,
  ObjectKind,
  PhysicsWorld,
  type Point,
  type RegionCoords,
  type WorldObject,
  bodyBlocked,
  createTerrain,
  encodeMessage,
  eyeOf,
  groundLevel,
  groundUnder,
  objectTarget,
  placementVerdict,
  planDrag,
  plantVerdict,
  withinReach,
} from "@learn-sdn-hub/automata-core";
import { MongoClient } from "mongodb";
import WebSocket from "ws";

import { MongoStore } from "../../src/store/MongoStore";
import type { StoredSlot } from "../../src/store/Store";
import { BATCH_DELAY_MS } from "../../src/world/Batch";
import { member, worldRecord } from "../fixtures";
import { Peer, delay } from "../unit/helpers/sockets";

// Stage 3 Task 11: a world survives a restart of the world server. The
// server runs as its own process, as in production, against the MongoDB
// that @shelf/jest-mongodb starts, and the players act through the protocol
// only. Two players in their own teams build, harvest, fill a chest, drop a
// pile, plant a sapling, get hurt and die; after a stop with SIGTERM
// everything is in place, and after a kill all but the last 2 s (Batch).

const TOKEN = "restart-test";
const WORLD = "mongo-restart";
const M = 256; // position units per metre

const world = worldRecord(WORLD, "t", {
  members: [member("t", "owner"), member("b")],
});
const terrain = createTerrain(world.settings, world.generatorVersion);
const physics = new PhysicsWorld(terrain, 64);
const { spawn: start } = terrain;

type MessageOf<T extends Message["type"]> = Extract<Message, { type: T }>;
// a request as the test writes it: ask() adds the id
type Asked<T> = T extends { requestId: number } ? Omit<T, "requestId"> : never;

let db: MongoClient;
let store: MongoStore;
let server: ChildProcess | undefined;
let port: number;

beforeAll(async () => {
  db = await MongoClient.connect(process.env.MONGO_URL ?? "");
  store = await MongoStore.connect(process.env.MONGO_URL ?? "");
});

beforeEach(async () => {
  await store.removeWorld(WORLD);
  await store.insertWorld(world);
  await store.putProfile({ userId: "t", displayName: "Teacher" });
  await store.putProfile({ userId: "b", displayName: "Bob" });
});

afterEach(() => {
  server?.kill("SIGKILL");
});

afterAll(async () => {
  await store.close();
  await db.close();
});

async function until<T>(
  read: () => T | undefined,
  what: string,
  timeoutMs = 30_000, // a slow CI runner compiles the server first
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await delay(5);
  }
}

async function freePort(): Promise<number> {
  const probe = http.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port: free } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");
  return free;
}

async function startServer(): Promise<void> {
  port = await freePort();
  const started = spawn(
    process.execPath,
    ["--require", "ts-node/register/transpile-only", "src/main.ts"],
    {
      cwd: join(__dirname, "../.."),
      env: {
        ...process.env,
        AUTOMATA_INTERNAL_TOKEN: TOKEN,
        AUTOMATA_PORT: String(port),
        AUTOMATA_WORKERS: "1",
        MONGODB_URL: process.env.MONGO_URL,
      },
    },
  );
  server = started;
  let output = "";
  started.stdout.on("data", (data) => (output += String(data)));
  started.stderr.on("data", (data) => (output += String(data)));
  await until(() => {
    if (started.exitCode !== null) throw new Error(`it stopped: ${output}`);
    return output.includes("world server on port") || undefined;
  }, "the world server's start");
}

async function stopServer(signal: "SIGTERM" | "SIGKILL"): Promise<void> {
  const stopping = server as ChildProcess;
  server = undefined;
  stopping.kill(signal);
  await once(stopping, "exit");
  expect(stopping.exitCode).toBe(signal === "SIGTERM" ? 0 : null);
}

// one player's connection, as the backend's proxy makes it
class Client {
  private nextRequestId = 1;
  private seq = 0;

  private constructor(private readonly peer: Peer) {}

  static async enter(userId: string, role: string | null): Promise<Client> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/internal/session`);
    const client = new Client(new Peer(socket));
    await once(socket, "open");
    const user = { id: userId, username: userId, role };
    client.peer.send(JSON.stringify({ token: TOKEN, user }));
    client.send({
      type: "Hello",
      protocolVersion: AUTOMATA_PROTOCOL_VERSION,
    });
    expect(await client.ask({ type: "EnterWorld", worldId: WORLD })).toBe("ok");
    await until(() => client.last("MapMarkers"), "the world");
    return client;
  }

  send(message: Message): void {
    this.peer.send(encodeMessage(message));
  }

  all<T extends Message["type"]>(type: T): MessageOf<T>[] {
    return this.peer
      .messages()
      .filter((m): m is MessageOf<T> => m.type === type);
  }

  last<T extends Message["type"]>(type: T): MessageOf<T> | undefined {
    return this.all(type).at(-1);
  }

  // the answer's code
  async ask(request: Asked<Message>): Promise<string> {
    const requestId = this.nextRequestId++;
    this.send({ ...request, requestId });
    const { code } = await until(
      () => this.all("Result").find((r) => r.requestId === requestId),
      `the answer to ${JSON.stringify(request)}`,
    );
    return code;
  }

  // falls onto the ground, at a pace the movement check accepts
  async fall(ground: Point, metres: number): Promise<void> {
    for (let left = metres - 2; left >= 0; left -= 2) {
      await delay(60);
      this.send({
        type: "Move",
        seq: ++this.seq,
        correction: 0,
        flags: 0,
        ...ground,
        y: ground.y + left * M,
        yaw: 0,
      });
    }
    await until(
      () => this.all("Health").find(({ cause }) => cause === "fall"),
      "the landing",
    );
  }

  subscribe(regions: RegionCoords[]): void {
    this.send({ type: "SubscribeRegions", regions });
  }

  // the subscribed regions as their snapshots showed them
  async snapshot(): Promise<{ entities: Entity[]; harvested: string[] }> {
    const parts = await until(() => {
      const snapshots = this.all("RegionSnapshot");
      const whole = snapshots.filter((s) => s.part === s.parts - 1);
      return whole.length === around.length ? snapshots : undefined;
    }, "the snapshots");
    return {
      entities: parts
        .flatMap((s) => s.entities)
        .sort((a, b) => a.entityId - b.entityId),
      harvested: parts.flatMap((s) => s.harvested).sort(),
    };
  }

  // what stands there now, from the snapshots and what came after
  known(): EntitySet {
    const set = new EntitySet();
    for (const { entities } of this.all("RegionSnapshot")) {
      for (const entity of entities) set.add(entity);
    }
    for (const { entity } of this.all("EntityAdded")) set.add(entity);
    return set;
  }

  async open(entityId: number): Promise<ContainerView> {
    const seen = this.all("ContainerView").length;
    expect(await this.ask({ type: "Container", op: "open", entityId })).toBe(
      "ok",
    );
    return until(
      () => this.all("ContainerView").slice(seen).at(-1),
      "the container",
    );
  }
}

// --- the place ---------------------------------------------------------------

// the generation regions around the spawn: everything happens in them
const home: RegionCoords = {
  rx: terrain.regionOf(Math.floor(start.x / M)),
  rz: terrain.regionOf(Math.floor(start.z / M)),
};
const around: RegionCoords[] = [-1, 0, 1].flatMap((dx) =>
  [-1, 0, 1].map((dz) => ({ rx: home.rx + dx, rz: home.rz + dz })),
);

// where a body stands free, on the ground, at (x, z) in 1/256 m
function standing(x: number, z: number): Point | null {
  const surface = terrain.surfaceHeightQ(Math.floor(x / M), Math.floor(z / M));
  const y = terrain.findGround(x, Math.floor(surface / M) + 4 * M, z);
  if (y === null || bodyBlocked(physics, x, y, z, HEIGHT)) return null;
  return { x, y, z };
}

const eyeAt = ({ x, y, z }: Point): Point => eyeOf(x, y, z, false);

// a loose stone near the spawn and a free spot 2 m beside it
function besideStone(): { stone: WorldObject; spot: Point } {
  const far = (o: WorldObject) =>
    Math.hypot(o.x - start.x / M, o.z - start.z / M);
  const stones = around
    .flatMap(({ rx, rz }) => terrain.objectsIn(rx, rz))
    .filter((o) => o.kind === ObjectKind.stone)
    .sort((a, b) => far(a) - far(b));
  for (const stone of stones) {
    const target = objectTarget(stone);
    const spot = standing(target.x + 2 * M, target.z);
    if (spot && withinReach(eyeAt(spot), target, INTERACT_REACH - 16)) {
      return { stone, spot };
    }
  }
  throw new Error("no loose stone near the spawn");
}

// the cells from near to far around a spot, on its ground
function* cellsAround({ x, z }: Point, from: number): Generator<GridCell> {
  const px = Math.floor(x / M);
  const pz = Math.floor(z / M);
  for (let r = from; r <= 14; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const ground = groundUnder(terrain, px + dx, pz + dz, 1, 1);
        yield { x: px + dx, y: groundLevel(ground.min), z: pz + dz };
      }
    }
  }
}

function siteFor(kind: BuildingId, spot: Point, set: EntitySet, from: number) {
  const context = {
    world: terrain,
    entities: set,
    eye: eyeAt(spot),
    bodies: [{ ...spot, crouched: false }],
  };
  for (const cell of cellsAround(spot, from)) {
    const verdict = placementVerdict({ kind, cell, rotation: 0 }, context);
    if (verdict.ok && verdict.collected.length === 0) return verdict.cell;
  }
  throw new Error(`no site for ${kind}`);
}

function beltSite(spot: Point, set: EntitySet, teamId: number): DragRequest {
  for (const from of cellsAround(spot, 6)) {
    const to = { ...from, x: from.x + 6 };
    const request: DragRequest = { kind: "beltT1", from, to, first: "x" };
    const plan = planDrag(request, {
      world: terrain,
      entities: set,
      eye: eyeAt(spot),
      bodies: [{ ...spot, crouched: false }],
      teamId,
    });
    if (plan.ok && plan.collected.length === 0) return request;
  }
  throw new Error("no site for a belt");
}

function plantSite(spot: Point, set: EntitySet): { x: number; z: number } {
  for (const { x, z } of cellsAround(spot, 2)) {
    const verdict = plantVerdict(x, z, {
      world: terrain,
      entities: set,
      eye: eyeAt(spot),
    });
    if (verdict.ok && verdict.collected.length === 0) return { x, z };
  }
  throw new Error("no site for a sapling");
}

async function seedPlayer(
  userId: string,
  at: Point,
  health: number,
  held: [number, string, number][],
): Promise<void> {
  const inventory: StoredSlot[] = held.map(([slot, item, count]) => ({
    slot,
    item,
    count,
  }));
  await store.putPlayer({
    worldId: WORLD,
    userId,
    ...at,
    yaw: 0,
    inventory,
    health,
    updatedAt: world.createdAt,
  });
}

// --- the tests ---------------------------------------------------------------

it("finds everything in place after a restart", async () => {
  const { stone, spot } = besideStone();
  const above = { ...spot, y: spot.y + 8 * M };
  await seedPlayer("t", above, 100, [
    [0, "stoneAxe", 1],
    [1, "sapling", 3],
    [8, "wood", 60],
    [9, "stoneBrick", 20],
    [10, "copperSheet", 30],
    [11, "stone", 12],
  ]);
  const bobs = standing(start.x + 12 * M, start.z) as Point;
  await seedPlayer("b", { ...bobs, y: bobs.y + 8 * M }, 10, [
    [0, "stoneAxe", 1],
    [8, "wood", 70],
  ]);

  await startServer();
  let teacher = await Client.enter("t", null);
  let bob = await Client.enter("b", null);
  teacher.subscribe(around);
  await teacher.snapshot();
  const { teamId = 0 } = teacher.last("Welcome") ?? {};
  expect(bob.last("Welcome")?.teamId).not.toBe(teamId);

  // hurt by a fall of 8 m: 30 HP; Bob had 10 left and dies
  await teacher.fall(spot, 8);
  expect(teacher.last("Health")).toMatchObject({ health: 70, dead: null });
  await bob.fall(bobs, 8);
  expect(bob.last("Health")).toMatchObject({
    health: 0,
    dead: { crate: true },
  });

  // harvest and build
  const pickUp = { type: "Gather", op: "pickUp", target: stone.id } as const;
  expect(await teacher.ask(pickUp)).toBe("ok");
  const chestAt = siteFor("woodenChest", spot, teacher.known(), 2);
  const placeChest = {
    type: "Build",
    op: "place",
    kind: "woodenChest",
    ...chestAt,
    rotation: 0,
  } as const;
  expect(await teacher.ask(placeChest)).toBe("ok");
  const floorAt = siteFor("foundation", spot, teacher.known(), 5);
  const placeFloor = {
    type: "Build",
    op: "place",
    kind: "foundation",
    ...floorAt,
    rotation: 0,
  } as const;
  expect(await teacher.ask(placeFloor)).toBe("ok");
  const belt = beltSite(spot, teacher.known(), teamId);
  expect(await teacher.ask({ type: "Build", op: "drag", ...belt })).toBe("ok");
  const sapling = plantSite(spot, teacher.known());
  const plant = { type: "Build", op: "plant", ...sapling } as const;
  expect(await teacher.ask(plant)).toBe("ok");

  // the chest, closed to others, and a pile
  const idOf = (kind: BuildingId) =>
    [...teacher.known().values()].find((e) => e.kind === kind)
      ?.entityId as number;
  const chest = idOf("woodenChest");
  const container = { type: "Container", entityId: chest } as const;
  expect(
    await teacher.ask({ ...container, op: "put", from: 11, to: 4, count: 10 }),
  ).toBe("ok");
  expect(
    await teacher.ask({ ...container, op: "setAccess", access: "private" }),
  ).toBe("ok");
  expect(
    await teacher.ask({ type: "Inventory", op: "drop", slot: 8, count: 5 }),
  ).toBe("ok");
  const pile = idOf("groundPile");

  // Bob's snapshots, asked for only now, show how it all stands
  bob.subscribe(around);
  const before = await bob.snapshot();
  expect(before.harvested).toEqual([stone.id]);
  expect(before.entities.map((e) => e.kind).sort()).toEqual(
    [
      "beltT1",
      "deathCrate",
      "foundation",
      "groundPile",
      "plantedTree",
      "woodenChest",
      "woodenSupport",
      "woodenSupport",
    ].sort(),
  );
  const inventory = teacher.last("InventoryView");
  const chestView = await teacher.open(chest);
  expect(chestView).toMatchObject({
    access: "private",
    owner: "Teacher",
    slots: [{ slot: 4, item: "stone", count: 10 }],
  });
  const pileView = await teacher.open(pile);
  expect(pileView.slots).toEqual([{ slot: 0, item: "wood", count: 5 }]);
  const bobsInventory = bob.last("InventoryView");
  const crates = bob.last("MapMarkers")?.crates;
  expect(crates).toHaveLength(1);

  await stopServer("SIGTERM");
  const stored = await store.entitiesOfWorld(WORLD);
  expect(stored).toHaveLength(before.entities.length);

  await startServer();
  teacher = await Client.enter("t", null);
  bob = await Client.enter("b", null);

  // where they stood, what they hold and how they are; Bob is back at the
  // spawn with full health (#246)
  expect(teacher.last("Welcome")).toMatchObject({ ...spot, teamId });
  expect(teacher.last("InventoryView")).toEqual(inventory);
  expect(teacher.last("Health")).toMatchObject({ dead: null });
  const { health = 0 } = teacher.last("Health") ?? {};
  expect(health).toBeGreaterThanOrEqual(70);
  expect(health).toBeLessThan(80); // 0.5 HP/s from 10 s after the fall on
  expect(bob.last("Welcome")).toMatchObject({ x: start.x, z: start.z });
  expect(bob.last("Health")).toMatchObject({ health: 100, dead: null });
  expect(bob.last("InventoryView")).toEqual(bobsInventory);
  expect(bob.last("MapMarkers")?.crates).toEqual(crates);

  // the world, and what its containers hold
  for (const player of [teacher, bob]) {
    player.subscribe(around);
    expect(await player.snapshot()).toEqual(before);
  }
  expect(await teacher.open(chest)).toEqual(chestView);
  expect(await teacher.open(pile)).toEqual(pileView);
  expect(await bob.ask({ ...container, op: "open" })).toBe("container.private");
  expect(stored.find((e) => e.kind === "deathCrate")).toMatchObject({
    builder: "b",
    slots: [{ item: "wood", count: 70 }],
  });

  // the cells are taken and the stone stays gone; new ids go on
  expect(await teacher.ask(placeChest)).toBe("build.occupied");
  expect(await teacher.ask(placeFloor)).toBe("build.occupied");
  expect(await teacher.ask(plant)).toBe("build.occupied");
  expect(await teacher.ask(pickUp)).toBe("gather.notFound");
  const next = siteFor("woodenChest", spot, teacher.known(), 2);
  expect(await teacher.ask({ ...placeChest, ...next })).toBe("ok");
  const last = Math.max(...before.entities.map((e) => e.entityId));
  expect(teacher.last("EntityAdded")?.entity.entityId).toBe(last + 1);
  await stopServer("SIGTERM");
}, 120_000);

it("keeps what is older than the batch when the server is killed", async () => {
  const { stone, spot } = besideStone();
  await seedPlayer("t", spot, 100, [[8, "wood", 60]]);
  await startServer();
  let teacher = await Client.enter("t", null);
  teacher.subscribe(around);
  await teacher.snapshot();
  const cell = siteFor("woodenChest", spot, teacher.known(), 2);
  expect(
    await teacher.ask({ type: "Gather", op: "pickUp", target: stone.id }),
  ).toBe("ok");
  expect(
    await teacher.ask({
      type: "Build",
      op: "place",
      kind: "woodenChest",
      ...cell,
      rotation: 0,
    }),
  ).toBe("ok");
  const [chest] = teacher.known().values();
  const { entityId } = chest;
  expect(
    await teacher.ask({
      type: "Container",
      op: "put",
      entityId,
      from: 8,
      to: 0,
      count: 20,
    }),
  ).toBe("ok");
  const inventory = teacher.last("InventoryView");
  await delay(BATCH_DELAY_MS + 500);
  await stopServer("SIGKILL");

  await startServer();
  teacher = await Client.enter("t", null);
  expect(teacher.last("InventoryView")).toEqual(inventory);
  teacher.subscribe(around);
  expect(await teacher.snapshot()).toEqual({
    entities: [chest],
    harvested: [stone.id],
  });
  expect((await teacher.open(entityId)).slots).toEqual([
    { slot: 0, item: "wood", count: 20 },
  ]);
  await stopServer("SIGTERM");
}, 120_000);
