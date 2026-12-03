import { afterEach, describe, expect, it } from "vitest";

import { FirstPersonControls } from "../FirstPersonControls";

// keys to the movement wanted (#105, #207-#212); world/movement.ts moves

describe("FirstPersonControls", () => {
  let controls: FirstPersonControls | null = null;

  afterEach(() => {
    controls?.dispose();
    controls = null;
  });

  // keys count only while the pointer is locked to the canvas
  function locked(canFly = false): FirstPersonControls {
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
    controls = new FirstPersonControls(canvas, () => {}, canFly);
    return controls;
  }

  function hold(code: string): void {
    window.dispatchEvent(new KeyboardEvent("keydown", { code }));
  }

  function release(code: string): void {
    window.dispatchEvent(new KeyboardEvent("keyup", { code }));
  }

  it("maps W A S D to ahead and right", () => {
    const fps = locked();
    hold("KeyW");
    hold("KeyD");
    expect(fps.wanted()).toEqual(
      expect.objectContaining({ ahead: 1, right: 1 }),
    );
    release("KeyW");
    hold("KeyS");
    hold("KeyA");
    expect(fps.wanted()).toEqual(
      expect.objectContaining({ ahead: -1, right: 0 }),
    );
  });

  it("sprints with Shift, jumps with Space and crouches with C (#207, #208)", () => {
    const fps = locked();
    hold("ShiftLeft");
    hold("Space");
    hold("KeyC");
    expect(fps.wanted()).toEqual(
      expect.objectContaining({
        sprint: true,
        jump: true,
        crouch: true,
        fly: false,
        rise: false,
        sink: false,
      }),
    );
  });

  it("lets only platform admins fly with F, Space up and C down (#212)", () => {
    const student = locked(false);
    hold("KeyF");
    expect(student.wanted().fly).toBe(false);
    student.dispose();

    const admin = locked(true);
    hold("KeyF");
    release("KeyF");
    hold("Space");
    expect(admin.wanted()).toEqual(
      expect.objectContaining({ fly: true, rise: true, sink: false }),
    );
    hold("KeyF"); // F again lands
    expect(admin.wanted().fly).toBe(false);
  });

  it("ignores keys while the pointer is free", () => {
    const canvas = document.createElement("canvas");
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => null,
    });
    controls = new FirstPersonControls(canvas);
    hold("KeyW");
    expect(controls.wanted().ahead).toBe(0);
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
