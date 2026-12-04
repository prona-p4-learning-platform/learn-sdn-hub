import { afterEach, describe, expect, it, vi } from "vitest";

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

  // a mouse move at a time in ms (jsdom's own timeStamp is the wall clock)
  function move(x: number, y = 0, at = 0): void {
    const event = new MouseEvent("mousemove", { bubbles: true });
    Object.defineProperties(event, {
      movementX: { value: x },
      movementY: { value: y },
      timeStamp: { value: at },
    });
    document.dispatchEvent(event);
  }

  it("turns with the mouse while locked, clockwise to the right", () => {
    const fps = locked();
    move(100);
    expect(fps.yaw).toBeCloseTo(100 * 0.0025);
  });

  it("drops a single implausibly large move, as Windows reports now and then", () => {
    const fps = locked();
    for (let i = 1; i <= 5; i++) move(10, 0, i * 8);
    move(1257, 0, 48); // would turn the view by 180°
    expect(fps.yaw).toBeCloseTo(50 * 0.0025);
    move(10, 0, 56);
    expect(fps.yaw).toBeCloseTo(60 * 0.0025);
  });

  it("drops a large move after standing still, also after a fast turn", () => {
    const fps = locked();
    for (let i = 1; i <= 5; i++) move(140, 0, i * 8);
    // under 8 times the average of the turn, but that has faded after 2 s
    move(-600, 0, 2_000);
    expect(fps.yaw).toBeCloseTo(700 * 0.0025);
  });

  it("lets a fast turn through as it speeds up", () => {
    const fps = locked();
    let at = 0;
    for (const x of [20, 60, 120, 200, 300]) move(x, 0, (at += 16));
    expect(fps.yaw).toBeCloseTo(700 * 0.0025);
  });

  it("counts the second large move in a row, so a stall cannot stop turning", () => {
    const fps = locked();
    move(1000, 0, 16);
    expect(fps.yaw).toBe(0);
    move(1000, 0, 32);
    expect(fps.yaw).toBeCloseTo(1000 * 0.0025);
  });

  describe("capturing the mouse", () => {
    function free(requestPointerLock: (options?: unknown) => Promise<void>) {
      const canvas = document.createElement("canvas");
      Object.defineProperty(document, "pointerLockElement", {
        configurable: true,
        get: () => null,
      });
      Object.defineProperty(canvas, "requestPointerLock", {
        value: requestPointerLock,
      });
      controls = new FirstPersonControls(canvas);
      canvas.click();
    }

    it("asks for raw mouse movement", async () => {
      const request = vi.fn(() => Promise.resolve());
      free(request);
      await vi.waitFor(() => expect(request).toHaveBeenCalled());
      expect(request).toHaveBeenCalledWith({ unadjustedMovement: true });
      expect(request).toHaveBeenCalledTimes(1);
    });

    it("falls back to the plain lock where raw movement is unsupported", async () => {
      const request = vi.fn((options?: unknown) =>
        options === undefined
          ? Promise.resolve()
          : Promise.reject(new DOMException("no raw", "NotSupportedError")),
      );
      free(request);
      await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
      expect(request).toHaveBeenLastCalledWith();
    });

    it("does not ask again when the browser refuses for another reason", async () => {
      const request = vi.fn(() =>
        Promise.reject(new DOMException("too soon", "SecurityError")),
      );
      free(request);
      await vi.waitFor(() => expect(request).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(request).toHaveBeenCalledTimes(1);
    });
  });
});
