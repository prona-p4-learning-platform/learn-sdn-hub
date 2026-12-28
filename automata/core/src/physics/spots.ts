// Where a body can stand near a point (Stage 3 Task 8): players come back at
// the spawn, and what others built there must not hold them.

import { HEIGHT, STEP, bodyBlocked } from "./movement";
import { type PhysicsWorld, UNIT } from "./world";

const REACH = 5; // metres around the point that are tried
const RISES = [1, 4, 16].map((metres) => metres * UNIT); // above it

interface Spot {
  x: number;
  y: number;
  z: number;
}

const COLUMNS: readonly (readonly [dx: number, dz: number])[] = (() => {
  const columns: [number, number][] = [];
  for (let dx = -REACH; dx <= REACH; dx++) {
    for (let dz = -REACH; dz <= REACH; dz++) columns.push([dx, dz]);
  }
  const far = ([dx, dz]: [number, number]) => dx * dx + dz * dz;
  return columns.sort((a, b) => far(a) - far(b) || a[0] - b[0] || a[1] - b[1]);
})();

// the point itself while a body fits there (1/256 m), else the nearest
// place around it, or on top of what stands there; null if there is none
export function standingSpot(world: PhysicsWorld, at: Spot): Spot | null {
  if (!bodyBlocked(world, at.x, at.y, at.z, HEIGHT)) return at;
  for (const rise of RISES) {
    for (const [dx, dz] of COLUMNS) {
      const x = at.x + dx * UNIT;
      const z = at.z + dz * UNIT;
      const y = world.groundBelow(x, at.y, z, rise, STEP);
      if (y !== null && !bodyBlocked(world, x, y, z, HEIGHT)) {
        return { x, y, z };
      }
    }
  }
  return null;
}
