// A chunk's mesh for the renderer (spec section 10): the surface nets of
// its samples with per-vertex biome and depth attributes, and the water
// surface. Rendering data only; the server never meshes.

import { ONE } from "../math/fixed";
import { CHUNK_SAMPLES, CHUNK_SIZE, sampleChunk } from "../terrain/chunk";
import type { Terrain } from "../terrain/terrain";
import { SEA_LEVEL } from "../terrain/water";
import { surfaceNets } from "./surfaceNets";

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { floor, max, min, round } = Math;

export interface ChunkMesh {
  cx: number;
  cy: number;
  cz: number;
  positions: Float32Array; // chunk-local metres
  normals: Float32Array;
  // per vertex: biome, second biome, the first's share (0-255), and the
  // depth below the column's ground in whole metres (0-255): colours,
  // cave darkness
  attributes: Uint8Array;
  indices: Uint32Array;
  // the water surface at the sea level, in the chunk whose top it is
  waterPositions: Float32Array;
  waterIndices: Uint32Array;
}

interface Column {
  biome: number;
  second: number;
  share: number;
  surfaceQ: number;
}

// the chunk whose top face is the sea level carries the water surface
export const WATER_CHUNK_Y = floor(SEA_LEVEL / CHUNK_SIZE) - 1;

export function meshChunk(
  terrain: Terrain,
  cx: number,
  cy: number,
  cz: number,
  samples: Int32Array = sampleChunk(terrain, cx, cy, cz),
): ChunkMesh {
  const ox = cx * CHUNK_SIZE;
  const oy = cy * CHUNK_SIZE;
  const oz = cz * CHUNK_SIZE;
  const nets = surfaceNets(samples, CHUNK_SAMPLES);

  const columns = new Map<number, Column>();
  const column = (x: number, z: number): Column => {
    const key = (x - ox + 8) * 64 + (z - oz + 8);
    let found = columns.get(key);
    if (found === undefined) {
      const weights = [...terrain.biomeWeights(x, z)].sort(
        (a, b) => b.weight - a.weight || a.biome - b.biome,
      );
      const [first] = weights;
      const second = weights[1] ?? first;
      found = {
        biome: first.biome,
        second: second.biome,
        share: round((first.weight * 255) / ONE),
        surfaceQ: terrain.surfaceHeightQ(x, z),
      };
      columns.set(key, found);
    }
    return found;
  };

  const count = nets.positions.length / 3;
  const attributes = new Uint8Array(count * 4);
  for (let v = 0; v < count; v++) {
    const x = nets.positions[v * 3];
    const y = nets.positions[v * 3 + 1];
    const z = nets.positions[v * 3 + 2];
    const info = column(ox + floor(x), oz + floor(z));
    const depth = floor((info.surfaceQ - (oy + y) * ONE) / ONE);
    attributes[v * 4] = info.biome;
    attributes[v * 4 + 1] = info.second;
    attributes[v * 4 + 2] = info.share;
    attributes[v * 4 + 3] = max(0, min(255, depth));
  }

  const water = cy === WATER_CHUNK_Y ? waterSurface(terrain, ox, oz) : null;
  return {
    cx,
    cy,
    cz,
    positions: nets.positions,
    normals: nets.normals,
    attributes,
    indices: nets.indices,
    waterPositions: water?.positions ?? new Float32Array(0),
    waterIndices: water?.indices ?? new Uint32Array(0),
  };
}

// quads at the sea level over every 1 m cell with open water at one of its
// corners, merged along x; the chunk's top face (local y = CHUNK_SIZE)
function waterSurface(
  terrain: Terrain,
  ox: number,
  oz: number,
): { positions: Float32Array; indices: Uint32Array } {
  const wet = new Uint8Array((CHUNK_SIZE + 1) * (CHUNK_SIZE + 1));
  for (let z = 0; z <= CHUNK_SIZE; z++) {
    for (let x = 0; x <= CHUNK_SIZE; x++) {
      wet[x + (CHUNK_SIZE + 1) * z] =
        terrain.surfaceHeightQ(ox + x, oz + z) < SEA_LEVEL * ONE ? 1 : 0;
    }
  }
  const cellWet = (x: number, z: number) =>
    wet[x + (CHUNK_SIZE + 1) * z] |
    wet[x + 1 + (CHUNK_SIZE + 1) * z] |
    wet[x + (CHUNK_SIZE + 1) * (z + 1)] |
    wet[x + 1 + (CHUNK_SIZE + 1) * (z + 1)];

  const positions: number[] = [];
  const indices: number[] = [];
  const y = CHUNK_SIZE;
  for (let z = 0; z < CHUNK_SIZE; z++) {
    let x = 0;
    while (x < CHUNK_SIZE) {
      if (!cellWet(x, z)) {
        x++;
        continue;
      }
      const start = x;
      while (x < CHUNK_SIZE && cellWet(x, z)) x++;
      const base = positions.length / 3;
      positions.push(start, y, z, x, y, z, x, y, z + 1, start, y, z + 1);
      // counter-clockwise seen from above
      indices.push(base, base + 3, base + 2, base, base + 2, base + 1);
    }
  }
  return {
    positions: Float32Array.from(positions),
    indices: Uint32Array.from(indices),
  };
}
