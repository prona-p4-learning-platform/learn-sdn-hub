import {
  type ChatChannel,
  type ChatMessage,
  type ChatOp,
  HEIGHT,
  type Message,
  PhysicsWorld,
  type ReasonCode,
  bodyBlocked,
  createTerrain,
  decodeMessage,
} from "@learn-sdn-hub/automata-core";

import type { TeamRecord } from "../../../src/store/Store";
import {
  type RuntimeWorld,
  TICK_MS,
  WorldRuntime,
} from "../../../src/world/WorldRuntime";
import { CREATED_AT, worldRecord } from "../../fixtures";

// Stage 3 Task 9 in a loaded world: the two channels, who reads them and the
// last 100 messages (#107, #251), mutes (#250), the owner's switch, rates,
// pings, and platform admins going to a player (#228). Alice owns the world
// and is in a team with Bob; Carol is alone; the teacher is a platform admin.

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

const SESSIONS = { alice: 1, bob: 2, carol: 3, teacher: 4 } as const;
type Name = keyof typeof SESSIONS;
const display = (name: Name) => name[0].toUpperCase() + name.slice(1);

// fresh for each test, since the runtime keeps and changes it
const smiths = (): TeamRecord => ({
  worldId: "w1",
  teamId: 7,
  name: "Die Schmiede",
  solo: false,
  members: (["alice", "bob"] as const).map((userId, i) => ({
    userId,
    role: i === 0 ? "owner" : "member",
    joinedAt: CREATED_AT,
    name: display(userId),
  })),
});

let sent: { to: number[]; message: Message }[];
let clock: number;
let runtime: WorldRuntime;

function start(overrides: Partial<RuntimeWorld> = {}) {
  runtime?.stop();
  sent = [];
  runtime = new WorldRuntime(
    { ...world, ...overrides },
    (to, frame) => sent.push({ to: [...to], message: decodeMessage(frame) }),
    () => clock,
    () => {},
    { teams: [smiths()] },
  );
}

beforeEach(() => {
  clock = NOW;
  start();
});

afterEach(() => runtime.stop());

function join(name: Name, at: Pose = spawn): number {
  runtime.join(
    SESSIONS[name],
    {
      userId: name,
      displayName: display(name),
      platformAdmin: name === "teacher",
    },
    {
      worldId: "w1",
      userId: name,
      ...at,
      yaw: 0,
      updatedAt: new Date(clock),
    },
  );
  return SESSIONS[name];
}

const everyone = () => (Object.keys(SESSIONS) as Name[]).map((n) => join(n));

function messages<T extends Message["type"]>(sessionId: number, type: T) {
  return sent
    .filter((s) => s.to.includes(sessionId) && s.message.type === type)
    .map((s) => s.message as Extract<Message, { type: T }>);
}

let nextRequestId = 1;

function answer(
  name: Name,
  send: (requestId: number) => void,
): ReasonCode | undefined {
  const requestId = nextRequestId++;
  send(requestId);
  return messages(SESSIONS[name], "Result").find(
    (r) => r.requestId === requestId,
  )?.code;
}

const chat = (name: Name, op: ChatOp) =>
  answer(name, (requestId) =>
    runtime.chat(SESSIONS[name], { type: "Chat", requestId, ...op }),
  );
const say = (name: Name, channel: ChatChannel, text: string) =>
  chat(name, { op: "say", channel, text });

const playerId = (name: Name): number =>
  messages(SESSIONS[name], "Welcome").at(-1)?.playerId as number;

const lines = (name: Name): string[] =>
  messages(SESSIONS[name], "ChatMessage").map(
    (m) => `${m.channel} ${m.from}: ${m.text}`,
  );

