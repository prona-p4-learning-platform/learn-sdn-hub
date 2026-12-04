import { ONE } from "../../src/math/fixed";
import {
  type Body,
  HEIGHT,
  type MoveInput,
  NO_INPUT,
  SWIM_FEET,
  bodyAt,
  bodyBlocked,
  stepBody,
} from "../../src/physics/movement";
import { PhysicsWorld } from "../../src/physics/world";
import { M, field } from "./field";

// spec section 11; #105, #132, #205, #207-#213

const RADIUS_LIMIT = 4096 * M;

function run(
  world: PhysicsWorld,
  start: Body,
  input: Partial<MoveInput>,
  ms: number,
  watch?: (body: Body) => void,
  radiusLimit = RADIUS_LIMIT,
): Body {
  let body = start;
  for (let t = 0; t < ms; t += 50) {
    body = stepBody(world, body, { ...NO_INPUT, ...input }, 50, radiusLimit);
    watch?.(body);
  }
  return body;
}

// settles a body on the ground first
function standing(world: PhysicsWorld, x: number, y: number, z: number): Body {
  return run(world, bodyAt(x * M, y * M, z * M), {}, 500);
}

const east = { wishX: ONE, wishZ: 0 };
const flat = field({});

describe("movement", () => {
  it("walks at 5 m/s and sprints at 8 m/s (#105, #207)", () => {
    const start = standing(flat, 0, 1, 0);
    expect(start.grounded).toBe(true);
    expect(start.y).toBe(0);
    const walked = run(flat, start, east, 1000).x / M;
    expect(walked).toBeGreaterThan(4.5);
    expect(walked).toBeLessThanOrEqual(5.01);
    const sprinted = run(flat, start, { ...east, sprint: true }, 1000).x / M;
    expect(sprinted).toBeGreaterThan(7.3);
    expect(sprinted).toBeLessThanOrEqual(8.01);
  });

  it("stops at a wall, not before it", () => {
    // the lattice is solid from x = 3; interpolated, the wall's face leans
    // from 2.3 m at the feet to 2.6 m at the head
    const wall = field({ solid: (x) => x >= 3 });
    const end = run(wall, standing(wall, 0, 1, 0), east, 2000);
    expect(end.x / M).toBeLessThan(2.4 - 0.3);
    expect(bodyBlocked(wall, end.x, end.y, end.z, HEIGHT)).toBe(false);
    expect(bodyBlocked(wall, end.x + M / 8, end.y, end.z, HEIGHT)).toBe(true);
  });

  it("walks up 30° but not 60° (#209)", () => {
    const gentle = field({ height: (x) => Math.max(0, x) * 0.577 });
    const up = run(gentle, standing(gentle, -1, 1, 0), east, 2000);
    expect(up.x / M).toBeGreaterThan(5);
    expect(up.y / M).toBeGreaterThan(2.5);
    const cliff = field({ height: (x) => Math.max(0, x) * 1.732 });
    const blocked = run(cliff, standing(cliff, -1, 1, 0), east, 2000);
    expect(blocked.x / M).toBeLessThan(0.6);
    expect(blocked.y / M).toBeLessThan(1);
  });

  it("steps up 0.4 m but not 0.7 m", () => {
    // sharp steps only exist on colliders: on the 1 m lattice a 0.7 m
    // ledge of terrain is a walkable 35° ramp
    for (const [step, climbs] of [
      [0.4, true],
      [0.7, false],
    ] as const) {
      const ledge = field({
        colliders: [
          {
            kind: "box",
            minX: 2 * ONE,
            maxX: 6 * ONE,
            minY: -ONE,
            maxY: Math.round(step * ONE),
            minZ: -2 * ONE,
            maxZ: 2 * ONE,
          },
        ],
      });
      const end = run(ledge, standing(ledge, 0, 1, 0), east, 1500);
      expect(end.x / M > 2.5).toBe(climbs);
    }
  });

  it("falls and lands, and jumps 1.25 m (#213)", () => {
    const dropped = run(flat, bodyAt(0, 10 * M, 0), {}, 1500);
    expect(dropped.y).toBe(0);
    expect(dropped.grounded).toBe(true);
    let peak = 0;
    run(
      flat,
      standing(flat, 0, 0, 0),
      { jump: true },
      300,
      (b) => (peak = Math.max(peak, b.y)),
    );
    expect(peak / M).toBeGreaterThan(1.1);
    expect(peak / M).toBeLessThan(1.3);
  });

  it("jumps on slopes it can walk, not while sliding down steeper ones (#209)", () => {
    for (const degrees of [15, 25, 35, 44]) {
      const slope = Math.tan((degrees * Math.PI) / 180);
      const hill = field({ height: (x) => Math.max(0, x) * slope });
      const start = standing(hill, 6, Math.ceil(6 * slope) + 1, 0);
      expect(start.grounded).toBe(true);
      let peak = start.y;
      run(
        hill,
        start,
        { jump: true },
        300,
        (b) => (peak = Math.max(peak, b.y)),
      );
      expect((peak - start.y) / M).toBeGreaterThan(1.1);
    }
    // no hopping up a cliff: sliding down 60°, a jump does nothing
    const cliff = field({ height: (x) => Math.max(0, x) * 1.732 });
    const sliding = standing(cliff, 8, 15, 0);
    let peak = sliding.y;
    run(
      cliff,
      sliding,
      { ...east, jump: true },
      1000,
      (b) => (peak = Math.max(peak, b.y)),
    );
    expect(peak).toBe(sliding.y);
  });

  it("lands on a slope it jumps onto, not inside it", () => {
    // flat to x = 2, then 40° up to the east
    const slope = Math.tan((40 * Math.PI) / 180);
    const ramp = field({ height: (x) => Math.max(0, x - 2) * slope });
    let deepest = 0;
    const end = run(
      ramp,
      standing(ramp, 0, 0, 0),
      { ...east, jump: true },
      2000,
      (b) => {
        const surface = Math.max(0, b.x / M - 2) * slope;
        deepest = Math.max(deepest, surface - b.y / M);
      },
    );
    expect(deepest).toBeLessThan(0.1);
    expect(end.x / M).toBeGreaterThan(4);
    expect(end.grounded || end.vy !== 0).toBe(true);
  });

  it("steers 30 % in the air (#213)", () => {
    const ground = stepBody(
      flat,
      standing(flat, 0, 0, 0),
      { ...NO_INPUT, ...east },
      50,
      RADIUS_LIMIT,
    );
    const air = stepBody(
      flat,
      bodyAt(0, 20 * M, 0),
      { ...NO_INPUT, ...east },
      50,
      RADIUS_LIMIT,
    );
    expect(air.vx / ground.vx).toBeGreaterThan(0.25);
    expect(air.vx / ground.vx).toBeLessThan(0.35);
  });

  it("wades slower, swims at the surface and climbs out (#132)", () => {
    const shallow = field({ height: () => -0.8 });
    const waded = run(shallow, standing(shallow, 0, 0, 0), east, 1000);
    expect(waded.wading).toBe(true);
    expect(waded.x / M).toBeLessThan(3.1);
    expect(waded.x / M).toBeGreaterThan(2.5);

    const lake = field({
      height: (x) => (x < 10 ? -5 : Math.min(1, -5 + (x - 10))),
    });
    const swum = run(lake, bodyAt(0, 0, 0), east, 1000);
    expect(swum.swimming).toBe(true);
    expect(swum.y).toBe(SWIM_FEET);
    expect(swum.x / M).toBeLessThan(2.1);
    const out = run(lake, swum, { ...east, sprint: true }, 12_000);
    expect(out.swimming).toBe(false);
    expect(out.y / M).toBeGreaterThan(0);
  });

  it("walks in a cave under a lake without swimming (#132)", () => {
    // a lake 5 m deep over rock, with a cave from 32 to 28 m down
    const density = (y: number) =>
      y >= -32 && y <= -28 ? -ONE : (-5 - y) * ONE;
    const cave = new PhysicsWorld({
      densityQ: (_x, y) => density(y),
      densityBlock(_x0, y0, _z0, nx, ny, nz) {
        const out = new Int32Array(nx * ny * nz);
        for (let i = 0; i < out.length; i++) {
          out[i] = density(y0 + (Math.floor(i / nx) % ny));
        }
        return out;
      },
      waterDepthQ: () => 5 * ONE,
      collidersIn: () => [],
    });
    const start = run(cave, bodyAt(0, -31 * M, 0), {}, 500);
    expect(start.grounded).toBe(true);
    const end = run(cave, start, east, 1000);
    expect(end.swimming).toBe(false);
    expect(end.wading).toBe(false);
    expect(end.y / M).toBeLessThan(-25);
    expect(end.x / M).toBeGreaterThan(4);
  });

  it("stops swimmers 256 m beyond the radius", () => {
    const sea = field({ height: () => -20 });
    let body = bodyAt(0, SWIM_FEET, 0);
    body = stepBody(sea, body, NO_INPUT, 50, 100 * M);
    body = { ...body, x: 340 * M };
    const end = run(
      sea,
      body,
      { ...east, sprint: true },
      10_000,
      undefined,
      100 * M,
    );
    expect(end.x / M).toBeLessThanOrEqual(356.5);
  });

  it("crouches under low gaps and cannot stand up there (#208)", () => {
    // a ceiling from x = 2 to 6, 1.5 m over the ground between the lattice
    // points at 1 m (air) and 2 m (rock)
    const low = field({ solid: (x, y) => x >= 2 && x < 6 && y >= 2 && y < 4 });
    const blocked = run(low, standing(low, 0, 0, 0), east, 1500);
    expect(blocked.x / M).toBeLessThan(2);
    const crouched = run(
      low,
      standing(low, 0, 0, 0),
      { ...east, crouch: true },
      1500,
    );
    expect(crouched.x / M).toBeGreaterThan(3);
    const stood = run(low, crouched, {}, 200);
    expect(stood.crouched).toBe(true);
  });

  it("keeps a crouching body off edges deeper than a step (#208)", () => {
    const drop = field({ height: (x) => (x < 5 ? 0 : -2) });
    // 2 m down over a metre of lattice: a 63° slope
    const guarded = run(
      drop,
      standing(drop, 3, 0, 0),
      { ...east, crouch: true },
      3000,
    );
    expect(guarded.x / M).toBeLessThan(4.5);
    expect(guarded.y / M).toBeGreaterThan(-0.6);
    const step = field({ height: (x) => (x < 5 ? 0 : -0.3) });
    const down = run(
      step,
      standing(step, 3, 0, 0),
      { ...east, crouch: true },
      3000,
    );
    expect(down.x / M).toBeGreaterThan(6);
  });

  it("glides round a trunk instead of sticking, even at dead centre (#205)", () => {
    const trunk = field({
      colliders: [
        {
          kind: "cylinder",
          x: 3 * ONE,
          z: 0,
          minY: 0,
          maxY: 4 * ONE,
          radius: (ONE * 4) / 10,
        },
      ],
    });
    let closest = Infinity;
    const end = run(trunk, standing(trunk, 0, 0, 0), east, 3000, (b) => {
      closest = Math.min(closest, Math.hypot(b.x / M - 3, b.z / M));
    });
    expect(end.x / M).toBeGreaterThan(5); // past it
    expect(closest).toBeGreaterThan(0.4 + 0.2); // never in it
    // a rock formation, 2 m across, is gone round as well
    const rock = field({
      colliders: [
        {
          kind: "cylinder",
          x: 4 * ONE,
          z: ONE / 4,
          minY: 0,
          maxY: 2 * ONE,
          radius: 2 * ONE,
        },
      ],
    });
    expect(
      run(rock, standing(rock, 0, 0, 0), east, 5000).x / M,
    ).toBeGreaterThan(7);
  });

  it("flies through rock as a platform admin (#212)", () => {
    const rock = field({ solid: (x) => x >= 3 && x < 8 });
    const end = run(rock, bodyAt(0, 1 * M, 0), { ...east, fly: true }, 1000);
    expect(end.x / M).toBeGreaterThan(10);
    expect(end.flying).toBe(true);
  });
});
