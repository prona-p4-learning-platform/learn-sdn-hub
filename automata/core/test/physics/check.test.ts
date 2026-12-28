import { ONE } from "../../src/math/fixed";
import {
  type CheckState,
  FLAG_CROUCHED,
  FLAG_FLYING,
  type MoveToCheck,
  checkMove,
  corrected,
  startCheck,
} from "../../src/physics/check";
import {
  type Body,
  type MoveInput,
  NO_INPUT,
  bodyAt,
  stepBody,
} from "../../src/physics/movement";
import type { PhysicsWorld } from "../../src/physics/world";
import { M, field } from "./field";

// the server's movement check (spec section 11, #104, #205, #212)

const RADIUS = 4096 * M;
const flat = field({});
const east = { ...NO_INPUT, wishX: ONE };

interface Run {
  accepted: number;
  refused: string[];
  falls: number[];
  body: Body;
}

// the client predicts every 50 ms and sends its feet; the server checks
function play(
  world: PhysicsWorld,
  start: Body,
  input: MoveInput,
  ms: number,
  options: { admin?: boolean; flags?: number; state?: CheckState } = {},
): Run {
  let body = start;
  let state = options.state ?? startCheck(body.x, body.y, body.z, 0);
  const result: Run = { accepted: 0, refused: [], falls: [], body };
  for (let t = 50; t <= ms; t += 50) {
    body = stepBody(world, body, input, 50, RADIUS);
    const flags =
      (options.flags ?? 0) |
      (body.crouched ? FLAG_CROUCHED : 0) |
      (body.flying ? FLAG_FLYING : 0);
    const checked = checkMove(
      world,
      state,
      { x: body.x, y: body.y, z: body.z, flags, correction: state.correction },
      state.atMs + 50,
      RADIUS,
      options.admin ?? false,
    );
    if (checked.accepted) {
      result.accepted++;
      state = checked.state;
      if (checked.fall !== null) result.falls.push(checked.fall);
    } else {
      result.refused.push(checked.reason);
    }
  }
  result.body = body;
  return result;
}

function once(
  world: PhysicsWorld,
  state: CheckState,
  move: MoveToCheck,
  afterMs: number,
  admin = false,
) {
  return checkMove(world, state, move, state.atMs + afterMs, RADIUS, admin);
}

