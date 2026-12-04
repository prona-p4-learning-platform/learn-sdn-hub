// First-person controls (GDD section 13): click to lock the pointer, mouse
// look, and the keys held, which world/movement.ts turns into movement:
// W A S D walk, Shift sprints (#105, #207), Space jumps, C crouches (#208),
// and F toggles flying for platform admins (#212), where Space rises and C
// sinks. Esc frees the mouse (the browser's own pointer-lock key). Keys are
// read by their physical position (KeyboardEvent.code), so the layout does
// not matter. Sprint and crouch are held until the settings menu adds
// toggling (Task 7, #211); rebinding comes with it (#138).
//
// Mouse look reads raw movement where the browser offers it
// (unadjustedMovement). Under pointer lock on Windows, browsers now and then
// report a single move of up to about half the window, which turned the view
// by up to 180°: a move larger than SPIKE_MIN_PX and SPIKE_FACTOR times the
// recent average is dropped, but never two in a row, so a real fast turn
// after a stall still counts (2026-12-04 entry in docs/automata/decisions.md).

import type { WantedMove } from "../world/movement";

const MOUSE_SENSITIVITY = 0.0025; // radians per pixel
const MAX_PITCH = (89 * Math.PI) / 180;
export const SPIKE_MIN_PX = 150;
export const SPIKE_FACTOR = 8;
const RECENT_WEIGHT = 0.2; // of each move in the recent average
const RECENT_MS = 100; // the average fades over this time while still

export const KEYS = {
  forward: "KeyW",
  back: "KeyS",
  left: "KeyA",
  right: "KeyD",
  sprint: ["ShiftLeft", "ShiftRight"],
  jump: "Space",
  crouch: "KeyC",
  fly: "KeyF",
} as const;

export class FirstPersonControls {
  yaw = 0; // compass heading
  pitch = 0;
  flying = false;

  private readonly pressed = new Set<string>();
  // the size of recent mouse moves in pixels, and when the last one came
  private recentMove = 0;
  private lastMoveAt = 0;
  private droppedLast = false;

  constructor(
    private readonly element: HTMLElement,
    private readonly onLockChange: (locked: boolean) => void = () => {},
    private readonly canFly = false, // platform admins (#212)
  ) {
    element.addEventListener("click", this.lock);
    document.addEventListener("pointerlockchange", this.lockChanged);
    document.addEventListener("mousemove", this.mouseMoved);
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.release);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.element;
  }

  face(yaw: number): void {
    this.yaw = yaw;
    this.pitch = 0;
  }

  // what the keys held ask for now
  wanted(): WantedMove {
    const held = (code: string) => this.pressed.has(code);
    return {
      ahead: (held(KEYS.forward) ? 1 : 0) - (held(KEYS.back) ? 1 : 0),
      right: (held(KEYS.right) ? 1 : 0) - (held(KEYS.left) ? 1 : 0),
      yaw: this.yaw,
      sprint: KEYS.sprint.some(held),
      crouch: held(KEYS.crouch),
      jump: held(KEYS.jump),
      fly: this.flying,
      rise: this.flying && held(KEYS.jump),
      sink: this.flying && held(KEYS.crouch),
    };
  }

  dispose(): void {
    this.element.removeEventListener("click", this.lock);
    document.removeEventListener("pointerlockchange", this.lockChanged);
    document.removeEventListener("mousemove", this.mouseMoved);
    window.removeEventListener("keydown", this.keyDown);
    window.removeEventListener("keyup", this.keyUp);
    window.removeEventListener("blur", this.release);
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

  private readonly lockChanged = (): void => {
    if (!this.locked) this.pressed.clear();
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
      (((this.yaw + event.movementX * MOUSE_SENSITIVITY) % turn) + turn) % turn;
    this.pitch = Math.max(
      -MAX_PITCH,
      Math.min(MAX_PITCH, this.pitch - event.movementY * MOUSE_SENSITIVITY),
    );
  };

  private readonly keyDown = (event: KeyboardEvent): void => {
    if (!this.locked) return;
    if (event.code === KEYS.fly && !event.repeat && this.canFly) {
      this.flying = !this.flying;
    }
    // Space would scroll the page behind the canvas
    if (event.code === KEYS.jump) event.preventDefault();
    this.pressed.add(event.code);
  };

  private readonly keyUp = (event: KeyboardEvent): void => {
    this.pressed.delete(event.code);
  };

  private readonly release = (): void => {
    this.pressed.clear();
  };
}