describe("the channels (#107)", () => {
  beforeEach(everyone);

  it("the team's reaches the team only, the sender too", () => {
    expect(say("bob", "team", "Kupfer ist alle")).toBe("ok");
    expect(lines("alice")).toEqual(["team Bob: Kupfer ist alle"]);
    expect(lines("bob")).toEqual(["team Bob: Kupfer ist alle"]);
    // nobody else's, not even a platform admin's (#251)
    expect(lines("carol")).toEqual([]);
    expect(lines("teacher")).toEqual([]);
  });

  it("the world's reaches everyone, with the display name only", () => {
    expect(say("carol", "world", "Hallo")).toBe("ok");
    for (const name of Object.keys(SESSIONS) as Name[]) {
      expect(messages(SESSIONS[name], "ChatMessage")).toEqual([
        {
          type: "ChatMessage",
          channel: "world",
          from: "Carol",
          text: "Hallo",
          agoMs: 0,
        } satisfies ChatMessage,
      ]);
    }
  });

  it("a solo team's is the player's own", () => {
    expect(say("carol", "team", "Notiz")).toBe("ok");
    expect(lines("carol")).toEqual(["team Carol: Notiz"]);
    expect(lines("alice")).toEqual([]);
  });

  it("dead players write too", () => {
    jest.spyOn(runtime.terrain, "hazardZone").mockReturnValue("heat");
    for (let t = 0; t < 20_000; t += TICK_MS) {
      clock += TICK_MS;
      runtime.step();
    }
    expect(messages(3, "Health").at(-1)?.dead).not.toBeNull();
    expect(say("carol", "world", "Aua")).toBe("ok");
    jest.restoreAllMocks();
  });
});

describe("the last 100 messages (#251)", () => {
  // past the rate limit
  const later = (name: Name, channel: ChatChannel, text: string) => {
    clock += 1000;
    expect(say(name, channel, text)).toBe("ok");
  };

  it("show whoever enters the world chat and their own team's", () => {
    join("alice");
    join("carol");
    later("alice", "world", "eins");
    later("alice", "team", "zwei");
    later("carol", "team", "drei");
    clock += 5000;

    join("bob");
    expect(messages(2, "ChatMessage")).toMatchObject([
      { channel: "world", from: "Alice", text: "eins", agoMs: 7000 },
      { channel: "team", from: "Alice", text: "zwei", agoMs: 6000 },
    ]);
    // after Welcome, so the client is ready for them
    const types = sent
      .filter((s) => s.to.includes(2))
      .map((s) => s.message.type);
    expect(types.indexOf("Welcome")).toBeLessThan(types.indexOf("ChatMessage"));
    join("teacher");
    expect(lines("teacher")).toEqual(["world Alice: eins"]);
  });

  it("are 100 over both channels, the oldest go first", () => {
    join("alice");
    later("alice", "world", "zu alt");
    for (let i = 1; i <= 100; i++) {
      later("alice", i % 2 === 0 ? "team" : "world", `${i}`);
    }
    join("carol");
    expect(lines("carol")).toHaveLength(50);
    expect(lines("carol")[0]).toBe("world Alice: 1");
  });

  it("follow the team the player is in now", () => {
    join("alice");
    later("alice", "team", "intern");
    join("bob");
    expect(lines("bob")).toHaveLength(1);
    const me = messages(2, "TeamView").at(-1)?.you as number;
    clock += 1000;
    expect(
      answer("alice", (requestId) =>
        runtime.team(1, {
          type: "Team",
          requestId,
          op: "remove",
          memberId: me,
        }),
      ),
    ).toBe("ok");
    runtime.leave(2);
    sent = [];
    join("bob");
    expect(lines("bob")).toEqual([]);
    // nor does he read on
    clock += 1000;
    say("alice", "team", "weiter");
    expect(lines("bob")).toEqual([]);
  });
});

