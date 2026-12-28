import { type GridCell } from "../../src/grid/cells";
import { clearLevel, planDrag } from "../../src/grid/drag";
import { EntitySet } from "../../src/grid/entities";
import { runShape } from "../../src/grid/runs";
import { UNIT } from "../../src/physics/world";
import { Fixture } from "./worldFixture";

// Belts over uneven ground (Stage 3 Task 5): seeded gentle terrain, free
// ends on the ground. The plan holds for most of them, with slopes within
// 1:2 and the belt out of the ground at every support.

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("belts over uneven ground", () => {
  it("find their way over 400 seeded grounds", () => {
    const codes = new Map<string, number>();
    for (let seed = 1; seed <= 400; seed++) {
      const next = random(seed);
      const [a, b, c] = [next() * 6, next() * 6, 8 + next()];
      // up to 1.2 m high, at slopes up to about 15 %
      const world = new Fixture(
        (x, z) => c + 0.8 * Math.sin(x / 9 + a) + 0.4 * Math.sin(z / 7 + b),
      );
      const cell = (x: number, z: number): GridCell => ({
        x,
        y: clearLevel(world, x, z),
        z,
      });
      const from = cell(0, 0);
      const to = cell(
        10 + Math.floor(next() * 50),
        next() < 0.5 ? 0 : 5 + Math.floor(next() * 30),
      );
      const plan = planDrag(
        { kind: "beltT1", from, to, first: next() < 0.5 ? "x" : "z" },
        {
          world,
          entities: new EntitySet(),
          eye: { x: to.x * UNIT, y: (to.y + 2) * UNIT, z: to.z * UNIT },
          bodies: [],
          teamId: 1,
        },
      );
      const code = plan.ok ? "ok" : plan.code;
      codes.set(code, (codes.get(code) ?? 0) + 1);
      if (!plan.ok) continue;
      for (const piece of plan.pieces) {
        if (piece.kind === "beltT1") {
          const run = runShape(piece.config);
          expect(run).not.toBeNull();
          continue;
        }
        const { x, y, z } = piece.cell;
        const surface = y + piece.height - 0.5;
        const ground = Math.max(
          world.height(x, z),
          world.height(x + 1, z),
          world.height(x, z + 1),
          world.height(x + 1, z + 1),
        );
        expect(surface).toBeGreaterThanOrEqual(ground - 0.001);
        // no towers on nearly flat ground
        expect(piece.height).toBeLessThanOrEqual(4);
      }
    }
    expect(codes.get("ok") ?? 0).toBeGreaterThan(380);
  });
});
