// What the player has in hand, in their own view (#225): at the lower right
// of the view, turned with it. A tool swings while it gathers.

import type { Mat4 } from "./math";
import { viewRotation } from "./math";

// metres to the right, up and ahead of the eye
export const PLACE = [0.42, -0.44, 0.92] as const;
const TILT = 0.35; // radians the handle leans ahead, away from the player
const TURN = 0.18; // and turns inwards
const SWINGS_PER_S = 2.2;
const SWING = 0.75; // radians at its farthest

// how far a swing is, 0-1, after so long: slow back, quick down
export function swingAt(seconds: number): number {
  const phase = (seconds * SWINGS_PER_S) % 1;
  return phase < 0.35
    ? Math.sin((phase / 0.35) * (Math.PI / 2))
    : Math.cos(((phase - 0.35) / 0.65) * (Math.PI / 2));
}

// the model's space (the grip at the origin, +y up the handle, its front
// +z) to world axes with the eye at the origin; swing 0-1
export function heldMatrix(yaw: number, pitch: number, swing: number): Mat4 {
  // the rows of the view's rotation: right, up and back
  const view = viewRotation(yaw, pitch);
  const right = [view[0], view[4], view[8]];
  const up = [view[1], view[5], view[9]];
  const ahead = [-view[2], -view[6], -view[10]];
  // the model faces ahead, so its +x is on the left
  const lean = TILT + swing * SWING;
  const [sl, cl] = [Math.sin(lean), Math.cos(lean)];
  const [st, ct] = [Math.sin(TURN), Math.cos(TURN)];
  // each axis of the model as (left, up, ahead)
  const axes = [
    [ct, 0, -st],
    [st * sl, cl, ct * sl],
    [st * cl, -sl, ct * cl],
  ];
  const out = new Float32Array(16);
  axes.forEach(([l, u, a], column) => {
    for (let row = 0; row < 3; row++) {
      out[column * 4 + row] = -right[row] * l + up[row] * u + ahead[row] * a;
    }
  });
  for (let row = 0; row < 3; row++) {
    out[12 + row] =
      right[row] * PLACE[0] + up[row] * PLACE[1] + ahead[row] * PLACE[2];
  }
  out[15] = 1;
  return out;
}
