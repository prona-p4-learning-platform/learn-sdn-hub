import { describe, expect, it } from "vitest";

import { PLACEHOLDER_FLOATS, placeholders } from "../placeholders";

// #111: a placeholder model per kind, built in code

describe("placeholders", () => {
  it("gives every kind whole triangles with unit normals", () => {
    const models = placeholders();
    expect(Object.keys(models).sort()).toEqual([
      "branch",
      "deposit",
      "rock",
      "seal",
      "sealedWreck",
      "stone",
      "tree",
      "vault",
      "wall",
      "wreck",
    ]);
    for (const vertices of Object.values(models)) {
      const count = vertices.length / PLACEHOLDER_FLOATS;
      expect(Number.isInteger(count)).toBe(true);
      expect(count % 3).toBe(0);
      expect(count).toBeGreaterThan(0);
      for (let v = 0; v < count; v++) {
        const n = vertices.subarray(
          v * PLACEHOLDER_FLOATS + 3,
          v * PLACEHOLDER_FLOATS + 6,
        );
        expect(Math.abs(Math.hypot(n[0], n[1], n[2]) - 1)).toBeLessThan(1e-5);
        const tint = vertices[v * PLACEHOLDER_FLOATS + 9];
        expect([0, 1]).toContain(tint);
      }
    }
  });
});
