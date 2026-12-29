import { describe, expect, it } from "vitest";

import { type PingWorld, pingPoint } from "../pinging";

// where V sets a ping (Stage 3 Task 9, #252)

const M = 256;

// flat ground at a height, and open water over it below 0
function world(ground: number): PingWorld {
  return {
    solid: (_x, y) => y <= ground * M,
    waterDepth: () => Math.max(0, -ground * M),
  };
}

const down45 = [Math.SQRT1_2, -Math.SQRT1_2, 0] as const;

describe("pingPoint", () => {
  it("is on the ground under the crosshair", () => {
    const at = pingPoint([0, 10, 0], down45, world(0), 384);
    expect(at?.x).toBeCloseTo(10, 0);
    expect(at?.y).toBeCloseTo(0, 0);
    expect(at?.z).toBe(0);
  });

  it("is on what stands in the way, in a cave under a lake too", () => {
    const cave: PingWorld = {
      solid: (x) => x >= 5 * M,
      waterDepth: () => 8 * M,
    };
    const at = pingPoint([0, -90, 0], [1, 0, 0], cave, 384);
    expect(at?.x).toBeCloseTo(5, 0);
    expect(at?.y).toBe(-90);
  });

  it("is on the water, not under it", () => {
    const at = pingPoint([0, 10, 0], down45, world(-30), 384);
    expect(at?.x).toBeCloseTo(10, 0);
    expect(at?.y).toBeCloseTo(0, 0);
  });

  it("does not exist in the sky or beyond the view distance", () => {
    expect(pingPoint([0, 10, 0], [0, 1, 0], world(0), 384)).toBeNull();
    expect(pingPoint([0, 100, 0], [0, -1, 0], world(0), 64)).toBeNull();
  });
});
