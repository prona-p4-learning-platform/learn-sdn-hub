// First-person controls (GDD section 13): click to lock the pointer, mouse
// look, and the keys held, which world/movement.ts turns into movement:
// W A S D walk, Shift sprints (#105, #207), Space jumps, C crouches (#208),
// and F toggles flying for platform admins (#212), where Space rises and C
// sinks. Esc frees the mouse (the browser's own pointer-lock key). Keys are
// read by their physical position (KeyboardEvent.code), so the layout does
// not matter. The player's settings (Task 7b, #138, #211) rebind the keys,
// make sprint and crouch toggle instead of hold, and set the mouse
// sensitivity; configure() applies them at once. The keys 1-8 pick a hotbar
// slot and the wheel steps through the hotbar (Stage 3 Task 1); onHotbar
// passes those on. The interact key (E) and the left mouse button, pressed
// and released under pointer lock, go to onAction (Task 3, #113); freeing
// the mouse releases the button. capture() takes the mouse again when a
// window over the world closes (the inventory, the map). Task 4 adds the
// rotate (R) and remove (X) keys and the right button, which stops
// building; the build menu key is the world view's, like the inventory's.
// Task 5 also passes on the remove key coming up (a tap on a belt takes one
// metre, holding it more), or the mouse being freed while it is down. Task
// 6 adds the drop key (G); the right button also plants a sapling in hand.
// Task 9 adds the ping key (V); the chat key is the world view's.
//
// Mouse look reads raw movement where the browser offers it
// (unadjustedMovement). Under pointer lock on Windows, browsers now and then
// report a single move of up to about half the window, which turned the view
// by up to 180°: a move larger than SPIKE_MIN_PX and SPIKE_FACTOR times the
// recent average is dropped, but never two in a row, so a real fast turn
// after a stall still counts (2026-12-04 entry in docs/automata/decisions.md).

import {
  DEFAULT_USER_SETTINGS,
  type HoldMode,
  type KeyAction,
  type UserSettings,
  sameKey,
} from "@learn-sdn-hub/automata-core";

import type { WantedMove } from "../world/movement";

// radians per pixel at sensitivity 50, the middle of 1-100
const BASE_SENSITIVITY = 0.0025;
const MAX_PITCH = (89 * Math.PI) / 180;
export const SPIKE_MIN_PX = 150;
export const SPIKE_FACTOR = 8;
const RECENT_WEIGHT = 0.2; // of each move in the recent average
const RECENT_MS = 100; // the average fades over this time while still

export type ControlSettings = Pick<
  UserSettings,
  "keys" | "sprint" | "crouch" | "mouseSensitivity"
>;

// a hotbar slot picked with 1-8 (0-7), or a step of the wheel
export type HotbarChange = { slot: number } | { step: 1 | -1 };

// the interact key, the gathering button going down and up, and the
// build mode's keys and the right button (Task 4)
export type ControlAction =
  | "interact"
  | "press"
  | "release"
  | "rotate"
  | "remove"
  | "removeUp"
  | "removeCancel"
  | "drop"
  | "ping"
  | "cancel";

const HOTBAR_KEY = /^Digit([1-8])$/;

export class FirstPersonControls {
  yaw = 0; // compass heading
  pitch = 0;
  flying = false;

  private readonly pressed = new Set<string>();
  private keys: Record<KeyAction, string> = { ...DEFAULT_USER_SETTINGS.keys };
  private sprintMode: HoldMode = DEFAULT_USER_SETTINGS.sprint;
  private crouchMode: HoldMode = DEFAULT_USER_SETTINGS.crouch;
  private sensitivity = BASE_SENSITIVITY;
  // sprint and crouch switched on in toggle mode
  private sprintOn = false;
  private crouchOn = false;
  // the size of recent mouse moves in pixels, and when the last one came
  private recentMove = 0;
  private lastMoveAt = 0;
  private droppedLast = false;
  private buttonDown = false; // the left button, under pointer lock
  private removeDown = false; // the remove key, under pointer lock

