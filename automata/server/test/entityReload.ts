import {
  type EntityConfig,
  type Message,
  type RegionSnapshot,
  type TeamView,
  createTerrain,
  decodeMessage,
  encodeMessage,
  regionKey,
} from "@learn-sdn-hub/automata-core";

import type { Store } from "../src/store/Store";
import type { FromWorker } from "../src/worker/messages";
import { WorldWorker } from "../src/worker/worldWorker";
import { worldRecord } from "./fixtures";

// Stage 3 Task 2: a world's entities and harvested objects survive an
// unload and a reload, with the same occupancy; run with the memory store
// (unit tests) and MongoDB (integration tests). makeStore gives an empty
// store; the world id keeps runs apart in a shared database.

const teacher = { userId: "t", displayName: "Teacher", platformAdmin: true };

export function describeEntityReload(
  makeStore: () => Promise<Store>,
  worldId: string,
): void {
  const world = worldRecord(worldId, "t");
  const terrain = createTerrain(world.settings, world.generatorVersion);
  const sx = Math.floor(terrain.spawn.x / 256);
  const sy = Math.floor(terrain.spawn.y / 256);
  const sz = Math.floor(terrain.spawn.z / 256);
  const home = { rx: Math.floor(sx / 64), rz: Math.floor(sz / 64) };
  const harvested = `tree:${home.rx}:${home.rz}:0`;

  let store: Store;
  let posted: FromWorker[];
  let worker: WorldWorker;

  beforeEach(async () => {
    store = await makeStore();
  });

  afterEach(async () => {
    worker.stop();
    await store.close();
  });

  const settle = () => new Promise((resolve) => setImmediate(resolve));

  async function waitFor(done: () => boolean): Promise<void> {
    for (let i = 0; i < 2_000 && !done(); i++) await settle();
    if (!done()) throw new Error("timed out");
  }

  function messages(sessionId = 1): Message[] {
    return posted.flatMap((p) =>
      p.op === "send" && p.sessionIds.includes(sessionId)
        ? [decodeMessage(p.frame)]
        : [],
    );
  }

  function frame(message: Message, sessionId = 1): void {
    worker.handle({
      op: "frame",
      worldId,
      sessionId,
      frame: encodeMessage(message),
    });
  }

  // loads the world into a new worker and enters it as a platform admin
  async function enter(): Promise<void> {
    posted = [];
    worker = new WorldWorker({ postMessage: (m) => posted.push(m) }, store, {
      devCommands: true,
    });
    worker.handle({ op: "load", worldId });
    await waitFor(() => posted.some((p) => p.op === "loaded"));
    worker.handle({ op: "join", worldId, sessionId: 1, player: teacher });
    await waitFor(() => messages().some((m) => m.type === "Welcome"));
  }

  async function snapshot(): Promise<RegionSnapshot> {
    frame({ type: "SubscribeRegions", regions: [home] });
    await waitFor(() => messages().some((m) => m.type === "RegionSnapshot"));
    return messages().find(
      (m): m is RegionSnapshot => m.type === "RegionSnapshot",
    ) as RegionSnapshot;
  }

  async function unload(): Promise<void> {
    worker.handle({ op: "unload", worldId });
    await waitFor(() => posted.some((p) => p.op === "unloaded"));
  }

  it("keeps entities, harvested objects and occupancy across a reload", async () => {
    await store.insertWorld(world);
    await store.putWorldObject({
      worldId,
      objectId: harvested,
      region: regionKey(home.rx, home.rz),
      state: "harvested",
      changedAt: world.createdAt,
    });
    await enter();
    const place = (requestId: number, x: number, kind = "furnace" as const) =>
      frame({
        type: "Build",
        requestId,
        op: "devPlace",
        kind,
        x: sx + x,
        y: sy,
        z: sz,
        rotation: 1,
      });
    place(1, 0);
    place(2, 4);
    place(3, 8);
    frame({
      type: "Build",
      requestId: 4,
      op: "devPlace",
      kind: "woodenSupport",
      x: sx + 12,
      y: sy,
      z: sz,
      rotation: 0,
      height: 6,
    });
    frame({ type: "Build", requestId: 5, op: "devRemove", entityId: 2 });
    // a dismantle crate (Task 4): the kind appended to the catalogue's
    frame({
      type: "Build",
      requestId: 8,
      op: "devPlace",
      kind: "dismantleCrate",
      x: sx + 14,
      y: sy,
      z: sz,
      rotation: 0,
    });
    await waitFor(
      () => messages().filter((m) => m.type === "Result").length === 6,
    );
    const before = await snapshot();
    expect(before.entities.map((e) => e.entityId)).toEqual([1, 3, 4, 5]);
    expect(before.entities.at(-1)?.kind).toBe("dismantleCrate");
    expect(before.harvested).toEqual([harvested]);
    await unload();

    await enter();
    const after = await snapshot();
    expect(after).toEqual(before);
    // the same cells are taken, the removed one's are free, and ids go on
    place(6, 1);
    place(7, 4);
    await waitFor(
      () => messages().filter((m) => m.type === "Result").length === 2,
    );
    expect(messages().flatMap((m) => (m.type === "Result" ? [m] : []))).toEqual(
      [
        { type: "Result", requestId: 6, code: "build.occupied" },
        { type: "Result", requestId: 7, code: "ok", data: { entityId: 6 } },
      ],
    );
    await unload();
    expect(
      (await store.entitiesOfWorld(worldId)).map((e) => e.entityId).sort(),
    ).toEqual([1, 3, 4, 5, 6]);
  }, 30_000);

  it("keeps belts as they were cut, and leaves out what is none (Task 5)", async () => {
    await store.insertWorld(world);
    const belt = (entityId: number, x: number, config: EntityConfig) =>
      store.putEntity({
        worldId,
        entityId,
        region: regionKey(home.rx, home.rz),
        kind: "beltT1",
        x: sx + x,
        y: sy,
        z: sz,
        rotation: 0,
        height: 1,
        teamId: 1,
        builder: "t",
        config,
        placedAt: world.createdAt,
      });
    const cut = { length: 9, rise: -4, from: 2, to: 7 };
    await belt(1, 0, cut);
    await belt(2, 4, { length: 9, rise: 5 }); // too steep
    jest.spyOn(console, "warn").mockImplementation(() => {});

    await enter();
    const before = await snapshot();
    expect(before.entities).toMatchObject([{ entityId: 1, config: cut }]);
    frame({
      type: "Build",
      requestId: 1,
      op: "remove",
      entityId: 1,
      metre: 2,
    });
    await waitFor(() => messages().some((m) => m.type === "Result"));
    await unload();

    await enter();
    expect((await snapshot()).entities).toMatchObject([
      { entityId: 1, config: { ...cut, from: 3 } },
    ]);
    // the unreadable record stays in the store, for a later catalogue
    expect(await store.entitiesOfWorld(worldId)).toHaveLength(2);
  }, 30_000);

  it("keeps a shared team, and what disbanding it moved (Task 7)", async () => {
    await store.insertWorld(world);
    const bob = { userId: "b", displayName: "Bob", platformAdmin: true };
    const enterBoth = async () => {
      await enter();
      worker.handle({ op: "join", worldId, sessionId: 2, player: bob });
      await waitFor(() => messages(2).some((m) => m.type === "TeamView"));
    };
    const team = (sessionId = 1): TeamView =>
      messages(sessionId)
        .filter((m): m is TeamView => m.type === "TeamView")
        .at(-1) as TeamView;
    const teamsOf = async () => {
      const stored = await store.entitiesOfWorld(worldId);
      return stored
        .sort((a, b) => a.entityId - b.entityId)
        .map((e) => e.teamId);
    };

    await enterBoth();
    const { playerId = 0 } = team(2).members[0];
    const shared = team().teamId;
    const place = (sessionId: number, x: number) =>
      frame(
        {
          type: "Build",
          requestId: 10 + sessionId,
          op: "devPlace",
          kind: "furnace",
          x: sx + x,
          y: sy,
          z: sz,
          rotation: 0,
        },
        sessionId,
      );
    frame({ type: "Team", requestId: 1, op: "invite", playerId });
    frame(
      {
        type: "Team",
        requestId: 2,
        op: "accept",
        teamId: shared,
        confirm: true,
      },
      2,
    );
    place(1, 0);
    place(2, 4);
    frame({ type: "Team", requestId: 3, op: "rename", name: "Hütte" });
    await waitFor(() => team(2).name === "Hütte");
    await unload();
    expect(await teamsOf()).toEqual([shared, shared]);

    await enterBoth();
    expect(team(2)).toMatchObject({
      teamId: shared,
      name: "Hütte",
      solo: false,
      members: [
        { name: "Teacher", role: "owner" },
        { name: "Bob", role: "member" },
      ],
    });
    frame({ type: "Team", requestId: 4, op: "leave", confirm: true });
    await waitFor(() => team().solo && team(2).solo);
    const solos = [team().teamId, team(2).teamId];
    await unload();
    expect(await teamsOf()).toEqual(solos);

    await enterBoth();
    expect([team().teamId, team(2).teamId]).toEqual(solos);
    await unload();
  }, 30_000);

  it("keeps a death crate, and who left while dead is back at the spawn (Task 8)", async () => {
    await store.insertWorld(world);
    const { spawn } = terrain;
    const x = spawn.x + 12 * 256;
    const ground = terrain.findGround(x, spawn.y + 8 * 256, spawn.z) as number;
    await store.putPlayer({
      worldId,
      userId: "t",
      x,
      y: ground + 8 * 256,
      z: spawn.z,
      yaw: 0,
      inventory: [
        { slot: 0, item: "stoneAxe", count: 1 },
        { slot: 8, item: "wood", count: 70 },
      ],
      health: 10,
      updatedAt: world.createdAt,
    });
    const last = <T extends Message["type"]>(type: T) =>
      messages()
        .filter((m): m is Extract<Message, { type: T }> => m.type === type)
        .at(-1);

    await enter();
    expect(last("Health")).toMatchObject({ health: 10 });
    for (const [seq, height] of [6, 3, 0].entries()) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      frame({
        type: "Move",
        seq,
        correction: 0,
        flags: 0,
        x,
        y: ground + height * 256,
        z: spawn.z,
        yaw: 0,
      });
    }
    expect(last("Health")).toMatchObject({ health: 0, dead: { crate: true } });
    await unload();
    expect((await store.getPlayer(worldId, "t"))?.health).toBe(0);

    await enter();
    expect(last("Welcome")).toMatchObject({ x: spawn.x, z: spawn.z });
    expect(last("Health")).toMatchObject({ health: 100, dead: null });
    expect(last("InventoryView")?.slots).toHaveLength(1);
    const [crate] = last("MapMarkers")?.crates ?? [];
    frame({
      type: "Container",
      requestId: 1,
      op: "open",
      entityId: crate.entityId,
    });
    await waitFor(() => last("Result") !== undefined);
    // it lies out of reach of the spawn, with what the player had
    expect(last("Result")?.code).toBe("container.reach");
    expect(await store.entitiesOfWorld(worldId)).toMatchObject([
      { kind: "deathCrate", slots: [{ item: "wood", count: 70 }] },
    ]);
    await unload();
  }, 30_000);

  it("keeps chests, piles and growing saplings (Task 6)", async () => {
    await store.insertWorld(world);
    const planted = (entityId: number, x: number, minutesAgo: number) =>
      store.putEntity({
        worldId,
        entityId,
        region: regionKey(home.rx, home.rz),
        kind: "plantedTree",
        x: sx + x,
        y: sy,
        z: sz,
        rotation: 0,
        height: 4,
        teamId: 1,
        builder: "t",
        config: { biome: 1, rise: 0 },
        placedAt: new Date(Date.now() - minutesAgo * 60_000),
      });
    await planted(1, 5, 11);
    await planted(2, 6, 2);

    await enter();
    const chest = { x: sx + 2, y: sy, z: sz, rotation: 0 as const };
    const requests: Parameters<typeof encodeMessage>[0][] = [
      { type: "Inventory", requestId: 1, op: "give", item: "wood", count: 30 },
      {
        type: "Build",
        requestId: 2,
        op: "devPlace",
        kind: "woodenChest",
        ...chest,
      },
      {
        type: "Container",
        requestId: 3,
        op: "put",
        entityId: 3,
        from: 0,
        to: 7,
        count: 20,
      },
      { type: "Inventory", requestId: 4, op: "drop", slot: 0 },
    ];
    for (const request of requests) frame(request);
    const results = () =>
      messages().flatMap((m) => (m.type === "Result" ? [m.code] : []));
    await waitFor(() => results().length === requests.length);
    expect(results()).toEqual(["ok", "ok", "ok", "ok"]);
    const before = await snapshot();
    expect(before.entities).toMatchObject([
      { kind: "plantedTree", config: { biome: 1, grown: true } },
      { kind: "plantedTree", config: { biome: 1 } },
      { kind: "woodenChest", config: {} },
      { kind: "groundPile", config: { items: ["wood"] } },
    ]);
    await unload();

    await enter();
    expect(await snapshot()).toEqual(before);
    for (const entityId of [3, 4]) {
      frame({ type: "Container", requestId: entityId, op: "open", entityId });
    }
    const views = () =>
      messages().flatMap((m) => (m.type === "ContainerView" ? [m] : []));
    await waitFor(() => views().length === 2);
    expect(views().map(({ entityId, slots }) => [entityId, slots])).toEqual([
      [3, [{ slot: 7, item: "wood", count: 20 }]],
      [4, [{ slot: 0, item: "wood", count: 10 }]],
    ]);
  }, 30_000);
}
