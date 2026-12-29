import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_USER_SETTINGS } from "@learn-sdn-hub/automata-core";

import {
  type ControlAction,
  FirstPersonControls,
  type HotbarChange,
} from "../FirstPersonControls";

// keys to the movement wanted (#105, #207-#212); world/movement.ts moves

describe("FirstPersonControls", () => {
  let controls: FirstPersonControls | null = null;

  afterEach(() => {
    controls?.dispose();
    controls = null;
  });

  // keys count only while the pointer is locked to the canvas
  function locked(
    canFly = false,
    onHotbar: (change: HotbarChange) => void = () => {},
  ): FirstPersonControls {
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
    controls = new FirstPersonControls(canvas, () => {}, canFly, onHotbar);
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

  describe("the player's settings (Task 7b, #138, #211)", () => {
    const settings = (changes: Partial<typeof DEFAULT_USER_SETTINGS> = {}) => ({
      ...DEFAULT_USER_SETTINGS,
      keys: { ...DEFAULT_USER_SETTINGS.keys },
      ...changes,
    });

    it("moves with a rebound key and no longer with the old one", () => {
      const fps = locked();
      const rebound = settings();
      rebound.keys.forward = "KeyI";
      fps.configure(rebound);
      hold("KeyW");
      expect(fps.wanted().ahead).toBe(0);
      hold("KeyI");
      expect(fps.wanted().ahead).toBe(1);
    });

    it("sprints with either Shift", () => {
      const fps = locked();
      hold("ShiftRight");
      expect(fps.wanted().sprint).toBe(true);
    });

    it("toggles sprint and crouch when set to toggle", () => {
      const fps = locked();
      fps.configure(settings({ sprint: "toggle", crouch: "toggle" }));
      hold("ShiftLeft");
      release("ShiftLeft");
      hold("KeyC");
      release("KeyC");
      expect(fps.wanted()).toEqual(
        expect.objectContaining({ sprint: true, crouch: true }),
      );
      hold("ShiftLeft"); // a second press turns it off
      expect(fps.wanted().sprint).toBe(false);
    });

    it("ignores the key repeat when toggling", () => {
      const fps = locked();
      fps.configure(settings({ crouch: "toggle" }));
      hold("KeyC");
      window.dispatchEvent(
        new KeyboardEvent("keydown", { code: "KeyC", repeat: true }),
      );
      expect(fps.wanted().crouch).toBe(true);
    });

    it("turns twice as fast at sensitivity 100", () => {
      const fps = locked();
      fps.configure(settings({ mouseSensitivity: 100 }));
      move(100);
      expect(fps.yaw).toBeCloseTo(100 * 0.005);
    });
  });

  describe("capturing the mouse", () => {
    function free(
      requestPointerLock: (options?: unknown) => Promise<void>,
      click = true,
    ) {
      const canvas = document.createElement("canvas");
      Object.defineProperty(document, "pointerLockElement", {
        configurable: true,
        get: () => null,
      });
      Object.defineProperty(canvas, "requestPointerLock", {
        value: requestPointerLock,
      });
      controls = new FirstPersonControls(canvas);
      if (click) canvas.click();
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

    it("takes the mouse again on request, as when the inventory closes (Task 3)", async () => {
      const request = vi.fn(() => Promise.resolve());
      free(request, false);
      expect(request).not.toHaveBeenCalled();
      controls?.capture();
      await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
      expect(request).toHaveBeenCalledWith({ unadjustedMovement: true });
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

  it("picks a hotbar slot with 1-8 and steps with the wheel (Stage 3 Task 1)", () => {
    const changes: HotbarChange[] = [];
    locked(false, (change) => changes.push(change));
    hold("Digit1");
    hold("Digit8");
    hold("Digit9"); // no ninth slot
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: -3 }));
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 0 }));
    expect(changes).toEqual([
      { slot: 0 },
      { slot: 7 },
      { step: 1 },
      { step: -1 },
    ]);
  });

  it("passes the build keys and the right button on (Task 4)", () => {
    const actions: ControlAction[] = [];
    const canvas = document.createElement("canvas");
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => canvas,
    });
    controls = new FirstPersonControls(
      canvas,
      () => {},
      false,
      () => {},
      (action) => actions.push(action),
    );
    hold("KeyR");
    hold("KeyX");
    hold("KeyQ"); // the build menu is the world view's key
    document.dispatchEvent(new MouseEvent("mousedown", { button: 2 }));
    document.dispatchEvent(new MouseEvent("mousedown", { button: 0 }));
    document.dispatchEvent(new MouseEvent("mouseup", { button: 0 }));
    expect(actions).toEqual(["rotate", "remove", "cancel", "press", "release"]);
    // the remove key comes up, once; then the mouse is freed while it is down
    release("KeyX");
    release("KeyX");
    hold("KeyX");
    window.dispatchEvent(new Event("blur"));
    release("KeyX");
    expect(actions.slice(5)).toEqual(["removeUp", "remove", "removeCancel"]);
  });

  it("passes the drop and the ping key on, once per press (Tasks 6 and 9)", () => {
    const actions: ControlAction[] = [];
    const canvas = document.createElement("canvas");
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => canvas,
    });
    controls = new FirstPersonControls(
      canvas,
      () => {},
      false,
      () => {},
      (action) => actions.push(action),
    );
    hold("KeyG");
    window.dispatchEvent(
      new KeyboardEvent("keydown", { code: "KeyG", repeat: true }),
    );
    hold("KeyV");
    window.dispatchEvent(
      new KeyboardEvent("keydown", { code: "KeyV", repeat: true }),
    );
    expect(actions).toEqual(["drop", "ping"]);
  });

  it("ignores hotbar keys and the wheel while the mouse is free", () => {
    const changes: HotbarChange[] = [];
    const canvas = document.createElement("canvas");
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => null,
    });
    controls = new FirstPersonControls(
      canvas,
      () => {},
      false,
      (change) => changes.push(change),
    );
    hold("Digit2");
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
    expect(changes).toEqual([]);
  });
});
