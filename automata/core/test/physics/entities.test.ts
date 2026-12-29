import type { BuildingId } from "../../src/catalog/shapes";
import { ObjectKind } from "../../src/gen/objects";
import type { Rotation } from "../../src/grid/cells";
import {
  type Entity,
  EntitySet,
  entityBounds,
  entityColliders,
  shapeBoxes,
} from "../../src/grid/entities";
import { ONE } from "../../src/math/fixed";
import { checkMove, startCheck } from "../../src/physics/check";
import {
  type Body,
  HEIGHT,
  type MoveInput,
  NO_INPUT,
  bodyAt,
  bodyBlocked,
  stepBody,
} from "../../src/physics/movement";
import { PhysicsWorld } from "../../src/physics/world";
import { createTerrain } from "../../src/terrain/terrain";
import { DEFAULT_SETTINGS } from "../../src/world/settings";
import { M, field } from "./field";

// buildings collide (#104) and harvested objects stop colliding (#205), for
// the client's prediction and the server's check alike

const RADIUS = 4096 * M;
const east: MoveInput = { ...NO_INPUT, wishX: ONE };
const south: MoveInput = { ...NO_INPUT, wishZ: ONE };

function entity(
  entityId: number,
  kind: BuildingId,
  x: number,
  y: number,
  z: number,
  rotation: Rotation = 0,
  height = 1,
): Entity {
  return {
    entityId,
    kind,
    cell: { x, y, z },
    rotation,
    height,
    teamId: 1,
    config: {},
  };
}

// a flat world at y = 0 with these entities
function withEntities(...entities: Entity[]): PhysicsWorld {
  const world = field({});
  const set = new EntitySet();
  set.attach(world);
  for (const e of entities) expect(set.add(e)).toBe(true);
  return world;
}

interface Run {
  body: Body;
  refused: string[];
  highest: number;
}

// the client predicts every 50 ms and the server checks each move
function play(world: PhysicsWorld, start: Body, input: MoveInput, ms: number) {
  let body = start;
  let state = startCheck(body.x, body.y, body.z, 0);
  const run: Run = { body, refused: [], highest: body.y };
  for (let t = 50; t <= ms; t += 50) {
    body = stepBody(world, body, input, 50, RADIUS);
    run.highest = Math.max(run.highest, body.y);
    const checked = checkMove(
      world,
      state,
      { x: body.x, y: body.y, z: body.z, flags: 0, correction: 0 },
      state.atMs + 50,
      RADIUS,
      false,
    );
    if (checked.accepted) state = checked.state;
    else run.refused.push(checked.reason);
  }
  run.body = body;
  return run;
}

