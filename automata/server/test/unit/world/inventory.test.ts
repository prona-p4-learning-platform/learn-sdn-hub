import {
  type InventoryOp,
  type InventoryView,
  type Message,
  createTerrain,
  decodeMessage,
  regionsWithin,
} from "@learn-sdn-hub/automata-core";

import type {
  PlayerRecord,
  TeamProgressRecord,
  TeamRecord,
} from "../../../src/store/Store";
import { BATCH_DELAY_MS } from "../../../src/world/Batch";
import {
  type RuntimeOptions,
  WorldRuntime,
} from "../../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../../fixtures";

// Stage 3 Task 1 in a loaded world: solo teams (#29), the inventory and
// its requests, the development give command (#227), obtained items (#74)
// and the batched writes (at most 2 s after a change)

interface Sent {
  to: number[];
  message: Message;
}

const alice = { userId: "alice", displayName: "Alice", platformAdmin: false };
const bob = { userId: "bob", displayName: "Bob", platformAdmin: false };
const teacher = { userId: "t", displayName: "Teacher", platformAdmin: true };
const world = worldRecord("w1", "alice");
const NOW = CREATED_AT.getTime() + 60 * 60_000;

let sent: Sent[];
let clock: number;
let savedPlayers: PlayerRecord[];
let savedTeams: TeamRecord[];
let savedProgress: TeamProgressRecord[];
let runtime: WorldRuntime;

function start(options: RuntimeOptions = {}): void {
  runtime?.stop();
  runtime = new WorldRuntime(
    world,
    (sessionIds, frame) =>
      sent.push({ to: [...sessionIds], message: decodeMessage(frame) }),
    () => clock,
    (record) => savedPlayers.push(record),
    {
      saveTeam: (team) => savedTeams.push(team),
      saveProgress: (progress) => savedProgress.push(progress),
      ...options,
    },
  );
}

function messages<T extends Message["type"]>(
  sessionId: number,
  type: T,
): Extract<Message, { type: T }>[] {
  return sent
    .filter((s) => s.to.includes(sessionId) && s.message.type === type)
    .map((s) => s.message as Extract<Message, { type: T }>);
}

function lastView(sessionId: number): InventoryView {
  const views = messages(sessionId, "InventoryView");
  return views[views.length - 1];
}

let nextRequestId = 1;

function request(sessionId: number, op: InventoryOp): number {
  const requestId = nextRequestId++;
  runtime.inventory(sessionId, { type: "Inventory", requestId, ...op });
  return requestId;
}

function answer(sessionId: number, requestId: number) {
  return messages(sessionId, "Result").find((r) => r.requestId === requestId);
}

function stored(extra: Partial<PlayerRecord>): PlayerRecord {
  return {
    worldId: "w1",
    userId: "alice",
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    updatedAt: new Date(NOW),
    ...extra,
  };
}

// flushes the batch: one step 2 s after the change
function afterBatch(): void {
  clock += BATCH_DELAY_MS;
  runtime.step();
}

beforeEach(() => {
  sent = [];
  clock = NOW;
  savedPlayers = [];
  savedTeams = [];
  savedProgress = [];
  start();
});

afterEach(() => runtime.stop());

describe("teams on joining (#29)", () => {
  it("creates a solo team named after the display name on a first visit", () => {
    runtime.join(1, alice, null);
    const [welcome] = messages(1, "Welcome");
    expect(welcome).toEqual(
      expect.objectContaining({ teamId: 1, devCommands: false }),
    );

    expect(savedTeams).toEqual([]); // batched
    afterBatch();
    expect(savedTeams).toEqual([
      {
        worldId: "w1",
        teamId: 1,
        name: "Alice",
        solo: true,
        members: [
          {
            userId: "alice",
            role: "owner",
            joinedAt: new Date(NOW),
            name: "Alice",
          },
        ],
      },
    ]);
  });

  it("keeps a player in their stored team", () => {
    const team: TeamRecord = {
      worldId: "w1",
      teamId: 4,
      name: "Die Schmiede",
      solo: false,
      members: [{ userId: "alice", role: "member", joinedAt: CREATED_AT }],
    };
    start({ teams: [team] });
    runtime.join(1, alice, stored({ teamId: 4 }));
    runtime.join(2, teacher, null);
    expect(messages(1, "Welcome")[0].teamId).toBe(4);
    // 5 is alice's solo team, which waits for her (Task 7)
    expect(messages(2, "Welcome")[0].teamId).toBe(6);
    afterBatch();
    expect(savedTeams.map((t) => t.teamId).sort()).toEqual([4, 5, 6]);
    expect(savedTeams.find((t) => t.teamId === 4)?.members).toEqual([
      { ...team.members[0], name: "Alice" },
    ]);
  });
});

