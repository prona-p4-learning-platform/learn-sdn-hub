import { ONE } from "../../src/math/fixed";
import {
  type CheckState,
  FLAG_CROUCHED,
  checkMove,
  startCheck,
} from "../../src/physics/check";
import {
  type Body,
  NO_INPUT,
  bodyAt,
  stepBody,
} from "../../src/physics/movement";
import { PhysicsWorld } from "../../src/physics/world";
import { ObjectKind } from "../../src/gen/objects";
import { createTerrain } from "../../src/terrain/terrain";
import { DEFAULT_SETTINGS } from "../../src/world/settings";
import { M } from "./field";

// movement on a real world (seed 42): the cached sampler agrees with the
// terrain's, and what the client predicts the server accepts

const terrain = createTerrain({ seed: 42, ...DEFAULT_SETTINGS }, 1);
const radius = terrain.plan.radius * M;

describe("movement on a generated world", () => {
  it("samples the same density as the terrain", () => {
    const world = new PhysicsWorld(terrain, 8);
    for (let i = 0; i < 200; i++) {
      const px = ((i * 7919) % 20_000) - 10_000;
      const py = ((i * 104_729) % 12_000) - 4000;
      const pz = ((i * 1_299_709) % 20_000) - 10_000;
      expect(world.sampleQ(px, py, pz)).toBe(
        terrain.sampleDensityQ(px, py, pz),
      );
    }
  });

  it("keeps the most recently used blocks", () => {
    const world = new PhysicsWorld(terrain, 2);
    world.densityQ(0, 0, 0);
    world.densityQ(20, 0, 0);
    world.densityQ(0, 0, 0); // used again: the block at 20 is now the oldest
    world.densityQ(40, 0, 0);
    expect(world.cachedBlocks).toBe(2);
    expect(world.cachedKeys()).toEqual(["0,0,0", "2,0,0"]);
  });

  it("is blocked by trunks, not by loose stones (#205)", () => {
    // objects stand on whole metres
    const world = new PhysicsWorld(terrain);
    const rx = terrain.regionOf(Math.floor(terrain.spawn.x / M));
    const rz = terrain.regionOf(Math.floor(terrain.spawn.z / M));
    const objects = [-1, 0, 1].flatMap((dx) =>
      [-1, 0, 1].flatMap((dz) => terrain.objectsIn(rx + dx, rz + dz)),
    );
    const tree = objects.find((o) => o.kind === ObjectKind.tree);
    const stone = objects.find((o) => o.kind === ObjectKind.stone);
    if (!tree || !stone) throw new Error("no tree or stone near the spawn");
    const at = (o: { x: number; z: number; groundQ: number }) =>
      [o.x * M, Math.floor(o.groundQ / (ONE / M)) + M, o.z * M] as const;
    expect(world.inCollider(...at(tree))).toBe(true);
    expect(world.inCollider(...at(stone))).toBe(false);
  });

  it("accepts every predicted move around the spawn", () => {
    const world = new PhysicsWorld(terrain);
    const { spawn } = terrain;
    const directions = [
      [ONE, 0],
      [0, ONE],
      [-ONE, 0],
      [0, -ONE],
      [46_341, 46_341],
      [-46_341, 46_341],
    ];
    let moves = 0;
    let started = performance.now();
    let stepMs = 0;
    for (const [wishX, wishZ] of directions) {
      for (const style of ["sprint", "crouch", "jump"] as const) {
        let body: Body = bodyAt(spawn.x, spawn.y, spawn.z);
        let state: CheckState = startCheck(body.x, body.y, body.z, 0);
        const input = {
          ...NO_INPUT,
          wishX,
          wishZ,
          sprint: style === "sprint",
          crouch: style === "crouch",
          jump: style === "jump",
        };
        for (let t = 0; t < 8000; t += 50) {
          started = performance.now();
          body = stepBody(world, body, input, 50, radius);
          stepMs += performance.now() - started;
          const checked = checkMove(
            world,
            state,
            {
              x: body.x,
              y: body.y,
              z: body.z,
              flags: body.crouched ? FLAG_CROUCHED : 0,
              correction: state.correction,
            },
            state.atMs + 50,
            radius,
            false,
          );
          if (!checked.accepted) {
            throw new Error(
              `${style} towards ${wishX},${wishZ} at ${t} ms: ${checked.reason} at ${body.x / M},${body.y / M},${body.z / M}`,
            );
          }
          state = checked.state;
          moves++;
        }
        // it got somewhere
        const moved = Math.hypot(body.x - spawn.x, body.z - spawn.z) / M;
        expect(moved).toBeGreaterThan(style === "crouch" ? 5 : 20);
      }
    }
    // a frame of prediction stays cheap (jest is several times slower
    // than a browser)
    expect(stepMs / moves).toBeLessThan(2);
  });
});