describe("movement check", () => {
  it("accepts walking, sprinting, jumping and falling", () => {
    expect(
      play(flat, bodyAt(0, 0, 0), { ...east, sprint: true }, 3000).refused,
    ).toEqual([]);
    expect(
      play(flat, bodyAt(0, 0, 0), { ...east, jump: true }, 3000).refused,
    ).toEqual([]);
    const hill = field({ height: (x) => Math.max(0, x) * 0.577 });
    expect(
      play(hill, bodyAt(-2 * M, 0, 0), { ...east, sprint: true }, 3000).refused,
    ).toEqual([]);
  });

  it("refuses a teleport and accepts the budget of a lag spike", () => {
    const start = startCheck(0, 0, 0, 0);
    const far = once(
      flat,
      start,
      { x: 30 * M, y: 0, z: 0, flags: 0, correction: 0 },
      50,
    );
    expect(far).toEqual({ accepted: false, reason: "speed" });
    // 400 ms of moves arriving at once: the first after the gap, the rest
    // without time passing
    let state = start;
    for (let i = 1; i <= 8; i++) {
      const checked = once(
        flat,
        state,
        { x: i * 0.4 * M, y: 0, z: 0, flags: 0, correction: 0 },
        i === 1 ? 400 : 0,
      );
      expect(checked.accepted).toBe(true);
      if (checked.accepted) state = checked.state;
    }
  });

  it("refuses moves into rock and through walls (#205)", () => {
    const wall = field({ solid: (x) => x >= 3 && x <= 3 });
    const start = startCheck(2 * M, 0, 0, 0);
    expect(
      once(wall, start, { x: 3 * M, y: 0, z: 0, flags: 0, correction: 0 }, 200),
    ).toEqual({
      accepted: false,
      reason: "solid",
    });
    expect(
      once(
        wall,
        start,
        { x: 4.5 * M, y: 0, z: 0, flags: 0, correction: 0 },
        400,
      ),
    ).toEqual({
      accepted: false,
      reason: "path",
    });
    const trunk = field({
      colliders: [
        {
          kind: "cylinder",
          x: 3 * ONE,
          z: 0,
          minY: 0,
          maxY: 4 * ONE,
          radius: ONE / 2,
        },
      ],
    });
    expect(
      once(trunk, start, { x: 3 * M, y: 0, z: 0, flags: 0, correction: 0 }, 200)
        .accepted,
    ).toBe(false);
  });

  it("lets a crouching body stay under a low ceiling (#208)", () => {
    const low = field({ solid: (x, y) => x >= 2 && x < 6 && y >= 2 && y < 4 });
    const start = startCheck(3 * M, 0, 0, 0);
    const move = { x: 3 * M + 20, y: 0, z: 0, correction: 0 };
    expect(
      once(low, start, { ...move, flags: 0, correction: 0 }, 50).accepted,
    ).toBe(false);
    expect(
      once(low, start, { ...move, flags: FLAG_CROUCHED, correction: 0 }, 50)
        .accepted,
    ).toBe(true);
  });

  it.each([33, 58, 66, 100])(
    "accepts a jump after standing still, the first move %d ms into it",
    (first) => {
      // standing still sends no moves; the pause is no time in the air
      for (const still of [0, 700, 1000, 60_000]) {
        let state = startCheck(0, 0, 0, 0);
        let body = stepBody(flat, bodyAt(0, 0, 0), NO_INPUT, 50, RADIUS);
        let ms = first;
        body = stepBody(flat, body, { ...NO_INPUT, jump: true }, ms, RADIUS);
        for (let i = 0; i < 20; i++) {
          const { x, y, z } = body;
          const move = { x, y, z, flags: 0, correction: 0 };
          const now = still + ms;
          const checked = checkMove(flat, state, move, now, RADIUS, false);
          expect(checked).toMatchObject({ accepted: true });
          if (checked.accepted) state = checked.state;
          body = stepBody(flat, body, NO_INPUT, 50, RADIUS);
          ms += 50;
        }
        expect(body.y).toBe(0);
      }
    },
  );

  it("refuses rising without support and hovering", () => {
    const start = startCheck(0, 0, 0, 0);
    expect(
      once(flat, start, { x: 0, y: 3 * M, z: 0, flags: 0, correction: 0 }, 500),
    ).toEqual({
      accepted: false,
      reason: "rise",
    });
    let state = start;
    let refused = "";
    for (let t = 0; t < 40 && refused === ""; t++) {
      const checked = once(
        flat,
        state,
        { x: 0, y: M, z: 0, flags: 0, correction: 0 },
        50,
      );
      if (checked.accepted) state = checked.state;
      else refused = checked.reason;
    }
    expect(refused).toBe("air");
  });

  it("lets only platform admins fly (#212)", () => {
    const rock = field({ solid: (x) => x >= 3 && x < 8 });
    const input = { ...east, fly: true, rise: true };
    const admin = play(rock, bodyAt(0, 0, 0), input, 2000, { admin: true });
    expect(admin.refused).toEqual([]);
    expect(admin.body.x / M).toBeGreaterThan(20);
    const student = play(rock, bodyAt(0, 0, 0), input, 2000);
    expect(student.refused.length).toBeGreaterThan(0);
    // even admins stay under the speed cap
    const start = startCheck(0, 0, 0, 0);
    expect(
      once(
        flat,
        start,
        { x: 40 * M, y: 0, z: 0, flags: FLAG_FLYING, correction: 0 },
        50,
        true,
      ),
    ).toEqual({
      accepted: false,
      reason: "speed",
    });
  });

  it("reports the height of falls (for Stage 3)", () => {
    const cliff = field({ height: (x) => (x < 2 ? 12 : 0) });
    const run = play(
      cliff,
      bodyAt(0, 12 * M, 0),
      { ...east, sprint: true },
      4000,
    );
    expect(run.refused).toEqual([]);
    expect(run.falls).toHaveLength(1);
    // the edge is interpolated over a metre of lattice: the body leaves it
    // a little below the top
    expect(run.falls[0] / M).toBeGreaterThan(11);
    expect(run.falls[0] / M).toBeLessThanOrEqual(12);
  });

  it("water at least 0.5 m deep breaks a fall (#143, #249)", () => {
    const fallsOnto = (bed: number) => {
      const cliff = field({ height: (x) => (x < 2 ? 12 : bed) });
      const input = { ...east, sprint: true };
      const run = play(cliff, bodyAt(0, 12 * M, 0), input, 4000);
      expect(run.refused).toEqual([]);
      return run.falls;
    };
    expect(fallsOnto(-0.3)).toHaveLength(1);
    expect(fallsOnto(-0.8)).toEqual([]); // wading
    expect(fallsOnto(-5)).toEqual([]); // swimming
  });

  it("refuses a sustained sprint at 12 m/s", () => {
    let state = startCheck(0, 0, 0, 0);
    const refused: string[] = [];
    for (let i = 1; i <= 40; i++) {
      const checked = once(
        flat,
        state,
        {
          x: state.x + 0.6 * M,
          y: 0,
          z: 0,
          flags: 0,
          correction: state.correction,
        },
        50,
      );
      if (checked.accepted) state = checked.state;
      else {
        refused.push(checked.reason);
        state = corrected(state, state.atMs + 50);
      }
    }
    expect(refused.length).toBeGreaterThan(5);
    expect(new Set(refused)).toEqual(new Set(["speed"]));
  });

  it("drops moves sent before the client saw a correction", () => {
    const start = startCheck(0, 0, 0, 0);
    const refused = once(
      flat,
      start,
      { x: 30 * M, y: 0, z: 0, flags: 0, correction: 0 },
      50,
    );
    expect(refused.accepted).toBe(false);
    const state = corrected(start, 50);
    expect(state.correction).toBe(1);
    // still in flight: dropped, no second correction
    expect(
      once(
        flat,
        state,
        { x: 30 * M + 100, y: 0, z: 0, flags: 0, correction: 0 },
        50,
      ),
    ).toEqual({
      accepted: false,
      reason: "stale",
    });
    expect(
      once(flat, state, { x: 100, y: 0, z: 0, flags: 0, correction: 1 }, 50)
        .accepted,
    ).toBe(true);
    // the counter wraps
    let wrapped = state;
    for (let i = 0; i < 255; i++) wrapped = corrected(wrapped, 0);
    expect(wrapped.correction).toBe(0);
  });

  it("restarts the curve at a correction, without lifting the rising limit", () => {
    // hovering 1.5 m up for over a second is corrected
    let state = startCheck(0, 0, 0, 0);
    let reason = "";
    for (let i = 0; i < 40 && reason === ""; i++) {
      const checked = once(
        flat,
        state,
        { x: 0, y: 1.5 * M, z: 0, flags: 0, correction: state.correction },
        50,
      );
      if (checked.accepted) state = checked.state;
      else reason = checked.reason;
    }
    expect(reason).toBe("air");
    // from the correction the client falls from rest, and is accepted
    state = corrected(state, state.atMs);
    let body = { ...bodyAt(state.x, state.y, state.z) };
    for (let t = 0; t < 1500; t += 50) {
      body = stepBody(flat, body, NO_INPUT, 50, RADIUS);
      const checked = once(
        flat,
        state,
        {
          x: body.x,
          y: body.y,
          z: body.z,
          flags: 0,
          correction: state.correction,
        },
        50,
      );
      expect(checked.accepted).toBe(true);
      if (checked.accepted) state = checked.state;
    }
    // climbing by collecting corrections fails: the ground stays at 0
    state = corrected(startCheck(0, 0, 0, 0), 0, undefined);
    const high = once(
      flat,
      { ...state, y: 1.5 * M },
      { x: 0, y: 2.2 * M, z: 0, flags: 0, correction: 1 },
      50,
    );
    expect(high).toEqual({ accepted: false, reason: "rise" });
  });

  it("refuses moves beyond the swim limit", () => {
    const start = startCheck(4350 * M, 0, 0, 0);
    expect(
      once(
        flat,
        start,
        { x: 4351 * M, y: 0, z: 0, flags: 0, correction: 0 },
        400,
      ).accepted,
    ).toBe(true);
    expect(
      once(
        flat,
        start,
        { x: 4353 * M, y: 0, z: 0, flags: 0, correction: 0 },
        400,
      ),
    ).toEqual({
      accepted: false,
      reason: "edge",
    });
  });
});