describe("the owner's switch (#107)", () => {
  beforeEach(everyone);

  it("closes the world chat for everyone, not the team's", () => {
    say("carol", "world", "vorher");
    runtime.updateWorld({ worldChat: false });
    expect(say("carol", "world", "Hallo")).toBe("chat.off");
    expect(say("alice", "world", "Hallo")).toBe("chat.off");
    expect(say("alice", "team", "Hallo")).toBe("ok");
    expect(lines("carol")).toEqual(["world Carol: vorher"]);

    // whoever enters now does not get the old ones either
    runtime.leave(3);
    sent = [];
    join("carol");
    expect(lines("carol")).toEqual([]);

    runtime.updateWorld({ worldChat: true });
    expect(say("carol", "world", "wieder da")).toBe("ok");
  });

  it("is part of the stored world, on by default", () => {
    start({ worldChat: false });
    join("carol");
    expect(say("carol", "world", "Hallo")).toBe("chat.off");
  });
});

describe("a mute (#250)", () => {
  const mutes = [{ userId: "bob", mutedAt: CREATED_AT }];

  it("covers both channels and pings, but not reading", () => {
    everyone();
    runtime.updateWorld({ mutes });
    expect(say("bob", "world", "Hallo")).toBe("chat.muted");
    expect(say("bob", "team", "Hallo")).toBe("chat.muted");
    expect(chat("bob", { op: "ping", x: 0, y: 0, z: 0 })).toBe("chat.muted");
    expect(sent.some((s) => s.message.type === "Ping")).toBe(false);
    say("alice", "team", "Ruhe jetzt");
    expect(lines("bob")).toEqual(["team Alice: Ruhe jetzt"]);

    runtime.updateWorld({ mutes: [] });
    expect(say("bob", "world", "Danke")).toBe("ok");
  });

  it("is there when the world loads, and stays with other changes", () => {
    start({ mutes });
    join("bob");
    expect(say("bob", "world", "Hallo")).toBe("chat.muted");
    runtime.updateWorld({ worldChat: true });
    expect(say("bob", "world", "Hallo")).toBe("chat.muted");
  });
});

describe("the rates (#107)", () => {
  beforeEach(everyone);

  it("allow 5 messages at once, then one a second", () => {
    for (let i = 0; i < 5; i++) expect(say("carol", "world", "a")).toBe("ok");
    expect(say("carol", "team", "a")).toBe("rate.limited");
    expect(lines("carol")).toHaveLength(5);
    expect(say("alice", "world", "a")).toBe("ok"); // everyone has their own
    clock += 1000;
    expect(say("carol", "world", "a")).toBe("ok");
    expect(say("carol", "world", "a")).toBe("rate.limited");
  });

  it("allow a ping every 2 s, apart from messages", () => {
    const ping: ChatOp = { op: "ping", x: 0, y: 0, z: 0 };
    expect(chat("carol", ping)).toBe("ok");
    expect(chat("carol", ping)).toBe("rate.limited");
    expect(say("carol", "world", "a")).toBe("ok");
    clock += 2000;
    expect(chat("carol", ping)).toBe("ok");
  });

  it("do not count towards the 10 actions (#52)", () => {
    for (let i = 0; i < 5; i++) say("carol", "world", "a");
    for (let i = 0; i < 10; i++) {
      expect(
        answer("carol", (requestId) =>
          runtime.playerAction(3, { type: "Player", requestId, op: "useItem" }),
        ),
      ).toBe("use.nothing");
    }
  });
});

describe("pings (#107)", () => {
  it("reach the team, whoever pinged too", () => {
    everyone();
    expect(chat("bob", { op: "ping", x: 256, y: -512, z: 1024 })).toBe("ok");
    const ping = {
      type: "Ping",
      playerId: playerId("bob"),
      x: 256,
      y: -512,
      z: 1024,
    };
    expect(messages(1, "Ping")).toEqual([ping]);
    expect(messages(2, "Ping")).toEqual([ping]);
    expect(messages(3, "Ping")).toEqual([]);
    expect(messages(4, "Ping")).toEqual([]);
  });
});

