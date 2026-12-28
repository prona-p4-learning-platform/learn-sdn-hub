import {
  type InventoryOp,
  type Message,
  Tag,
  type TeamOp,
  createTerrain,
  decodeMessage,
  encodeMessage,
} from "@learn-sdn-hub/automata-core";

import { MemoryStore } from "../../../src/store/MemoryStore";
import type { BanRecord } from "../../../src/store/Store";
import type { PlayerRecord } from "../../../src/store/players";
import type { FromWorker } from "../../../src/worker/messages";
import { WorldWorker } from "../../../src/worker/worldWorker";
import { worldRecord } from "../../fixtures";

// a world worker in the test's thread: players start where they left
// (#204), records are written on leave and unload (#175), and in-world
// frames reach the runtime

const alice = { userId: "alice", displayName: "Alice", platformAdmin: false };
const world = worldRecord("w1", "alice");
const terrain = createTerrain(world.settings, world.generatorVersion);
const M = 256;

// the ground near the spawn
function groundAt(dx: number, dz: number) {
  const x = terrain.spawn.x + Math.round(dx * M);
  const z = terrain.spawn.z + Math.round(dz * M);
  const y = terrain.findGround(x, terrain.spawn.y + 8 * M, z);
  if (y === null) throw new Error("no ground");
  return { x, y, z };
}

const stored = (at: { x: number; y: number; z: number }): PlayerRecord => ({
  worldId: "w1",
  userId: "alice",
  ...at,
  yaw: 99,
  updatedAt: new Date("2026-12-03T12:00:00Z"),
});

// resolves the store's reads and writes only when the test says so
class SlowStore extends MemoryStore {
  readonly reads: (() => void)[] = [];
  readonly writes: (() => void)[] = [];

  override async getPlayer(worldId: string, userId: string) {
    await new Promise<void>((resolve) => this.reads.push(resolve));
    return super.getPlayer(worldId, userId);
  }

  override async putPlayer(player: PlayerRecord) {
    await new Promise<void>((resolve) => this.writes.push(resolve));
    return super.putPlayer(player);
  }
}

let posted: FromWorker[];
let worker: WorldWorker;

function messages(sessionId: number): Message[] {
  return posted.flatMap((p) =>
    p.op === "send" && p.sessionIds.includes(sessionId)
      ? [decodeMessage(p.frame)]
      : [],
  );
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

async function waitFor(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i++) await settle();
  if (!done()) throw new Error("timed out");
}

async function loaded(
  store: MemoryStore,
  options: { devCommands?: boolean } = {},
): Promise<void> {
  posted = [];
  worker = new WorldWorker(
    { postMessage: (m) => posted.push(m) },
    store,
    options,
  );
  if ((await store.getWorld("w1")) === null) await store.insertWorld(world);
  worker.handle({ op: "load", worldId: "w1" });
  await waitFor(() => posted.some((p) => p.op === "loaded"));
}

afterEach(() => worker.stop());