  constructor(
    private readonly element: HTMLElement,
    private readonly onLockChange: (locked: boolean) => void = () => {},
    private readonly canFly = false, // platform admins (#212)
    private readonly onHotbar: (change: HotbarChange) => void = () => {},
    private readonly onAction: (action: ControlAction) => void = () => {},
  ) {
    element.addEventListener("click", this.lock);
    document.addEventListener("mousedown", this.mouseDown);
    document.addEventListener("mouseup", this.mouseUp);
    document.addEventListener("pointerlockchange", this.lockChanged);
    document.addEventListener("mousemove", this.mouseMoved);
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.release);
    window.addEventListener("wheel", this.wheel);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.element;
  }

  configure(settings: ControlSettings): void {
    this.keys = { ...settings.keys };
    if (settings.sprint !== this.sprintMode) this.sprintOn = false;
    if (settings.crouch !== this.crouchMode) this.crouchOn = false;
    this.sprintMode = settings.sprint;
    this.crouchMode = settings.crouch;
    this.sensitivity = (BASE_SENSITIVITY * settings.mouseSensitivity) / 50;
  }

  face(yaw: number): void {
    this.yaw = yaw;
    this.pitch = 0;
  }

  // what the keys held ask for now
  wanted(): WantedMove {
    const held = (action: KeyAction) => this.held(action);
    const crouchKey = held("crouch");
    return {
      ahead: (held("forward") ? 1 : 0) - (held("back") ? 1 : 0),
      right: (held("right") ? 1 : 0) - (held("left") ? 1 : 0),
      yaw: this.yaw,
      sprint: this.sprintMode === "toggle" ? this.sprintOn : held("sprint"),
      crouch: this.crouchMode === "toggle" ? this.crouchOn : crouchKey,
      jump: held("jump"),
      fly: this.flying,
      rise: this.flying && held("jump"),
      // flying sinks while the crouch key is held, toggle or not
      sink: this.flying && crouchKey,
    };
  }

  // takes the mouse again, as after the inventory or the map closed by a
  // key or a click; the browser refuses it without such a gesture (Esc is
  // none), and the world menu shows then
  capture(): void {
    this.lock();
  }

  dispose(): void {
    this.element.removeEventListener("click", this.lock);
    document.removeEventListener("mousedown", this.mouseDown);
    document.removeEventListener("mouseup", this.mouseUp);
    document.removeEventListener("pointerlockchange", this.lockChanged);
    document.removeEventListener("mousemove", this.mouseMoved);
    window.removeEventListener("keydown", this.keyDown);
    window.removeEventListener("keyup", this.keyUp);
    window.removeEventListener("blur", this.release);
    window.removeEventListener("wheel", this.wheel);
    if (this.locked) document.exitPointerLock();
  }

  private readonly lock = (): void => {
    if (this.locked) return;
    // browsers refuse a new lock shortly after the user left one with Esc;
    // the next click tries again. Without raw movement on this platform,
    // the plain lock.
    this.element
      .requestPointerLock({ unadjustedMovement: true })
      .catch((err: unknown) =>
        err instanceof DOMException && err.name === "NotSupportedError"
          ? this.element.requestPointerLock()
          : undefined,
      )
      .catch(() => {});
  };

  private held(action: KeyAction): boolean {
    const key = this.keys[action];
    for (const code of this.pressed) if (sameKey(code, key)) return true;
    return false;
  }

  private is(code: string, action: KeyAction): boolean {
    return sameKey(code, this.keys[action]);
  }

  private readonly lockChanged = (): void => {
    if (!this.locked) this.release();
    this.recentMove = 0;
    this.droppedLast = false;
    this.onLockChange(this.locked);
  };

  private readonly mouseMoved = (event: MouseEvent): void => {
    if (!this.locked) return;
    const size = Math.hypot(event.movementX, event.movementY);
    const still = Math.max(0, event.timeStamp - this.lastMoveAt);
    const recent = this.recentMove * Math.exp(-still / RECENT_MS);
    if (
      !this.droppedLast &&
      size > SPIKE_MIN_PX &&
      size > SPIKE_FACTOR * recent
    ) {
      this.droppedLast = true; // a spike, see the top of the file
      return;
    }
    this.droppedLast = false;
    this.recentMove = recent + (size - recent) * RECENT_WEIGHT;
    this.lastMoveAt = event.timeStamp;

    const turn = 2 * Math.PI;
    this.yaw =
      (((this.yaw + event.movementX * this.sensitivity) % turn) + turn) % turn;
    this.pitch = Math.max(
      -MAX_PITCH,
      Math.min(MAX_PITCH, this.pitch - event.movementY * this.sensitivity),
    );
  };

  private readonly keyDown = (event: KeyboardEvent): void => {
    if (!this.locked) return;
    if (!event.repeat) {
      if (this.is(event.code, "fly") && this.canFly) this.flying = !this.flying;
      if (this.is(event.code, "sprint")) this.sprintOn = !this.sprintOn;
      if (this.is(event.code, "crouch")) this.crouchOn = !this.crouchOn;
      const digit = HOTBAR_KEY.exec(event.code);
      if (digit) this.onHotbar({ slot: Number(digit[1]) - 1 });
      if (this.is(event.code, "interact")) this.onAction("interact");
      if (this.is(event.code, "rotate")) this.onAction("rotate");
      if (this.is(event.code, "drop")) this.onAction("drop");
      if (this.is(event.code, "ping")) this.onAction("ping");
      if (this.is(event.code, "remove")) {
        this.removeDown = true;
        this.onAction("remove");
      }
    }
    // Space would scroll the page behind the canvas
    if (this.is(event.code, "jump")) event.preventDefault();
    this.pressed.add(event.code);
  };

  private readonly keyUp = (event: KeyboardEvent): void => {
    this.pressed.delete(event.code);
    if (this.removeDown && this.is(event.code, "remove")) {
      this.removeDown = false;
      this.onAction("removeUp");
    }
  };

  private readonly wheel = (event: WheelEvent): void => {
    if (!this.locked || event.deltaY === 0) return;
    this.onHotbar({ step: event.deltaY > 0 ? 1 : -1 });
  };

  // the left button gathers while it is held under pointer lock; the
  // click that takes the lock does not count
  private readonly mouseDown = (event: MouseEvent): void => {
    if (this.locked && event.button === 2) this.onAction("cancel");
    if (!this.locked || event.button !== 0 || this.buttonDown) return;
    this.buttonDown = true;
    this.onAction("press");
  };

  private readonly mouseUp = (event: MouseEvent): void => {
    if (event.button !== 0 || !this.buttonDown) return;
    this.buttonDown = false;
    this.onAction("release");
  };

  // a toggled sprint or crouch ends with the lock, like a held key, and so
  // does the held button
  private readonly release = (): void => {
    this.pressed.clear();
    this.sprintOn = false;
    this.crouchOn = false;
    if (this.removeDown) {
      this.removeDown = false;
      this.onAction("removeCancel");
    }
    if (this.buttonDown) {
      this.buttonDown = false;
      this.onAction("release");
    }
  };
}