describe("going to a player (#228)", () => {
  const goTo = (name: Name, to: number) => {
    clock += 1000;
    return answer(name, (requestId) =>
      runtime.playerAction(SESSIONS[name], {
        type: "Player",
        requestId,
        op: "goTo",
        playerId: to,
      }),
    );
  };

  // a floor in one of the world's caves
  const inCave: Pose = (() => {
    const physics = new PhysicsWorld(terrain, 512);
    for (const cave of terrain.caves.planned) {
      for (const tunnel of cave.tunnels.slice(cave.entranceTunnels)) {
        const x = Math.round(tunnel.bx * M);
        const z = Math.round(tunnel.bz * M);
        const y = physics.groundBelow(
          x,
          Math.round(tunnel.by * M),
          z,
          M,
          8 * M,
        );
        if (y !== null && !bodyBlocked(physics, x, y, z, HEIGHT)) {
          return { x, y, z };
        }
      }
    }
    throw new Error("no cave floor");
  })();

  it("puts a platform admin beside a player in a cave, without a correction after it", () => {
    join("bob", inCave);
    join("teacher");
    expect(goTo("teacher", playerId("bob"))).toBe("ok");
    const [there, ...more] = messages(4, "PositionCorrection");
    expect(more).toEqual([]);
    const far = Math.hypot(
      there.x - inCave.x,
      there.y - inCave.y,
      there.z - inCave.z,
    );
    expect(far).toBeLessThanOrEqual(3 * M);

    // standing there and turning around is accepted
    for (let i = 1; i <= 20; i++) {
      clock += 50;
      runtime.move(4, {
        type: "Move",
        seq: i,
        correction: there.correction,
        flags: 0,
        x: there.x,
        y: there.y,
        z: there.z,
        yaw: i * 1000,
      });
    }
    expect(messages(4, "PositionCorrection")).toHaveLength(1);
    expect(messages(4, "Health").at(-1)?.health).toBe(100);
    // the stored pose is the new one
    expect(runtime.leave(4)).toMatchObject({ x: there.x, z: there.z });
  });

  it("is refused for everyone else, the world's owner too", () => {
    everyone();
    expect(goTo("alice", playerId("bob"))).toBe("permission.denied");
    expect(goTo("carol", playerId("bob"))).toBe("permission.denied");
    expect(messages(1, "PositionCorrection")).toEqual([]);
  });

  it("is refused without another player of that id", () => {
    everyone();
    expect(goTo("teacher", 99)).toBe("player.notFound");
    expect(goTo("teacher", playerId("teacher"))).toBe("player.notFound");
    const gone = playerId("bob");
    runtime.leave(2);
    expect(goTo("teacher", gone)).toBe("player.notFound");
  });

  it("is refused while there is no room", () => {
    join("bob", { ...spawn, y: spawn.y + 60 * M });
    join("teacher");
    expect(goTo("teacher", playerId("bob"))).toBe("player.noRoom");
    expect(messages(4, "PositionCorrection")).toEqual([]);
  });

  it("keeps a platform admin flying, and ends a return to the spawn", () => {
    join("bob", inCave);
    join("teacher");
    clock += 50;
    runtime.move(4, {
      type: "Move",
      seq: 1,
      correction: 0,
      flags: 2,
      ...spawn,
      yaw: 0,
    });
    runtime.returnToSpawn(4, { type: "ReturnToSpawn", requestId: 900 });
    jest.spyOn(runtime.terrain, "hazardZone").mockReturnValue("heat");
    expect(goTo("teacher", playerId("bob"))).toBe("ok");
    expect(messages(4, "Result").find((r) => r.requestId === 900)?.code).toBe(
      "move.cancelled",
    );
    for (let t = 0; t < 1000; t += TICK_MS) {
      clock += TICK_MS;
      runtime.step();
    }
    expect(messages(4, "Health").at(-1)?.health).toBe(100);
    jest.restoreAllMocks();
  });
});
