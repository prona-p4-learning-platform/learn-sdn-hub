import { ONE } from "../../src/math/fixed";
import {
  type ChunkMesh,
  WATER_CHUNK_Y,
  meshChunk,
} from "../../src/mesh/chunkMesh";
import { type NetsMesh, surfaceNets } from "../../src/mesh/surfaceNets";
import {
  CHUNK_SAMPLES,
  CHUNK_SIZE,
  chunkOf,
  classifyChunk,
  columnSummary,
  sampleChunk,
} from "../../src/terrain/chunk";
import type { Terrain } from "../../src/terrain/terrain";
import { type GoldenRow, expectGolden } from "../golden/golden";
import { terrainFor } from "../terrain/fixtures";

// chunks and their meshes (spec section 10, review B7)

const terrain = terrainFor(42);

// the chunk that holds the ground at a column
function surfaceChunk(
  t: Terrain,
  x: number,
  z: number,
): [number, number, number] {
  return [
    chunkOf(x),
    chunkOf(Math.floor(t.surfaceHeightQ(x, z) / ONE)),
    chunkOf(z),
  ];
}

// a vertex's identity in world space: its lattice cell (sample s of a chunk
// lies at origin - 1 + s), and its position there
function worldCells(
  cx: number,
  cy: number,
  cz: number,
  cells: Int32Array,
): string[] {
  const out: string[] = [];
  for (let v = 0; v < cells.length / 3; v++) {
    out.push(
      [
        cells[v * 3] - 1 + cx * CHUNK_SIZE,
        cells[v * 3 + 1] - 1 + cy * CHUNK_SIZE,
        cells[v * 3 + 2] - 1 + cz * CHUNK_SIZE,
      ].join(","),
    );
  }
  return out;
}

interface Meshed {
  mesh: ChunkMesh;
  nets: NetsMesh;
}

function meshed(cx: number, cy: number, cz: number): Meshed {
  const samples = sampleChunk(terrain, cx, cy, cz);
  return {
    mesh: meshChunk(terrain, cx, cy, cz, samples),
    nets: surfaceNets(samples, CHUNK_SAMPLES),
  };
}

