// Where the ping key (V) sets a ping (Stage 3 Task 9, #252): the first rock,
// object or building under the crosshair, or the water, as far as the player
// sees. It follows the density the player walks on, so it works in caves.

import { UNIT } from "@learn-sdn-hub/automata-core";

import type { Vec3 } from "./interaction";

const STEP = 0.25; // metres along the ray

// what core's PhysicsWorld tells about a point, 1/256 m
export interface PingWorld {
  solid(x: number, y: number, z: number): boolean;
  waterDepth(x: number, z: number): number;
}

// the point in metres, or null in the sky; eye in metres, dir a unit
// direction
export function pingPoint(
  eye: Vec3,
  dir: Vec3,
  world: PingWorld,
  range: number,
): { x: number; y: number; z: number } | null {
  for (let d = 0; d <= range; d += STEP) {
    const at = {
      x: eye[0] + dir[0] * d,
      y: eye[1] + dir[1] * d,
      z: eye[2] + dir[2] * d,
    };
    const x = Math.round(at.x * UNIT);
    const y = Math.round(at.y * UNIT);
    const z = Math.round(at.z * UNIT);
    if (world.solid(x, y, z)) return at;
    // in the open water, not in a cave under it
    if (y <= 0 && y > -world.waterDepth(x, z)) return at;
  }
  return null;
}
