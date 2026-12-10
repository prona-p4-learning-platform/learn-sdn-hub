// The first-person camera: an eye position in world metres (float64, kept on
// the CPU) and a heading. Everything drawn is placed relative to the eye
// (#91); viewProjection() is the rotation and the projection only.

import {
  type Mat4,
  multiply,
  perspective,
  transform,
  viewRotation,
} from "./math";

export const EYE_HEIGHT = 1.6; // metres above the player's feet
const MAX_FOV_Y = (120 * Math.PI) / 180;

// the vertical field of view, radians, for a horizontal one in degrees (the
// player's setting, Task 7b) at the view's aspect ratio; capped for very
// tall views
export function fovFromHorizontal(degrees: number, aspect: number): number {
  const half = (degrees * Math.PI) / 360;
  return Math.min(MAX_FOV_Y, 2 * Math.atan(Math.tan(half) / aspect));
}

export class Camera {
  x = 0;
  y = EYE_HEIGHT;
  z = 0;
  yaw = 0; // compass heading, radians
  pitch = 0;

  constructor(
    public fovY = (70 * Math.PI) / 180, // vertical; see fovFromHorizontal
    readonly near = 0.1,
    readonly far = 2000,
  ) {}

  viewProjection(aspect: number): Mat4 {
    return multiply(
      perspective(this.fovY, aspect, this.near, this.far),
      viewRotation(this.yaw, this.pitch),
    );
  }

  // a world point in CSS pixels of a width x height view, or null behind
  // the camera or outside the view
  project(
    viewProjection: Mat4,
    point: { x: number; y: number; z: number },
    width: number,
    height: number,
  ): { x: number; y: number } | null {
    const [cx, cy, cz, w] = transform(
      viewProjection,
      point.x - this.x,
      point.y - this.y,
      point.z - this.z,
    );
    if (w <= this.near) return null;
    const nx = cx / w;
    const ny = cy / w;
    if (Math.abs(nx) > 1 || Math.abs(ny) > 1 || cz / w > 1) return null;
    return { x: ((nx + 1) / 2) * width, y: ((1 - ny) / 2) * height };
  }
}
