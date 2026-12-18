// The building grid (spec section 12, #36, #215-#217): 1 m cells, four
// rotations, and the 64 m regions that subscriptions, snapshots and the
// store's index use, the same squares as generation's regions (gen/
// regions.ts). A building's cell is the corner of its footprint with the
// smallest x, y and z after rotation; its model's origin (#51) is the
// bottom centre of that footprint. Rotations turn clockwise seen from
// above, as ruins do: the model's front (+z, south) faces west after one
// quarter turn.

import {
  BUILDING_SHAPES,
  type BuildingId,
  type BuildingShape,
  type Face,
  type ModelPoint,
  type PortSpec,
  faceNormal,
  portAnchor,
  portRow,
} from "../catalog/shapes";
import { regionKey } from "../gen/regions";
import { floorDiv } from "../math/fixed";

export const REGION_SIZE = 64; // metres, as generation's regions
// the grid's height: bedrock to the build ceiling (physics/check.ts)
export const GRID_MIN_Y = -160;
export const GRID_MAX_Y = 192;
// the farthest a client subscribes to regions: the largest view
// distance (_starting value_, 2026-12-10 refinement entry)
export const SUBSCRIPTION_DISTANCE = 768;

export type Rotation = 0 | 1 | 2 | 3;

export function isRotation(value: unknown): value is Rotation {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

export interface GridCell {
  x: number;
  y: number;
  z: number;
}

// a point (x, z) turned by quarter turns, clockwise seen from above
export function turnXZ(
  x: number,
  z: number,
  rotation: Rotation,
): [number, number] {
  let [a, b] = [x, z];
  for (let t = 0; t < rotation; t++) [a, b] = [0 - b, a];
  return [a, b];
}

// each face one quarter turn on from the one before
const FACES: readonly Face[] = ["+z", "-x", "-z", "+x"];

export function turnFace(face: Face, rotation: Rotation): Face {
  return FACES[(FACES.indexOf(face) + rotation) % 4];
}

// the height a piece stands at: its own, or for pieces of adjustable
// height (supports, vertical belts and pipes) the one chosen
export function isValidHeight(kind: BuildingId, height: number): boolean {
  const shape = BUILDING_SHAPES[kind];
  if (!Number.isInteger(height)) return false;
  if (shape.heights === null) return height === shape.size[2];
  return height >= shape.heights[0] && height <= shape.heights[1];
}

export interface Footprint {
  width: number; // along x
  depth: number; // along z
  height: number;
}

// the footprint's size after rotation
export function footprint(
  shape: BuildingShape,
  rotation: Rotation,
  height = shape.size[2],
): Footprint {
  const [width, depth] = shape.size;
  return rotation % 2 === 0
    ? { width, depth, height }
    : { width: depth, depth: width, height };
}

// every cell a building occupies
export function footprintCells(
  kind: BuildingId,
  cell: GridCell,
  rotation: Rotation,
  height?: number,
): GridCell[] {
  const size = footprint(BUILDING_SHAPES[kind], rotation, height);
  const cells: GridCell[] = [];
  for (let y = 0; y < size.height; y++) {
    for (let z = 0; z < size.depth; z++) {
      for (let x = 0; x < size.width; x++) {
        cells.push({ x: cell.x + x, y: cell.y + y, z: cell.z + z });
      }
    }
  }
  return cells;
}

// the model's origin in world metres: the bottom centre of the footprint
export function modelOrigin(
  kind: BuildingId,
  cell: GridCell,
  rotation: Rotation,
): ModelPoint {
  const size = footprint(BUILDING_SHAPES[kind], rotation);
  return [cell.x + size.width / 2, cell.y, cell.z + size.depth / 2];
}

// a point of model space (metres, #51) in world metres
export function modelToWorld(
  point: ModelPoint,
  kind: BuildingId,
  cell: GridCell,
  rotation: Rotation,
): ModelPoint {
  const [ox, oy, oz] = modelOrigin(kind, cell, rotation);
  const [x, z] = turnXZ(point[0], point[2], rotation);
  return [ox + x, oy + point[1], oz + z];
}

export interface PlacedPort {
  spec: PortSpec;
  face: Face; // the face it looks out of, after rotation
  cell: GridCell; // the footprint's cell that holds it
  anchor: ModelPoint; // world metres (#216)
}

// the ports of a placed building (#215-#217): their faces, cells and
// anchors after rotation
export function placedPorts(
  kind: BuildingId,
  cell: GridCell,
  rotation: Rotation,
  height?: number,
): PlacedPort[] {
  const shape = BUILDING_SHAPES[kind];
  const h = height ?? shape.size[2];
  return shape.ports.map((spec) => {
    const anchor = portAnchor(shape, spec, h);
    const [nx, , nz] = faceNormal(spec.face);
    // half a cell inside the face: the middle of the port's cell
    const inside = modelToWorld(
      [anchor[0] - nx / 2, anchor[1], anchor[2] - nz / 2],
      kind,
      cell,
      rotation,
    );
    return {
      spec,
      face: turnFace(spec.face, rotation),
      cell: {
        x: Math.floor(inside[0]),
        y: cell.y + portRow(spec, h),
        z: Math.floor(inside[2]),
      },
      anchor: modelToWorld(anchor, kind, cell, rotation),
    };
  });
}

// --- regions -----------------------------------------------------------------

export function regionOfMetre(metre: number): number {
  return floorDiv(metre, REGION_SIZE);
}

// the region a cell lies in, as gen/regions.ts keys it
export function regionOfCell(cell: { x: number; z: number }): number {
  return regionKey(regionOfMetre(cell.x), regionOfMetre(cell.z));
}

// regionKey's coordinates
export function regionCoords(key: number): [rx: number, rz: number] {
  return [Math.floor(key / 65_536) - 32_768, (key % 65_536) - 32_768];
}

// is the nearest point of a region's square within a distance of a point
// (metres, not necessarily whole)?
export function regionWithin(
  rx: number,
  rz: number,
  x: number,
  z: number,
  distance: number,
): boolean {
  const gx = Math.max(rx * REGION_SIZE - x, 0, x - (rx + 1) * REGION_SIZE);
  const gz = Math.max(rz * REGION_SIZE - z, 0, z - (rz + 1) * REGION_SIZE);
  return gx * gx + gz * gz <= distance * distance;
}

// the regions within a distance of a point, nearest first (ties in
// coordinate order)
export function regionsWithin(
  x: number,
  z: number,
  distance: number,
): [rx: number, rz: number][] {
  const reach = Math.ceil(distance / REGION_SIZE) + 1;
  const prx = regionOfMetre(Math.floor(x));
  const prz = regionOfMetre(Math.floor(z));
  const found: [number, number, number][] = [];
  for (let rx = prx - reach; rx <= prx + reach; rx++) {
    for (let rz = prz - reach; rz <= prz + reach; rz++) {
      if (!regionWithin(rx, rz, x, z, distance)) continue;
      const cx = (rx + 0.5) * REGION_SIZE - x;
      const cz = (rz + 0.5) * REGION_SIZE - z;
      found.push([rx, rz, cx * cx + cz * cz]);
    }
  }
  found.sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]);
  return found.map(([rx, rz]) => [rx, rz]);
}
