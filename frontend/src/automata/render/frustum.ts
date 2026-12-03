// The view frustum as six planes, for culling chunks and regions. The
// view-projection matrix is the camera's rotation and projection only;
// positions are relative to the camera (#91).

import type { Mat4 } from "./math";

export type Planes = Float64Array; // 6 x (a, b, c, d)

// Gribb-Hartmann: planes from the rows of the view-projection matrix
// (column-major; WebGPU depth from 0 to 1)
export function frustumPlanes(m: Mat4): Planes {
  const row = (r: number) => [m[r], m[4 + r], m[8 + r], m[12 + r]];
  const [r0, r1, r2, r3] = [row(0), row(1), row(2), row(3)];
  const planes = [
    r3.map((v, i) => v + r0[i]), // left
    r3.map((v, i) => v - r0[i]), // right
    r3.map((v, i) => v + r1[i]), // bottom
    r3.map((v, i) => v - r1[i]), // top
    r2, // near (z >= 0)
    r3.map((v, i) => v - r2[i]), // far
  ];
  return Float64Array.from(planes.flat());
}

// does a box, relative to the camera, touch the frustum?
export function boxInFrustum(
  planes: Planes,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): boolean {
  for (let p = 0; p < 6; p++) {
    const a = planes[p * 4];
    const b = planes[p * 4 + 1];
    const c = planes[p * 4 + 2];
    const d = planes[p * 4 + 3];
    // the box corner furthest along the plane's normal
    const x = a >= 0 ? maxX : minX;
    const y = b >= 0 ? maxY : minY;
    const z = c >= 0 ? maxZ : minZ;
    if (a * x + b * y + c * z + d < 0) return false;
  }
  return true;
}