describe("the inventory", () => {
  it("is sent right after Welcome, empty on a first visit", () => {
    runtime.join(1, alice, null);
    const types = sent.map((s) => s.message.type);
    expect(types.slice(0, 2)).toEqual(["Welcome", "InventoryView"]);
    expect(lastView(1)).toEqual({
      type: "InventoryView",
      selected: 0,
      slots: [],
    });
  });

  it("comes back from the stored record, with the hotbar selection", () => {
    runtime.join(
      1,
      alice,
      stored({
        inventory: [
          { slot: 0, item: "stonePickaxe", count: 1 },
          { slot: 12, item: "wood", count: 64 },
        ],
        suit: { item: "heatSuit", count: 1 },
        hotbar: 3,
      }),
    );
    expect(lastView(1)).toEqual({
      type: "InventoryView",
      selected: 3,
      slots: [
        { slot: 0, item: "stonePickaxe", count: 1 },
        { slot: 12, item: "wood", count: 64 },
        { slot: 40, item: "heatSuit", count: 1 },
      ],
    });
  });

  it("drops stacks it cannot read, and keeps the rest", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    runtime.join(
      1,
      alice,
      stored({
        inventory: [
          { slot: 0, item: "unobtainium", count: 1 },
          { slot: 50, item: "wood", count: 1 },
          { slot: 1, item: "wood", count: 150 },
          { slot: 2, item: "wood", count: 5 },
          { slot: 2, item: "stone", count: 5 },
        ],
        suit: { item: "wood", count: 1 },
        hotbar: 12,
      }),
    );
    expect(lastView(1)).toEqual({
      type: "InventoryView",
      selected: 0,
      slots: [{ slot: 2, item: "wood", count: 5 }],
    });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("moves and splits stacks and sends the new view", () => {
    runtime.join(
      1,
      alice,
      stored({ inventory: [{ slot: 0, item: "wood", count: 40 }] }),
    );
    const moved = request(1, { op: "move", from: 0, to: 9 });
    expect(answer(1, moved)).toEqual({
      type: "Result",
      requestId: moved,
      code: "ok",
    });
    expect(lastView(1).slots).toEqual([{ slot: 9, item: "wood", count: 40 }]);

    const split = request(1, { op: "split", from: 9, to: 3, count: 15 });
    expect(answer(1, split)?.code).toBe("ok");
    expect(lastView(1).slots).toEqual([
      { slot: 3, item: "wood", count: 15 },
      { slot: 9, item: "wood", count: 25 },
    ]);
  });

  it("answers what is wrong with a move and sends no view", () => {
    runtime.join(
      1,
      alice,
      stored({
        inventory: [
          { slot: 0, item: "wood", count: 40 },
          { slot: 1, item: "stone", count: 3 },
        ],
      }),
    );
    const views = messages(1, "InventoryView").length;
    const codes = [
      request(1, { op: "move", from: 5, to: 6 }),
      request(1, { op: "split", from: 0, to: 6, count: 41 }),
      request(1, { op: "split", from: 0, to: 1, count: 2 }),
      request(1, { op: "move", from: 0, to: 40 }),
    ].map((id) => answer(1, id)?.code);
    expect(codes).toEqual([
      "inventory.empty",
      "inventory.count",
      "inventory.occupied",
      "inventory.suitOnly",
    ]);
    expect(messages(1, "InventoryView")).toHaveLength(views);
  });

  it("selects the hotbar slot without sending a view, and keeps it", () => {
    runtime.join(1, alice, null);
    const views = messages(1, "InventoryView").length;
    const id = request(1, { op: "select", slot: 6 });
    expect(answer(1, id)?.code).toBe("ok");
    expect(messages(1, "InventoryView")).toHaveLength(views);
    expect(runtime.leave(1)?.hotbar).toBe(6);
  });

  it("shows the others what a player has in hand (#256)", () => {
    runtime.join(1, alice, null);
    const { spawn } = createTerrain(world.settings, world.generatorVersion);
    runtime.subscribe(1, {
      type: "SubscribeRegions",
      regions: regionsWithin(spawn.x / 256, spawn.z / 256, 64).map(
        ([rx, rz]) => ({ rx, rz }),
      ),
    });
    runtime.join(
      2,
      bob,
      stored({
        userId: "bob",
        ...spawn,
        hotbar: 1,
        inventory: [
          { slot: 0, item: "stoneAxe", count: 1 },
          { slot: 1, item: "wood", count: 3 },
        ],
      }),
    );
    const held = () => {
      runtime.step();
      runtime.step();
      return messages(1, "PlayerStates")
        .at(-1)
        ?.entries.map((e) => e.held);
    };
    expect(held()).toEqual(["wood"]);
    request(2, { op: "select", slot: 0 });
    expect(held()).toEqual(["stoneAxe"]);
    request(2, { op: "select", slot: 5 });
    expect(held()).toEqual([null]);
  });

  it("ignores requests of sessions that are not in the world", () => {
    request(9, { op: "select", slot: 1 });
    expect(sent).toEqual([]);
  });
});

describe("give (#227)", () => {
  it("is refused without the development flag, also for platform admins", () => {
    runtime.join(1, teacher, null);
    expect(messages(1, "Welcome")[0].devCommands).toBe(false);
    const id = request(1, { op: "give", item: "wood", count: 10 });
    expect(answer(1, id)?.code).toBe("permission.denied");
    expect(lastView(1).slots).toEqual([]);
  });

  it("is refused for players who are not platform admins", () => {
    start({ devCommands: true });
    runtime.join(1, alice, null);
    expect(messages(1, "Welcome")[0].devCommands).toBe(false);
    const id = request(1, { op: "give", item: "wood", count: 10 });
    expect(answer(1, id)?.code).toBe("permission.denied");
  });

  it("gives platform admins items with the flag, counted as obtained (#74)", () => {
    start({ devCommands: true });
    runtime.join(1, teacher, null);
    expect(messages(1, "Welcome")[0].devCommands).toBe(true);
    const id = request(1, { op: "give", item: "copperSheet", count: 250 });
    expect(answer(1, id)).toEqual({
      type: "Result",
      requestId: id,
      code: "ok",
      data: { added: 250 },
    });
    expect(lastView(1).slots).toEqual([
      { slot: 0, item: "copperSheet", count: 100 },
      { slot: 1, item: "copperSheet", count: 100 },
      { slot: 2, item: "copperSheet", count: 50 },
    ]);
    afterBatch();
    expect(savedProgress).toEqual([
      { worldId: "w1", teamId: 1, obtained: ["copperSheet"] },
    ]);
  });

  it("gives what fits, and answers inventory.full when nothing does", () => {
    start({ devCommands: true });
    runtime.join(1, teacher, null);
    const first = request(1, { op: "give", item: "stone", count: 4000 });
    expect(answer(1, first)?.data).toEqual({ added: 4000 });
    const second = request(1, { op: "give", item: "wood", count: 1 });
    expect(answer(1, second)).toEqual({
      type: "Result",
      requestId: second,
      code: "inventory.full",
    });
  });
});

describe("obtained items and writes", () => {
  it("records what a returning player holds as obtained by their team (#74)", () => {
    runtime.join(
      1,
      alice,
      stored({ inventory: [{ slot: 0, item: "resin", count: 2 }] }),
    );
    afterBatch();
    expect(savedProgress).toEqual([
      { worldId: "w1", teamId: 1, obtained: ["resin"] },
    ]);
  });

  it("writes the player's record within 2 s of an inventory change", () => {
    runtime.join(
      1,
      alice,
      stored({ inventory: [{ slot: 0, item: "wood", count: 40 }] }),
    );
    afterBatch(); // the join's own writes
    savedPlayers = [];

    request(1, { op: "move", from: 0, to: 7 });
    clock += BATCH_DELAY_MS - 1;
    runtime.step();
    expect(savedPlayers).toEqual([]);
    clock += 1;
    runtime.step();
    expect(savedPlayers).toHaveLength(1);
    expect(savedPlayers[0]).toEqual(
      expect.objectContaining({
        teamId: 1,
        inventory: [{ slot: 7, item: "wood", count: 40 }],
        suit: null,
        hotbar: 0,
        health: 100,
      }),
    );
  });

  it("gives everything in the record on leave, and drops the pending write", () => {
    runtime.join(1, alice, null);
    request(1, { op: "select", slot: 2 });
    const record = runtime.leave(1);
    expect(record).toEqual(
      expect.objectContaining({
        teamId: 1,
        inventory: [],
        suit: null,
        hotbar: 2,
        health: 100,
      }),
    );
    savedPlayers = [];
    afterBatch();
    expect(savedPlayers).toEqual([]);
    // the team created on joining is still written
    expect(savedTeams.map((t) => t.teamId)).toEqual([1]);
  });

  it("writes pending teams and progress at once on flush (unload)", () => {
    runtime.join(1, alice, null);
    runtime.flush();
    expect(savedTeams).toHaveLength(1);
  });
});