describe("world worker", () => {
  it("welcomes a returning player where they left (#204)", async () => {
    const store = new MemoryStore();
    const there = groundAt(5, -3);
    await store.putPlayer(stored(there));
    await loaded(store);
    worker.handle({ op: "join", worldId: "w1", sessionId: 1, player: alice });
    await waitFor(() => messages(1).length > 0);

    expect(messages(1)[0]).toEqual(
      expect.objectContaining({ type: "Welcome", ...there, yaw: 99 }),
    );
  });

  it("drops a join whose session left while the record was read", async () => {
    const store = new SlowStore();
    await loaded(store);
    worker.handle({ op: "join", worldId: "w1", sessionId: 1, player: alice });
    await waitFor(() => store.reads.length === 1);
    worker.handle({ op: "leave", worldId: "w1", sessionId: 1 });
    store.reads[0]();
    for (let i = 0; i < 10; i++) await settle();

    expect(messages(1)).toEqual([]);
    expect(store.writes).toEqual([]); // nobody joined, nothing to write
  });

  it("writes the record on leave, and a quick re-entry waits for it", async () => {
    const store = new SlowStore();
    await loaded(store);
    worker.handle({ op: "join", worldId: "w1", sessionId: 1, player: alice });
    await waitFor(() => store.reads.length === 1);
    store.reads[0]();
    await waitFor(() => messages(1).length > 0);

    const step = groundAt(0.4, 0);
    worker.handle({
      op: "frame",
      worldId: "w1",
      sessionId: 1,
      frame: encodeMessage({
        type: "Move",
        seq: 1,
        correction: 0,
        flags: 0,
        ...step,
        yaw: 7,
      }),
    });
    worker.handle({ op: "leave", worldId: "w1", sessionId: 1 });
    worker.handle({ op: "join", worldId: "w1", sessionId: 2, player: alice });
    await waitFor(() => store.writes.length === 1);
    for (let i = 0; i < 10; i++) await settle();
    expect(store.reads).toHaveLength(1); // the read waits for the write

    store.writes[0]();
    await waitFor(() => store.reads.length === 2);
    store.reads[1]();
    await waitFor(() => messages(2).length > 0);
    expect(messages(2)[0]).toEqual(
      expect.objectContaining({ type: "Welcome", ...step, yaw: 7 }),
    );
  });

  it("writes everyone's record on unload (#175)", async () => {
    const store = new MemoryStore();
    await loaded(store);
    worker.handle({ op: "join", worldId: "w1", sessionId: 1, player: alice });
    await waitFor(() => messages(1).length > 0);
    worker.handle({ op: "unload", worldId: "w1" });
    await waitFor(() => posted.some((p) => p.op === "unloaded"));

    expect(await store.getPlayer("w1", "alice")).toEqual(
      expect.objectContaining({ ...terrain.spawn }),
    );
  });

  it("hands ReturnToSpawn to the runtime and refuses server messages", async () => {
    const store = new MemoryStore();
    await loaded(store);
    worker.handle({ op: "join", worldId: "w1", sessionId: 1, player: alice });
    await waitFor(() => messages(1).length > 0);
    const frame = (message: Parameters<typeof encodeMessage>[0]) =>
      worker.handle({
        op: "frame",
        worldId: "w1",
        sessionId: 1,
        frame: encodeMessage(message),
      });

    frame({ type: "ReturnToSpawn", requestId: 4 });
    frame({ type: "ReturnToSpawn", requestId: 5 });
    expect(messages(1)).toContainEqual({
      type: "Result",
      requestId: 4,
      code: "move.cancelled",
    });

    frame({ type: "PlayerLeft", playerId: 1 });
    expect(posted).toContainEqual({
      op: "malformed",
      worldId: "w1",
      sessionId: 1,
    });
  });

  it("hands map markers to the runtime and stores them on leave (Task 7a)", async () => {
    const store = new MemoryStore();
    await loaded(store);
    worker.handle({ op: "join", worldId: "w1", sessionId: 1, player: alice });
    await waitFor(() => messages(1).length > 0);
    const frame = (message: Parameters<typeof encodeMessage>[0]) =>
      worker.handle({
        op: "frame",
        worldId: "w1",
        sessionId: 1,
        frame: encodeMessage(message),
      });

    frame({ type: "AddMapMarker", requestId: 1, x: 256, z: 0, label: "A" });
    frame({ type: "AddMapMarker", requestId: 2, x: 512, z: 0, label: "B" });
    frame({ type: "RemoveMapMarker", requestId: 3, markerId: 1 });
    expect(messages(1)).toContainEqual({
      type: "Result",
      requestId: 3,
      code: "ok",
    });

    worker.handle({ op: "leave", worldId: "w1", sessionId: 1 });
    await worker.settled();
    const record = await store.getPlayer("w1", "alice");
    expect(record?.markers).toEqual([{ id: 2, x: 512, z: 0, label: "B" }]);
    expect(record?.explored?.length).toBeGreaterThan(4);
  });

  describe("Stage 3 Task 1", () => {
    const teacher = {
      userId: "t",
      displayName: "Teacher",
      platformAdmin: true,
    };
    const inventory = (requestId: number, op: InventoryOp) =>
      encodeMessage({ type: "Inventory", requestId, ...op });

    async function joined(sessionId: number, player: typeof alice) {
      worker.handle({ op: "join", worldId: "w1", sessionId, player });
      await waitFor(() =>
        messages(sessionId).some((m) => m.type === "InventoryView"),
      );
    }

    function send(sessionId: number, frame: Uint8Array): void {
      worker.handle({ op: "frame", worldId: "w1", sessionId, frame });
    }

    it("stores a new solo team and the player's team on unload, and reads them back", async () => {
      const store = new MemoryStore();
      await loaded(store);
      await joined(1, alice);
      worker.handle({ op: "unload", worldId: "w1" });
      await waitFor(() => posted.some((p) => p.op === "unloaded"));

      const [team] = await store.teamsOfWorld("w1");
      expect(team).toEqual(
        expect.objectContaining({ teamId: 1, name: "Alice", solo: true }),
      );
      expect((await store.getPlayer("w1", "alice"))?.teamId).toBe(1);

      worker.stop();
      await loaded(store);
      await joined(2, { ...alice, displayName: "Renamed" });
      expect(messages(2)[0]).toEqual(expect.objectContaining({ teamId: 1 }));
      expect(await store.teamsOfWorld("w1")).toHaveLength(1);
    });

    it("refuses give without the development flag", async () => {
      await loaded(new MemoryStore());
      await joined(1, teacher);
      send(1, inventory(1, { op: "give", item: "wood", count: 5 }));
      expect(messages(1)).toContainEqual({
        type: "Result",
        requestId: 1,
        code: "permission.denied",
      });
    });

    it("gives platform admins items with the flag and stores them on leave", async () => {
      const store = new MemoryStore();
      await loaded(store, { devCommands: true });
      await joined(1, teacher);
      expect(messages(1)[0]).toEqual(
        expect.objectContaining({ type: "Welcome", devCommands: true }),
      );
      send(1, inventory(1, { op: "give", item: "stoneBrick", count: 30 }));
      expect(messages(1)).toContainEqual({
        type: "Result",
        requestId: 1,
        code: "ok",
        data: { added: 30 },
      });

      worker.handle({ op: "leave", worldId: "w1", sessionId: 1 });
      await worker.settled();
      expect((await store.getPlayer("w1", "t"))?.inventory).toEqual([
        { slot: 0, item: "stoneBrick", count: 30 },
      ]);
    });

    it("hands Gather and Craft to the runtime (Task 3)", async () => {
      await loaded(new MemoryStore());
      await joined(1, alice);
      send(1, encodeMessage({ type: "Gather", requestId: 7, op: "stop" }));
      send(
        1,
        encodeMessage({
          type: "Craft",
          requestId: 8,
          recipe: "stoneAxe",
          count: 1,
        }),
      );
      expect(messages(1)).toContainEqual({
        type: "Result",
        requestId: 7,
        code: "ok",
      });
      expect(messages(1)).toContainEqual({
        type: "Result",
        requestId: 8,
        code: "craft.inputs",
      });
      expect(messages(1)).toContainEqual(
        expect.objectContaining({ type: "Unlocks", tier: 1 }),
      );
    });

    it("hands Team to the runtime, and a ban to the running world (Task 7)", async () => {
      const store = new MemoryStore();
      await loaded(store);
      await joined(1, alice);
      await joined(2, teacher);
      const views = (sessionId: number) =>
        messages(sessionId).filter((m) => m.type === "TeamView");
      const [mine] = views(1);
      const [theirs] = views(2);
      const team = (sessionId: number, requestId: number, op: TeamOp) =>
        send(sessionId, encodeMessage({ type: "Team", requestId, ...op }));
      team(1, 5, { op: "invite", playerId: theirs.members[0].playerId ?? 0 });
      team(2, 6, { op: "accept", teamId: mine.teamId, confirm: true });
      expect(views(1).at(-1)?.members).toHaveLength(2);

      const bans: BanRecord[] = [
        {
          userId: "t",
          memberId: "m-t",
          role: "player",
          bannedAt: new Date(Date.now() + 1000),
        },
      ];
      worker.handle({
        op: "update",
        worldId: "w1",
        updateId: 1,
        changes: { bans },
      });
      await waitFor(() => posted.some((p) => p.op === "updated"));
      expect(views(1).at(-1)?.members).toHaveLength(1);
      expect((await store.getWorld("w1"))?.bans).toEqual(bans);
    });

    it("hands Player to the runtime (Task 8)", async () => {
      await loaded(new MemoryStore());
      await joined(1, alice);
      send(1, encodeMessage({ type: "Player", requestId: 9, op: "useItem" }));
      expect(messages(1)).toContainEqual({
        type: "Result",
        requestId: 9,
        code: "use.nothing",
      });
    });

    it("hands Chat to the runtime, and a mute to the running world (Task 9)", async () => {
      const store = new MemoryStore();
      await loaded(store);
      await joined(1, alice);
      const say = (requestId: number) =>
        send(
          1,
          encodeMessage({
            type: "Chat",
            requestId,
            op: "say",
            channel: "world",
            text: "Hallo",
          }),
        );
      const code = (requestId: number) =>
        messages(1).flatMap((m) =>
          m.type === "Result" && m.requestId === requestId ? [m.code] : [],
        );
      say(9);
      expect(code(9)).toEqual(["ok"]);
      expect(messages(1)).toContainEqual({
        type: "ChatMessage",
        channel: "world",
        from: "Alice",
        text: "Hallo",
        agoMs: 0,
      });

      const mutes = [{ userId: "alice", mutedAt: new Date() }];
      worker.handle({
        op: "update",
        worldId: "w1",
        updateId: 1,
        changes: { mutes },
      });
      await waitFor(() => posted.some((p) => p.op === "updated"));
      say(10);
      expect(code(10)).toEqual(["chat.muted"]);
      expect((await store.getWorld("w1"))?.mutes).toEqual(mutes);
    });

    it("reports an inventory request for a slot that does not exist as malformed", async () => {
      await loaded(new MemoryStore());
      await joined(1, alice);
      const json = new TextEncoder().encode(
        JSON.stringify({ requestId: 1, op: "move", from: 0, to: 41 }),
      );
      const frame = new Uint8Array(1 + json.length);
      frame[0] = Tag.Inventory;
      frame.set(json, 1);
      send(1, frame);
      expect(posted).toContainEqual({
        op: "malformed",
        worldId: "w1",
        sessionId: 1,
      });
    });
  });
});
