// Chunks (spec section 10, review B7): the world is meshed and streamed in
// cubes of 32 m. A chunk's samples reach one lattice point beyond each
// side, so the mesher can build every vertex the chunk's quads need and
// the gradients at its borders: 34 samples per axis, from the chunk's
// origin - 1 to origin + 32.

import { ONE, floorDiv } from "../math/fixed";
import type { Box } from "./caves";
import type { Terrain } from "./terrain";

export const CHUNK_SIZE = 32;
export const CHUNK_SAMPLES = CHUNK_SIZE + 2;

export type ChunkClass = "empty" | "full" | "mixed";

// a chunk's key, for maps: chunk coordinates stay within +-2^10
export function chunkKey(cx: number, cy: number, cz: number): number {
  return ((cx + 1024) * 2048 + (cy + 1024)) * 2048 + (cz + 1024);
}

export function chunkOf(metres: number): number {
  return floorDiv(metres, CHUNK_SIZE);
}

// the lattice points a chunk samples
export function chunkSampleBox(cx: number, cy: number, cz: number): Box {
  return {
    minX: cx * CHUNK_SIZE - 1,
    minY: cy * CHUNK_SIZE - 1,
    minZ: cz * CHUNK_SIZE - 1,
    maxX: cx * CHUNK_SIZE + CHUNK_SIZE,
    maxY: cy * CHUNK_SIZE + CHUNK_SIZE,
    maxZ: cz * CHUNK_SIZE + CHUNK_SIZE,
  };
}

// what a column of chunks needs to know before any chunk is sampled: the
// lowest and highest ground under its samples (Q16.16 metres) and how far
// caves reach into it (metres; null without caves)
export interface ColumnSummary {
  minSurfaceQ: number;
  maxSurfaceQ: number;
  caveMinY: number | null;
  caveMaxY: number | null;
  water: boolean; // open water in the column
}

export function columnSummary(
  terrain: Terrain,
  cx: number,
  cz: number,
): ColumnSummary {
  const box = chunkSampleBox(cx, 0, cz);
  let minSurfaceQ = Infinity;
  let maxSurfaceQ = -Infinity;
  for (let z = box.minZ; z <= box.maxZ; z++) {
    for (let x = box.minX; x <= box.maxX; x++) {
      const height = terrain.surfaceHeightQ(x, z);
      if (height < minSurfaceQ) minSurfaceQ = height;
      if (height > maxSurfaceQ) maxSurfaceQ = height;
    }
  }
  let caveMinY: number | null = null;
  let caveMaxY: number | null = null;
  const pieces = terrain.cavePiecesIn({
    ...box,
    minY: -1_000_000,
    maxY: 1_000_000,
  });
  for (const piece of pieces) {
    if (caveMinY === null || piece.box.minY < caveMinY)
      caveMinY = piece.box.minY;
    if (caveMaxY === null || piece.box.maxY > caveMaxY)
      caveMaxY = piece.box.maxY;
  }
  return {
    minSurfaceQ,
    maxSurfaceQ,
    caveMinY,
    caveMaxY,
    water: minSurfaceQ < 0,
  };
}

// empty: all air (above the ground, which caves cannot change); full: all
// rock (below the ground and out of the caves' reach); mixed otherwise
export function classifyChunk(summary: ColumnSummary, cy: number): ChunkClass {
  const bottom = cy * CHUNK_SIZE - 1;
  const top = cy * CHUNK_SIZE + CHUNK_SIZE;
  if (bottom * ONE >= summary.maxSurfaceQ) return "empty";
  const belowGround = top * ONE < summary.minSurfaceQ;
  const caves =
    summary.caveMinY !== null &&
    summary.caveMaxY !== null &&
    summary.caveMinY <= top &&
    summary.caveMaxY >= bottom;
  return belowGround && !caves ? "full" : "mixed";
}

// a chunk's 34^3 density samples, x fastest
export function sampleChunk(
  terrain: Terrain,
  cx: number,
  cy: number,
  cz: number,
): Int32Array {
  const box = chunkSampleBox(cx, cy, cz);
  return terrain.densityBlock(
    box.minX,
    box.minY,
    box.minZ,
    CHUNK_SAMPLES,
    CHUNK_SAMPLES,
    CHUNK_SAMPLES,
  );
}
