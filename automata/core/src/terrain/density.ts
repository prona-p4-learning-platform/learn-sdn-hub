// The density field (spec section 9): solid where positive, air where zero
// or below, in Q16.16 metres on the 1 m lattice. It is the smaller of the
// heightfield term (surface height minus y) and the cave field, so caves
// only ever remove rock. Below the deepest cave the terrain term stays
// positive (bedrock, #168); above the highest ground it is negative (the
// build ceiling at +192 m lies far above, #168).

import { ONE, floorDiv } from "../math/fixed";
import {
  type Box,
  type CavePiece,
  chamberWalkway,
  pieceFieldQ,
  tunnelWalkway,
  walkwayCounts,
  walkwayFieldQ,
} from "./caves";

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { max, min } = Math;

const NO_CAVE = 0x7fff_ffff; // above every field value

export interface DensitySource {
  surfaceHeightQ(x: number, z: number): number;
  caveFieldQ(x: number, y: number, z: number): number | null;
  cavePiecesIn(box: Box): CavePiece[];
}

export const BEDROCK = -160; // metres (#168)
export const BUILD_CEILING = 192;

// positions in physics are integers in 1/256 m, like the wire (spec 7)
export const POSITION_SCALE = 256;

export function densityAtQ(
  source: DensitySource,
  x: number,
  y: number,
  z: number,
): number {
  const terrain = source.surfaceHeightQ(x, z) - y * ONE;
  const cave = source.caveFieldQ(x, y, z);
  return cave !== null && cave < terrain ? cave : terrain;
}

// the densities of a box of lattice points from (x0, y0, z0), nx * ny * nz
// of them, x fastest: index x + nx * (y + ny * z). The same values as
// densityAtQ, computed per column and per cave piece.
export function densityBlockQ(
  source: DensitySource,
  x0: number,
  y0: number,
  z0: number,
  nx: number,
  ny: number,
  nz: number,
): Int32Array {
  const out = new Int32Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const height = source.surfaceHeightQ(x0 + x, z0 + z);
      for (let y = 0; y < ny; y++) {
        out[x + nx * (y + ny * z)] = height - (y0 + y) * ONE;
      }
    }
  }

  const box: Box = {
    minX: x0,
    minY: y0,
    minZ: z0,
    maxX: x0 + nx - 1,
    maxY: y0 + ny - 1,
    maxZ: z0 + nz - 1,
  };
  // the cave field per point, with the walkway fill (#214); integers below
  // 2^53, so Float64Array holds the sums exactly
  const pieces = source.cavePiecesIn(box);
  if (pieces.length === 0) return out;
  const cave = new Int32Array(out.length).fill(NO_CAVE);
  // the piece whose air holds each point most deeply (index into pieces)
  const owner = new Int32Array(out.length).fill(-1);
  const weights = new Float64Array(out.length);
  const weightedFloors = new Float64Array(out.length);
  const range = (piece: CavePiece) => ({
    fromX: max(piece.box.minX, box.minX),
    toX: min(piece.box.maxX, box.maxX),
    fromY: max(piece.box.minY, box.minY),
    toY: min(piece.box.maxY, box.maxY),
    fromZ: max(piece.box.minZ, box.minZ),
    toZ: min(piece.box.maxZ, box.maxZ),
  });
  pieces.forEach((piece, p) => {
    const { fromX, toX, fromY, toY, fromZ, toZ } = range(piece);
    for (let z = fromZ; z <= toZ; z++) {
      for (let y = fromY; y <= toY; y++) {
        let index = fromX - x0 + nx * (y - y0 + ny * (z - z0));
        for (let x = fromX; x <= toX; x++, index++) {
          const value = pieceFieldQ(piece, x, y, z);
          if (value < cave[index]) {
            cave[index] = value;
            owner[index] = value < 0 ? p : -1;
          }
        }
      }
    }
  });
  pieces.forEach((piece, p) => {
    const { fromX, toX, fromY, toY, fromZ, toZ } = range(piece);
    for (let z = fromZ; z <= toZ; z++) {
      for (let y = fromY; y <= toY; y++) {
        let index = fromX - x0 + nx * (y - y0 + ny * (z - z0));
        for (let x = fromX; x <= toX; x++, index++) {
          const o = owner[index];
          if (o !== -1 && o !== p && !walkwayCounts(piece, pieces[o])) {
            continue;
          }
          const walkway =
            piece.kind === "tunnel"
              ? tunnelWalkway(piece, x, y, z)
              : chamberWalkway(piece, x, y, z);
          if (walkway !== null) {
            weights[index] += walkway.weight;
            weightedFloors[index] += walkway.weight * walkway.floorQ;
          }
        }
      }
    }
  });
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      let index = nx * (y + ny * z);
      for (let x = 0; x < nx; x++, index++) {
        if (cave[index] === NO_CAVE) continue;
        const value = walkwayFieldQ(
          cave[index],
          weights[index],
          weightedFloors[index],
          y0 + y,
        );
        if (value < out[index]) out[index] = value;
      }
    }
  }
  return out;
}

// the density at a position in 1/256 m, trilinear between lattice points
export function sampleDensityQ(
  source: DensitySource,
  px: number,
  py: number,
  pz: number,
): number {
  const x = floorDiv(px, POSITION_SCALE);
  const y = floorDiv(py, POSITION_SCALE);
  const z = floorDiv(pz, POSITION_SCALE);
  const fx = px - x * POSITION_SCALE;
  const fy = py - y * POSITION_SCALE;
  const fz = pz - z * POSITION_SCALE;
  const at = (dx: number, dy: number, dz: number) =>
    densityAtQ(source, x + dx, y + dy, z + dz);
  const lerp = (a: number, b: number, f: number) =>
    f === 0 ? a : a + floorDiv((b - a) * f, POSITION_SCALE);

  const level = (dy: number) =>
    lerp(
      lerp(at(0, dy, 0), at(1, dy, 0), fx),
      lerp(at(0, dy, 1), at(1, dy, 1), fx),
      fz,
    );
  const below = level(0);
  return fy === 0 ? below : lerp(below, level(1), fy);
}

// the highest floor (solid below, air above) at or below the lattice level
// above py, in 1/256 m, or null if there is none above bedrock. The
// crossing is interpolated between lattice levels.
export function findGroundIn(
  source: DensitySource,
  px: number,
  py: number,
  pz: number,
): number | null {
  const at = (y: number) => sampleDensityQ(source, px, y * POSITION_SCALE, pz);
  let y = floorDiv(py, POSITION_SCALE) + 1;
  let above = at(y);
  for (y -= 1; y >= BEDROCK; y--) {
    const here = at(y);
    if (here > 0 && above <= 0) {
      return y * POSITION_SCALE + floorDiv(here * POSITION_SCALE, here - above);
    }
    above = here;
  }
  return null;
}
