// Sixteen compass headings as integer vectors, for generation steps that
// need a direction without trigonometry (spec section 9). Heading 0 is
// north (-z), and headings grow clockwise seen from above: 4 is east (+x),
// 8 south, 12 west. This follows the wire convention of the yaw: a full
// turn is 65 536, so heading h is yaw h * 4096.

import { ONE, floorDiv } from "./fixed";

export const HEADINGS = 16;
export const YAW_PER_HEADING = 4096;

// [x, z] of each heading in Q16.16: (sin, -cos) of h * 22.5 degrees, rounded
export const HEADING_VECTORS: readonly (readonly [number, number])[] = [
  [0, -65_536],
  [25_080, -60_547],
  [46_341, -46_341],
  [60_547, -25_080],
  [65_536, 0],
  [60_547, 25_080],
  [46_341, 46_341],
  [25_080, 60_547],
  [0, 65_536],
  [-25_080, 60_547],
  [-46_341, 46_341],
  [-60_547, 25_080],
  [-65_536, 0],
  [-60_547, -25_080],
  [-46_341, -46_341],
  [-25_080, -60_547],
];

// the integer offset [x, z] of a heading at a distance (rounded to the
// nearest metre, halves up); exact while distance < 2^36
export function headingOffset(
  heading: number,
  distance: number,
): [number, number] {
  const [x, z] = HEADING_VECTORS[((heading % HEADINGS) + HEADINGS) % HEADINGS];
  return [
    floorDiv(distance * x + ONE / 2, ONE),
    floorDiv(distance * z + ONE / 2, ONE),
  ];
}

// the yaw (wire units) of a heading
export function headingYaw(heading: number): number {
  return (((heading % HEADINGS) + HEADINGS) % HEADINGS) * YAW_PER_HEADING;
}
