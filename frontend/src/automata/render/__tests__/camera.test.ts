import { describe, expect, it } from "vitest";

import { Camera, fovFromHorizontal } from "../camera";
import { forward, transform, viewRotation } from "../math";

// the renderer itself needs WebGPU, which jsdom lacks; its math does not
describe("camera math", () => {
  it("looks north at yaw 0 and east at a quarter turn", () => {
    const [nx, , nz] = forward(0, 0);
    expect(nx).toBeCloseTo(0);
    expect(nz).toBeCloseTo(-1);
    const [ex, , ez] = forward(Math.PI / 2, 0);
    expect(ex).toBeCloseTo(1);
    expect(ez).toBeCloseTo(0);
  });

  it("puts what is ahead on the camera's -z axis and east to the right at yaw 0", () => {
    const view = viewRotation(0, 0);
    const [, , aheadZ] = transform(view, 0, 0, -5);
    expect(aheadZ).toBeCloseTo(-5);
    const [rightX] = transform(view, 1, 0, 0);
    expect(rightX).toBeCloseTo(1);
  });

  it("projects a point ahead to the centre and one behind to nothing", () => {
    const camera = new Camera();
    camera.x = 8000; // far from the origin: positions are camera-relative
    camera.z = -12000;
    camera.yaw = Math.PI / 2; // east
    const viewProjection = camera.viewProjection(800 / 600);

    const ahead = camera.project(
      viewProjection,
      { x: 8010, y: camera.y, z: -12000 },
      800,
      600,
    );
    expect(ahead?.x).toBeCloseTo(400);
    expect(ahead?.y).toBeCloseTo(300);

    const behind = camera.project(
      viewProjection,
      { x: 7990, y: camera.y, z: -12000 },
      800,
      600,
    );
    expect(behind).toBeNull();
  });

  it("turns a horizontal field of view into the vertical one (Task 7b)", () => {
    const degrees = (radians: number) => (radians * 180) / Math.PI;
    expect(degrees(fovFromHorizontal(90, 1))).toBeCloseTo(90);
    // 90° across a 16:9 view is about 59° high
    expect(degrees(fovFromHorizontal(90, 16 / 9))).toBeCloseTo(58.72, 1);
    // a very tall window is capped
    expect(degrees(fovFromHorizontal(110, 0.2))).toBeCloseTo(120);
  });

  it("shows a point to the left of the heading on the left half", () => {
    const camera = new Camera();
    const viewProjection = camera.viewProjection(1);
    // facing north, west (-x) is left
    const left = camera.project(
      viewProjection,
      { x: -2, y: camera.y, z: -10 },
      100,
      100,
    );
    expect(left?.x).toBeLessThan(50);
  });
});
