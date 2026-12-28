// Where a body can stand near a point (Stage 3): players come back at the
// spawn, and what others built there must not hold them (Task 8); platform
// admins go to a player and land beside them (Task 9, #228).

import { floorDiv } from "../math/fixed";
import { HEIGHT, STEP, SWIM_DEPTH, bodyBlocked } from "./movement";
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

const BESIDE = 3 * UNIT; // the farthest from the player
const APART = UNIT; // the nearest, so nobody stands in them
const BESIDE_GRID = UNIT / 2;
const PATH_STEP = UNIT / 4;

const BESIDE_COLUMNS: readonly (readonly [dx: number, dz: number])[] = (() => {
  const columns: [number, number][] = [];
  for (let dx = -BESIDE; dx <= BESIDE; dx += BESIDE_GRID) {
    for (let dz = -BESIDE; dz <= BESIDE; dz += BESIDE_GRID) {
      const far = dx * dx + dz * dz;
      if (far >= APART * APART && far <= BESIDE * BESIDE) {
        columns.push([dx, dz]);
      }
    }
  }
  const far = ([dx, dz]: [number, number]) => dx * dx + dz * dz;
  return columns.sort((a, b) => far(a) - far(b) || a[0] - b[0] || a[1] - b[1]);
})();

// nothing solid between the middles of two standing bodies, so the spot is
// not in the next cave or room
function openBetween(world: PhysicsWorld, a: Spot, b: Spot): boolean {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const middle = floorDiv(HEIGHT, 2);
  const longest = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  const steps = Math.max(1, Math.ceil(longest / PATH_STEP));
  for (let i = 1; i < steps; i++) {
    const x = a.x + floorDiv(dx * i, steps);
    const y = a.y + floorDiv(dy * i, steps) + middle;
    const z = a.z + floorDiv(dz * i, steps);
    if (world.solid(x, y, z)) return false;
  }
  return true;
}

// the nearest place within 3 m of a player's feet where a body can stand (or
// swim, as they do); the player's own if nothing beside them is free, since
// players do not collide; null if they are in the air or a standing body
// does not fit
export function spotBeside(world: PhysicsWorld, at: Spot): Spot | null {
  const swims = (x: number, z: number): boolean => {
    const depth = world.waterDepth(x, z);
    return depth > SWIM_DEPTH && at.y < 0 && at.y > -depth;
  };
  for (const [dx, dz] of BESIDE_COLUMNS) {
    const x = at.x + dx;
    const z = at.z + dz;
    const y = swims(x, z)
      ? at.y
      : world.groundBelow(x, at.y, z, RISES[0], BESIDE);
    if (y === null) continue;
    const dy = y - at.y;
    if (dx * dx + dy * dy + dz * dz > BESIDE * BESIDE) continue;
    const spot = { x, y, z };
    if (bodyBlocked(world, x, y, z, HEIGHT)) continue;
    if (openBetween(world, at, spot)) return spot;
  }
  const { x, y, z } = at;
  const stands = swims(x, z) || world.groundBelow(x, y, z, STEP, STEP) !== null;
  return stands && !bodyBlocked(world, x, y, z, HEIGHT) ? { x, y, z } : null;
}
