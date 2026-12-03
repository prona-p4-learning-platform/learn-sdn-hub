import { describe, expect, it } from "vitest";

import { boxInFrustum, frustumPlanes } from "../frustum";
import { multiply, perspective, viewRotation } from "../math";

describe("frustum", () => {
  // looking north (-z), level
  const planes = frustumPlanes(
    multiply(perspective(Math.PI / 2, 1, 0.1, 500), viewRotation(0, 0)),
  );

  it("sees boxes ahead and not behind or beyond the far plane", () => {
    expect(boxInFrustum(planes, -1, -1, -20, 1, 1, -10)).toBe(true);
    expect(boxInFrustum(planes, -1, -1, 10, 1, 1, 20)).toBe(false);
    expect(boxInFrustum(planes, -1, -1, -900, 1, 1, -600)).toBe(false);
    expect(boxInFrustum(planes, 100, -1, -20, 110, 1, -10)).toBe(false);
  });

  it("sees a box that only touches the view", () => {
    expect(boxInFrustum(planes, -50, -50, -40, 50, 50, 40)).toBe(true);
  });
});