// counts each undirected triangle edge of several chunks, between world
// cells, and checks that a cell has the same position in every chunk
function edgeCounts(chunks: Meshed[]): Map<string, number> {
  const counts = new Map<string, number>();
  const positions = new Map<string, string>();
  for (const { mesh, nets } of chunks) {
    const at = worldCells(mesh.cx, mesh.cy, mesh.cz, nets.cells);
    at.forEach((cell, v) => {
      const position = [0, 1, 2]
        .map(
          (k) =>
            mesh.positions[v * 3 + k] +
            [mesh.cx, mesh.cy, mesh.cz][k] * CHUNK_SIZE,
        )
        .join(",");
      const known = positions.get(cell);
      if (known !== undefined && known !== position) {
        throw new Error(`cell ${cell} at ${known} and ${position}`);
      }
      positions.set(cell, position);
    });
    for (let i = 0; i < mesh.indices.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const a = at[mesh.indices[i + e]];
        const b = at[mesh.indices[i + ((e + 1) % 3)]];
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  return counts;
}

function within(point: string, min: number[], max: number[]): boolean {
  return point
    .split(",")
    .map(Number)
    .every((value, axis) => value > min[axis] && value < max[axis]);
}

describe("chunks", () => {
  it("joins neighbouring chunks without cracks", () => {
    // a surface chunk and its neighbours along each axis, and a cave one
    const vault = terrain.caves.planned[1].chambers[0];
    const starts: [number, number, number][] = [
      surfaceChunk(terrain, 40, 40),
      surfaceChunk(terrain, -300, 520),
      [chunkOf(vault.x), chunkOf(vault.floorY), chunkOf(vault.z)],
    ];
    for (const [cx, cy, cz] of starts) {
      for (const [dx, dy, dz] of [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ]) {
        const a = meshed(cx, cy, cz);
        const b = meshed(cx + dx, cy + dy, cz + dz);
        const min = [cx, cy, cz].map((c) => c * CHUNK_SIZE);
        const max = [cx + dx, cy + dy, cz + dz].map(
          (c) => c * CHUNK_SIZE + CHUNK_SIZE - 2,
        );
        let inner = 0;
        for (const [edge, count] of edgeCounts([a, b])) {
          const [p, q] = edge.split("|");
          if (!within(p, min, max) || !within(q, min, max)) continue;
          inner++;
          if (count !== 2)
            throw new Error(`edge ${edge} in ${count} triangles`);
        }
        expect(inner).toBeGreaterThan(0);
      }
    }
  });

  it("classifies chunks as their samples are", () => {
    let mixed = 0;
    for (let cx = -3; cx < 3; cx++) {
      for (let cz = -3; cz < 3; cz++) {
        const summary = columnSummary(terrain, cx, cz);
        for (let cy = -5; cy < 4; cy++) {
          const kind = classifyChunk(summary, cy);
          if (kind === "mixed") {
            mixed++;
            continue;
          }
          const samples = sampleChunk(terrain, cx, cy, cz);
          const solid = kind === "full";
          expect(samples.every((value) => value > 0 === solid)).toBe(true);
          expect(meshChunk(terrain, cx, cy, cz, samples).indices.length).toBe(
            0,
          );
        }
      }
    }
    expect(mixed).toBeGreaterThan(36);
  });

  it("points normals out of the rock and tags biome and depth", () => {
    const [cx, cy, cz] = surfaceChunk(terrain, 100, -60);
    const mesh = meshChunk(terrain, cx, cy, cz);
    const count = mesh.positions.length / 3;
    expect(count).toBeGreaterThan(100);
    let outward = 0;
    for (let v = 0; v < count; v++) {
      const [x, y, z] = [0, 1, 2].map(
        (k) => mesh.positions[v * 3 + k] + [cx, cy, cz][k] * CHUNK_SIZE,
      );
      const [nx, ny, nz] = [0, 1, 2].map((k) => mesh.normals[v * 3 + k]);
      expect(Math.abs(Math.hypot(nx, ny, nz) - 1)).toBeLessThan(1e-5);
      const out = terrain.sampleDensityQ(
        Math.round((x + nx * 0.75) * 256),
        Math.round((y + ny * 0.75) * 256),
        Math.round((z + nz * 0.75) * 256),
      );
      if (out <= 0) outward++;
      // the biome of the vertex's column, and depth 0 at the surface
      const column = [Math.floor(x), Math.floor(z)];
      const top = [...terrain.biomeWeights(column[0], column[1])].sort(
        (a, b) => b.weight - a.weight || a.biome - b.biome,
      )[0];
      expect(mesh.attributes[v * 4]).toBe(top.biome);
      expect(mesh.attributes[v * 4 + 3]).toBeLessThanOrEqual(1);
    }
    expect(outward / count).toBeGreaterThan(0.98);
  });

  it("marks cave vertices as deep", () => {
    const vault = terrain.caves.planned[2].chambers[0];
    const mesh = meshChunk(
      terrain,
      chunkOf(vault.x),
      chunkOf(vault.floorY),
      chunkOf(vault.z),
    );
    expect(mesh.indices.length).toBeGreaterThan(0);
    for (let v = 0; v < mesh.positions.length / 3; v++) {
      expect(mesh.attributes[v * 4 + 3]).toBeGreaterThan(20);
    }
  });

  it("covers open water at the sea level, and only there", () => {
    const { pondX, pondZ } = terrain.plan;
    const [cx, cz] = [chunkOf(pondX), chunkOf(pondZ)];
    const mesh = meshChunk(terrain, cx, WATER_CHUNK_Y, cz);
    expect(mesh.waterIndices.length).toBeGreaterThan(0);
    expect(meshChunk(terrain, cx, 0, cz).waterIndices.length).toBe(0);

    const covered = new Set<string>();
    for (let q = 0; q < mesh.waterPositions.length / 12; q++) {
      const p = mesh.waterPositions.subarray(q * 12, q * 12 + 12);
      expect([p[1], p[4], p[7], p[10]]).toEqual([32, 32, 32, 32]);
      for (let x = p[0]; x < p[3]; x++) covered.add(`${x},${p[2]}`);
    }
    const ox = cx * CHUNK_SIZE;
    const oz = cz * CHUNK_SIZE;
    const wetAt = (x: number, z: number) =>
      terrain.waterDepthQ(ox + x, oz + z) > 0;
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const wet =
          wetAt(x, z) ||
          wetAt(x + 1, z) ||
          wetAt(x, z + 1) ||
          wetAt(x + 1, z + 1);
        expect(covered.has(`${x},${z}`)).toBe(wet);
      }
    }
  });

  it("matches the golden meshes of generator version 1", () => {
    const vault = terrain.caves.planned[0].chambers[0];
    const chunks: [number, number, number][] = [
      surfaceChunk(terrain, 0, 0),
      surfaceChunk(terrain, 777, -1300),
      [chunkOf(terrain.plan.pondX), WATER_CHUNK_Y, chunkOf(terrain.plan.pondZ)],
      [chunkOf(vault.x), chunkOf(vault.floorY), chunkOf(vault.z)],
      [
        chunkOf(terrain.caves.planned[3].mouthX),
        chunkOf(terrain.caves.planned[3].mouthY),
        chunkOf(terrain.caves.planned[3].mouthZ),
      ],
      surfaceChunk(terrain, -2500, 2500),
    ];
    const checksum = (values: ArrayLike<number>, scale: number) => {
      let hash = 0x811c9dc5;
      for (let i = 0; i < values.length; i++) {
        hash = Math.imul(hash ^ Math.round(values[i] * scale), 0x01000193);
      }
      return hash >>> 0;
    };
    const rows: GoldenRow[] = chunks.map(([cx, cy, cz]) => {
      const mesh = meshChunk(terrain, cx, cy, cz);
      return [
        cx,
        cy,
        cz,
        mesh.positions.length / 3,
        mesh.indices.length / 3,
        checksum(mesh.positions, 256),
        checksum(mesh.indices, 1),
        checksum(mesh.attributes, 1),
        mesh.waterIndices.length / 6,
        // the normals' float bits, so a rewrite of the mesher must keep
        // them exactly
        checksum(new Uint32Array(mesh.normals.buffer), 1),
      ];
    });
    expectGolden(1, "mesh", { chunks: rows });
  });
});
