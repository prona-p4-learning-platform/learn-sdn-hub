// Colliders of generated objects and ruins (#205): what blocks players, on
// the client and on the server alike. Tree trunks, rock formations, wall
// formations, wreck walls, closed vault doors and the seal's pillars
// block; loose stones, branches, leaves and deposits do not. Coordinates
// are Q16.16 metres.

import { ONE, floorDiv, mulQ } from "../math/fixed";
import { headingOffset } from "../math/directions";
import { ObjectKind, type WorldObject } from "./objects";
import { RuinKind, type Ruin } from "./ruins";

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { max, min } = Math;

export interface CylinderCollider {
  kind: "cylinder";
  x: number;
  z: number;
  minY: number;
  maxY: number;
  radius: number;
}

export interface BoxCollider {
  kind: "box";
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export type Collider = CylinderCollider | BoxCollider;

const TRUNK_RADIUS = (ONE * 4) / 10;
const TRUNK_HEIGHT = 4 * ONE;
const ROCK_RADIUS = 2 * ONE;
const ROCK_HEIGHT = 2 * ONE;
const WALL_FORMATION_RADIUS = ONE;
const WRECK_WALL = ONE / 2;
const WRECK_HEIGHT = 3 * ONE;
const WRECK_GAP = ONE; // half the entrance's width
const VAULT_HALF = 3 * ONE;
const VAULT_HEIGHT = 4 * ONE;
const SEAL_PILLAR_RADIUS = (ONE * 6) / 10;
const SEAL_PILLAR_HEIGHT = 4 * ONE;
const SEAL_RING = 5; // metres

function cylinder(
  x: number,
  z: number,
  minY: number,
  height: number,
  radius: number,
): CylinderCollider {
  return { kind: "cylinder", x, z, minY, maxY: minY + height, radius };
}

export function objectColliders(o: WorldObject): Collider[] {
  const x = o.x * ONE;
  const z = o.z * ONE;
  switch (o.kind) {
    case ObjectKind.tree:
      return [
        cylinder(x, z, o.groundQ, mulQ(TRUNK_HEIGHT, o.scale), TRUNK_RADIUS),
      ];
    case ObjectKind.rock:
      return [
        cylinder(
          x,
          z,
          o.groundQ,
          mulQ(ROCK_HEIGHT, o.scale),
          mulQ(ROCK_RADIUS, o.scale),
        ),
      ];
    case ObjectKind.wall:
      return [
        cylinder(
          x,
          z,
          o.groundQ - WALL_FORMATION_RADIUS,
          2 * WALL_FORMATION_RADIUS,
          WALL_FORMATION_RADIUS,
        ),
      ];
    default:
      return []; // stones and branches do not block
  }
}

// a box in a ruin's frame (x right, z forward), turned by its quarter turns
function turnedBox(
  r: Ruin,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  height: number,
): BoxCollider {
  let corners = [
    [minX, minZ],
    [maxX, maxZ],
  ];
  for (let t = 0; t < r.turns; t++) {
    corners = corners.map(([x, z]) => [-z, x]);
  }
  const [[ax, az], [bx, bz]] = corners;
  return {
    kind: "box",
    minX: r.x * ONE + min(ax, bx),
    minY: r.groundQ,
    minZ: r.z * ONE + min(az, bz),
    maxX: r.x * ONE + max(ax, bx),
    maxY: r.groundQ + height,
    maxZ: r.z * ONE + max(az, bz),
  };
}

export function ruinColliders(r: Ruin, wreckSize: number): Collider[] {
  switch (r.kind) {
    case RuinKind.wreck: {
      const half = floorDiv(wreckSize * ONE, 2);
      const inner = half - WRECK_WALL;
      const boxes = [
        turnedBox(r, -half, -half, half, -inner, WRECK_HEIGHT), // back
        turnedBox(r, -half, -inner, -inner, inner, WRECK_HEIGHT), // left
        turnedBox(r, inner, -inner, half, inner, WRECK_HEIGHT), // right
      ];
      // the front: closed when sealed, else with an entrance in the middle
      if (r.sealed) {
        boxes.push(turnedBox(r, -half, inner, half, half, WRECK_HEIGHT));
      } else {
        boxes.push(turnedBox(r, -half, inner, -WRECK_GAP, half, WRECK_HEIGHT));
        boxes.push(turnedBox(r, WRECK_GAP, inner, half, half, WRECK_HEIGHT));
      }
      return boxes;
    }
    case RuinKind.vault:
      // closed until Stage 4's puzzles open its door per team (#90)
      return [
        turnedBox(
          r,
          -VAULT_HALF,
          -VAULT_HALF,
          VAULT_HALF,
          VAULT_HALF,
          VAULT_HEIGHT,
        ),
      ];
    case RuinKind.seal:
      return Array.from({ length: 8 }, (_, pillar) => {
        const [dx, dz] = headingOffset(pillar * 2, SEAL_RING);
        return cylinder(
          (r.x + dx) * ONE,
          (r.z + dz) * ONE,
          r.groundQ,
          SEAL_PILLAR_HEIGHT,
          SEAL_PILLAR_RADIUS,
        );
      });
    default:
      return [];
  }
}

// the box a collider occupies, Q16.16
export function colliderBounds(c: Collider): BoxCollider {
  if (c.kind === "box") return c;
  return {
    kind: "box",
    minX: c.x - c.radius,
    minY: c.minY,
    minZ: c.z - c.radius,
    maxX: c.x + c.radius,
    maxY: c.maxY,
    maxZ: c.z + c.radius,
  };
}
