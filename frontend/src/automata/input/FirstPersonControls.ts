// First-person controls (GDD section 13): click to lock the pointer, mouse
// look, W A S D to walk at 5 m/s and Shift to sprint at 8 m/s (#105); Esc
// frees the mouse (the browser's own pointer-lock key). Keys are read by
// their physical position (KeyboardEvent.code), so the layout does not
// matter; rebinding comes with the settings menu (#138). Stage 1 walks on a
// flat plane at y = 0, so there is no jumping or falling yet.

import type { PlayerPose } from "../world/presence";

const WALK_SPEED = 5; // m/s
const SPRINT_SPEED = 8;
const MOUSE_SENSITIVITY = 0.0025; // radians per pixel
const MAX_PITCH = (89 * Math.PI) / 180;

const FORWARD = "KeyW";
const BACK = "KeyS";
const LEFT = "KeyA";
const RIGHT = "KeyD";
const SPRINT = ["ShiftLeft", "ShiftRight"];

export class FirstPersonControls {
  x = 0;
  y = 0; // the feet
  z = 0;
  yaw = 0; // compass heading
  pitch = 0;

  private readonly pressed = new Set<string>();

  constructor(
    private readonly element: HTMLElement,
    private readonly onLockChange: (locked: boolean) => void = () => {},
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

  // back to the origin, where Stage 1 places every player
  reset(pose: PlayerPose = { x: 0, y: 0, z: 0, yaw: 0 }): void {
    this.x = pose.x;
    this.y = pose.y;
    this.z = pose.z;
    this.yaw = pose.yaw;
    this.pitch = 0;
  }

  // moves by the keys held, for seconds since the last frame
  update(seconds: number): void {
    let ahead = 0;
    let right = 0;
    if (this.pressed.has(FORWARD)) ahead += 1;
    if (this.pressed.has(BACK)) ahead -= 1;
    if (this.pressed.has(RIGHT)) right += 1;
    if (this.pressed.has(LEFT)) right -= 1;
    const length = Math.hypot(ahead, right);
    if (length === 0) return;

    const sprint = SPRINT.some((key) => this.pressed.has(key));
    const step = ((sprint ? SPRINT_SPEED : WALK_SPEED) * seconds) / length;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // ahead: (sin, -cos); right: (cos, sin)
    this.x += (ahead * sin + right * cos) * step;
    this.z += (-ahead * cos + right * sin) * step;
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
    // the next click tries again
    this.element.requestPointerLock().catch(() => {});
  };

  private readonly lockChanged = (): void => {
    if (!this.locked) this.pressed.clear();
    this.onLockChange(this.locked);
  };

  private readonly mouseMoved = (event: MouseEvent): void => {
    if (!this.locked) return;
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
    this.pressed.add(event.code);
  };

  private readonly keyUp = (event: KeyboardEvent): void => {
    this.pressed.delete(event.code);
  };

  private readonly release = (): void => {
    this.pressed.clear();
  };
}