describe("buildings collide (#104)", () => {
  it("are stood on: a body lands on a foundation's top", () => {
    const world = withEntities(entity(1, "foundation", 0, 0, 0));
    const run = play(world, bodyAt(2 * M, 3 * M, 2 * M), NO_INPUT, 2000);
    expect(run.body.y).toBe(M);
    expect(run.body.grounded).toBe(true);
    expect(run.refused).toEqual([]);
  });

  it("stop a body walking into a foundation's side, and a jump gets on", () => {
    const world = withEntities(entity(1, "foundation", 0, 0, -2));
    const walked = play(world, bodyAt(-3 * M, 0, 0), east, 2000);
    expect(walked.body.x).toBeLessThanOrEqual(-0.29 * M);
    expect(walked.body.x).toBeGreaterThan(-0.4 * M);
    expect(walked.body.y).toBe(0);
    expect(walked.refused).toEqual([]);

    const jump = play(world, walked.body, { ...east, jump: true }, 50);
    expect(jump.refused).toEqual([]);
    const jumped = play(world, jump.body, east, 700);
    expect(jumped.body.y).toBe(M);
    expect(jumped.body.x).toBeGreaterThan(0);
    expect(jumped.refused).toEqual([]);
  });

  it("stop a body at a wall, and the server refuses a move through it", () => {
    // turned: one cell thick along x, at x = 5
    const world = withEntities(entity(1, "wall", 5, 0, -2, 1, 4));
    const run = play(world, bodyAt(0, 0, 0), { ...east, sprint: true }, 2000);
    expect(run.body.x).toBeLessThan(5 * M - 0.29 * M);
    expect(run.body.x).toBeGreaterThan(4.6 * M);
    expect(run.refused).toEqual([]);

    const state = startCheck(4 * M, 0, 0, 0);
    const through = checkMove(
      world,
      state,
      { x: 7 * M, y: 0, z: 0, flags: 0, correction: 0 },
      500,
      RADIUS,
      false,
    );
    expect(through).toEqual({ accepted: false, reason: "path" });
    const inside = checkMove(
      world,
      state,
      { x: 5.5 * M, y: 0, z: 0, flags: 0, correction: 0 },
      500,
      RADIUS,
      false,
    );
    expect(inside).toEqual({ accepted: false, reason: "solid" });
  });

  it.each([
    ["ramp", 1, 1],
    ["stairs", 4, 4],
  ] as const)("lead a body up a %s to %i m", (kind, height, metres) => {
    const world = withEntities(entity(1, kind, 0, 0, 0, 0, height));
    // rising towards the front, +z
    const run = play(world, bodyAt(2 * M, 0, -2 * M), south, 3000);
    expect(run.highest).toBe(metres * M);
    expect(run.body.z).toBeGreaterThan(5 * M); // over it and down again
    expect(run.refused).toEqual([]);
  });

  describe("belts (#216)", () => {
    const TOP = M / 2 - 1; // the surface less a unit, so it is stepped on
    // towards +x at z 0: a support, a run and a support, all at a level
    function line(level: number, length: number, rise = 0): Entity[] {
      const support = (id: number, x: number, top: number): Entity =>
        entity(id, "woodenSupport", x, 0, 0, 0, top + 1);
      return [
        support(1, 0, level),
        {
          ...entity(2, "beltT1", 1, level, 0, 3),
          config: { length, rise },
        },
        support(3, length + 1, level + rise),
      ];
    }

    it("on the ground are walked over without a jump", () => {
      const world = withEntities(...line(0, 8));
      const run = play(world, bodyAt(4 * M, 0, -2 * M), south, 1500);
      expect(run.highest).toBe(TOP);
      expect(run.body.z).toBeGreaterThan(2 * M);
      expect(run.body.y).toBe(0);
      expect(run.refused).toEqual([]);
    });

    it("are walked along, over their supports too", () => {
      const world = withEntities(...line(0, 8));
      const start = bodyAt(-2 * M, 0, 0.5 * M);
      const run = play(world, start, east, 2000);
      expect(run.highest).toBe(TOP);
      expect(run.body.x).toBeGreaterThan(6 * M);
      expect(run.body.y).toBe(TOP);
      expect(run.refused).toEqual([]);
    });

    it.each([
      ["1:2", 8, 4],
      ["gentle", 15, 1],
    ])("lead a body up a %s slope", (_, length, rise) => {
      const world = withEntities(...line(0, length, rise));
      const start = bodyAt(-2 * M, 0, 0.5 * M);
      const run = play(world, start, east, 6000);
      expect(run.highest).toBe(rise * M + TOP);
      expect(run.refused).toEqual([]);
    });

    it("two metres up leave room to walk under", () => {
      const world = withEntities(...line(2, 8));
      const run = play(world, bodyAt(4 * M, 0, -2 * M), south, 1500);
      expect(run.highest).toBe(0);
      expect(run.body.z).toBeGreaterThan(3 * M);
      expect(run.refused).toEqual([]);
    });
  });

  it("follow their rotation", () => {
    // a turned ramp rises towards the west (-x)
    const [low, high] = [0, 7].map(
      (i) => entityColliders(entity(1, "ramp", 0, 0, 0, 1))[i],
    );
    expect(low.maxY).toBe(ONE / 8);
    expect(high.maxY).toBe(ONE);
    expect(low.minX).toBe(3.5 * ONE);
    expect(high.minX).toBe(0);
    for (const kind of ["ramp", "stairs"] as const) {
      const boxes = shapeBoxes(kind);
      for (const [a, b] of boxes
        .slice(0, -1)
        .map((box, i) => [box, boxes[i + 1]])) {
        expect(b.max[1] - a.max[1]).toBe(0.125);
      }
    }
  });

  describe("slim pieces (#254)", () => {
    const north: MoveInput = { ...NO_INPUT, wishZ: -ONE };

    it("a railing blocks at its front edge only, from both sides (#255)", () => {
      // a strip from z 0 to 1, its front towards +z
      const world = withEntities(entity(1, "railing", 0, 0, 0));
      const inside = play(world, bodyAt(2 * M, 0, -2 * M), south, 2000);
      // over the strip, up to the rail at z 0.75
      expect(inside.body.z).toBeGreaterThan(0.35 * M);
      expect(inside.body.z).toBeLessThan(0.75 * M - 0.29 * M);
      expect(inside.refused).toEqual([]);
      const outside = play(world, bodyAt(2 * M, 0, 3 * M), north, 2000);
      expect(outside.body.z).toBeGreaterThan(1.29 * M);
      expect(outside.body.z).toBeLessThan(1.45 * M);
      expect(outside.refused).toEqual([]);
    });

    it("none slips between the points that sample a body", () => {
      // the server samples a narrower body than the client: whatever the
      // client takes for free, the server has to take as well
      for (const kind of ["railing", "lantern"] as const) {
        const world = withEntities(entity(1, kind, 0, 0, 0));
        for (let x = -M / 2; x <= 1.5 * M; x += 7) {
          for (let z = -M / 2; z <= 1.5 * M; z += 3) {
            if (bodyBlocked(world, x, 0, z, HEIGHT)) continue;
            expect(
              bodyBlocked(world, x, 0, z, HEIGHT, undefined, 0.2 * M),
            ).toBe(false);
          }
        }
      }
    });

    it("a lantern leaves room beside its post", () => {
      const world = withEntities(entity(1, "lantern", 0, 0, 0));
      const past = play(world, bodyAt(1.01 * M, 0, -2 * M), south, 1500);
      expect(past.body.z).toBeGreaterThan(3 * M);
      const into = play(world, bodyAt(0.5 * M, 0, -2 * M), south, 1500);
      expect(into.body.z).toBeLessThan(0.1 * M);
      expect([...past.refused, ...into.refused]).toEqual([]);
    });

    it("lanterns and railings block where they are raised to (#258)", () => {
      const raised = (kind: "lantern" | "railing" | "wall") => {
        const piece = { ...entity(1, kind, 0, 0, 0), config: { rise: 128 } };
        return entityBounds(piece)[0];
      };
      expect(raised("lantern")).toMatchObject({
        minY: ONE / 2,
        maxY: 1.5 * ONE,
      });
      expect(raised("railing")).toMatchObject({
        minY: ONE / 2,
        maxY: 1.5 * ONE,
      });
      expect(raised("wall")).toMatchObject({ minY: 0, maxY: ONE });
      const world = withEntities({
        ...entity(1, "lantern", 0, 0, 0),
        config: { rise: 128 },
      });
      expect(world.inCollider(M / 2, 1.4 * M, M / 2)).toBe(true);
      expect(world.inCollider(M / 2, 0.4 * M, M / 2)).toBe(false);
    });

    it("a roof is stood on at the top of its cells, with room under it", () => {
      const world = withEntities(entity(1, "roof", 0, 4, 0));
      const on = play(world, bodyAt(2 * M, 6 * M, 2 * M), NO_INPUT, 2000);
      expect(on.body.y).toBe(5 * M);
      expect(on.refused).toEqual([]);
      const solid = (x: number, y: number, z: number) =>
        world.inCollider(x * M, y * M, z * M);
      expect(solid(2, 4.7, 2)).toBe(false); // between the beams
      expect(solid(2, 4.8, 2)).toBe(true);
      expect(solid(0.1, 4.1, 2)).toBe(true);
    });

    it("keep every coordinate exact in Q16.16", () => {
      for (const kind of ["railing", "lantern", "roof"] as const) {
        for (const { min, max } of shapeBoxes(kind)) {
          for (const v of [...min, ...max]) {
            expect(Number.isInteger(v * 16)).toBe(true);
          }
        }
      }
    });
  });

  describe("a body that comes down beside an edge", () => {
    // jumps south from z -3 and lets go of the keys in the air, so it comes
    // down anywhere around the edge; then it must be able to walk away
    const caught = (world: PhysicsWorld, x: number): number => {
      let stuck = 0;
      for (let start = 0; start < 12; start++) {
        for (const run of [200, 300, 400]) {
          const from = bodyAt(x, 0, -2 * M - start * 23);
          const up = play(world, from, { ...south, jump: true }, 50);
          const over = play(world, up.body, south, run);
          const down = play(world, over.body, NO_INPUT, 1000);
          expect(down.refused).toEqual([]);
          const { body } = down;
          const away = [south, north, east, { ...NO_INPUT, wishX: -ONE }].some(
            (input) => {
              const left = play(world, body, input, 500).body;
              return Math.abs(left.x - body.x) + Math.abs(left.z - body.z) > M;
            },
          );
          if (!away) stuck++;
        }
      }
      return stuck;
    };
    const north: MoveInput = { ...NO_INPUT, wishZ: -ONE };

    it.each(["foundation", "railing"] as const)("slips off a %s", (kind) => {
      expect(caught(withEntities(entity(1, kind, 0, 0, 0)), 2 * M)).toBe(0);
    });

    it("slips off a lantern", () => {
      const world = withEntities(entity(1, "lantern", 0, 0, 0));
      expect(caught(world, 0.5 * M)).toBe(0);
    });

    it("stands on the edge over a gap narrower than itself", () => {
      // 0.31 m between the lantern's post and the wall behind it
      const world = withEntities(
        entity(1, "lantern", 0, 0, 0),
        entity(2, "wall", -2, 0, 1, 0, 4),
      );
      const gap = Math.round(0.85 * M);
      for (const input of [NO_INPUT, south]) {
        const run = play(world, bodyAt(M / 2, 2 * M, gap), input, 3000);
        expect(run.body.y).toBe(M);
        expect(run.body.grounded).toBe(true);
        expect(run.refused).toEqual([]);
      }
    });
  });

  it("refresh the physics' collider cache as they come and go", () => {
    const world = field({});
    const set = new EntitySet();
    set.attach(world);
    expect(world.collidersNear(10 * M, 10 * M)).toEqual([]);
    set.add(entity(1, "furnace", 8, 0, 8, 0, 2));
    expect(world.collidersNear(10 * M, 10 * M)).toHaveLength(1);
    expect(world.inCollider(9 * M, M, 9 * M)).toBe(true);
    set.remove(1);
    expect(world.collidersNear(10 * M, 10 * M)).toEqual([]);
    expect(world.inCollider(9 * M, M, 9 * M)).toBe(false);
  });
});

describe("harvested objects (#205)", () => {
  it("stop colliding, and the others stay", () => {
    const terrain = createTerrain({ seed: 3, ...DEFAULT_SETTINGS }, 1);
    const rx = terrain.regionOf(Math.floor(terrain.spawn.x / M));
    const rz = terrain.regionOf(Math.floor(terrain.spawn.z / M));
    const trees = [-1, 0, 1]
      .flatMap((dx) =>
        [-1, 0, 1].map((dz) => terrain.objectsIn(rx + dx, rz + dz)),
      )
      .flat()
      .filter((o) => o.kind === ObjectKind.tree);
    expect(trees.length).toBeGreaterThan(1);
    const [felled, standing] = trees;
    const world = new PhysicsWorld(terrain);
    const set = new EntitySet();
    set.attach(world);
    const trunk = (o: (typeof trees)[number]) =>
      world.inCollider(o.x * M, Math.floor((o.groundQ / ONE) * M) + M, o.z * M);

    expect(trunk(felled)).toBe(true);
    expect(set.harvest(felled.id)).toBe(true);
    expect(trunk(felled)).toBe(false);
    expect(trunk(standing)).toBe(true);
  });
});
