import { afterEach, describe, expect, it } from "vitest";

import { FirstPersonControls } from "../FirstPersonControls";

describe("FirstPersonControls walking (#105)", () => {
  let controls: FirstPersonControls | null = null;

  afterEach(() => {
    controls?.dispose();
    controls = null;
  });

  // keys count only while the pointer is locked to the canvas
  function locked(): FirstPersonControls {
    const canvas = document.createElement("canvas");
    // jsdom has no pointer lock
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => canvas,
    });
    Object.defineProperty(document, "exitPointerLock", {
      configurable: true,
      value: () => {},
    });
    controls = new FirstPersonControls(canvas);
    return controls;
  }

  function hold(code: string): void {
    window.dispatchEvent(new KeyboardEvent("keydown", { code }));
  }

  it("walks north at 5 m/s facing north, east to the right", () => {
    const fps = locked();
    hold("KeyW");
    fps.update(1);
    expect(fps.x).toBeCloseTo(0);
    expect(fps.z).toBeCloseTo(-5);

    window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW" }));
    hold("KeyD");
    fps.update(1);
    expect(fps.x).toBeCloseTo(5);
  });

  it("sprints at 8 m/s and is not faster diagonally", () => {
    const fps = locked();
    hold("KeyW");
    hold("KeyD");
    hold("ShiftLeft");
    fps.update(1);
    expect(Math.hypot(fps.x, fps.z)).toBeCloseTo(8);
  });

  it("turns with the mouse while locked, clockwise to the right", () => {
    const fps = locked();
    const event = new MouseEvent("mousemove", { bubbles: true });
    Object.defineProperties(event, {
      movementX: { value: 400 },
      movementY: { value: 0 },
    });
    document.dispatchEvent(event);
    expect(fps.yaw).toBeCloseTo(400 * 0.0025);
  });
});
