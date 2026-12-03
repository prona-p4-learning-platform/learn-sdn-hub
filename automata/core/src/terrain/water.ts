// Water (#132): one sea level for every world. Open water is the space
// above a column's ground and below the sea level, so the sea surrounds
// the world beyond its radius and inland basins are lakes. Caves lie below
// the ground and stay dry.

import { ONE } from "../math/fixed";

export const SEA_LEVEL = 0; // metres (#168)

// open water at height y (integer metres) over ground at surfaceQ
export function isWaterAbove(surfaceQ: number, y: number): boolean {
  return y < SEA_LEVEL && y * ONE > surfaceQ;
}

// the depth of open water over ground at surfaceQ, Q16.16 metres
export function waterDepthOverQ(surfaceQ: number): number {
  return Math.max(0, SEA_LEVEL * ONE - surfaceQ);
}
