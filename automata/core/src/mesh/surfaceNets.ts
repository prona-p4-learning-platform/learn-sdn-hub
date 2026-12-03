// Surface nets over a chunk's density samples (spec section 10): one vertex
// per lattice cell the surface passes through, at the average of the
// cell's edge crossings, and one quad per crossed lattice edge between the
// four cells around it. This is rendering data for the client: floats, and
// a square root for the normals, so it lives outside the deterministic
// folders of the lint. The server never meshes.
//
// Samples are n^3 densities, x fastest, sample s at local coordinate
// s - 1 (one sample beyond each side of the chunk). A chunk emits the
// quads of the edges that start inside it (local 0 to n - 3), so
// neighbouring chunks share no quad and miss none. Vertex positions are
// rounded to 1/256 m, which float32 holds exactly, so a vertex that two
// chunks compute from the same samples lands on the same world point.

export interface NetsMesh {
  positions: Float32Array; // x, y, z per vertex, chunk-local metres
  normals: Float32Array; // unit, out of the solid side
  indices: Uint32Array; // triangles, counter-clockwise seen from outside
  // the lattice cell of each vertex: x, y, z of its lowest sample. Two
  // chunks build a shared vertex in the same world cell (tests).
  cells: Int32Array;
}

const QUANTUM = 256; // positions in 1/256 m

// the 12 edges of a cell as pairs of corner numbers; corner c is at
// (c & 1, (c >> 1) & 1, (c >> 2) & 1)
const EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

export function surfaceNets(samples: Int32Array, n: number): NetsMesh {
  const cells = n - 1;
  const at = (x: number, y: number, z: number) => samples[x + n * (y + n * z)];
  const vertexOf = new Int32Array(cells * cells * cells).fill(-1);
  const cellIndex = (x: number, y: number, z: number) =>
    x + cells * (y + cells * z);

  const positions: number[] = [];
  const normals: number[] = [];
  const vertexCells: number[] = [];
  const corner = new Float64Array(8);

  for (let z = 0; z < cells; z++) {
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const value = at(x + (c & 1), y + ((c >> 1) & 1), z + ((c >> 2) & 1));
          corner[c] = value;
          if (value > 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let sx = 0;
        let sy = 0;
        let sz = 0;
        let crossings = 0;
        for (const [a, b] of EDGES) {
          const solidA = (mask >> a) & 1;
          if (solidA === ((mask >> b) & 1)) continue;
          const t = corner[a] / (corner[a] - corner[b]);
          sx += (a & 1) + t * ((b & 1) - (a & 1));
          sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
          sz += ((a >> 2) & 1) + t * (((b >> 2) & 1) - ((a >> 2) & 1));
          crossings++;
        }
        const quantize = (cell: number, offset: number) =>
          Math.round((cell - 1 + offset / crossings) * QUANTUM) / QUANTUM;
        vertexOf[cellIndex(x, y, z)] = positions.length / 3;
        vertexCells.push(x, y, z);
        positions.push(quantize(x, sx), quantize(y, sy), quantize(z, sz));

        // density grows into the solid: the outward normal is its negative
        // gradient, averaged over the cell's four edges per axis
        const gx =
          corner[1] -
          corner[0] +
          corner[3] -
          corner[2] +
          corner[5] -
          corner[4] +
          corner[7] -
          corner[6];
        const gy =
          corner[2] -
          corner[0] +
          corner[3] -
          corner[1] +
          corner[6] -
          corner[4] +
          corner[7] -
          corner[5];
        const gz =
          corner[4] -
          corner[0] +
          corner[5] -
          corner[1] +
          corner[6] -
          corner[2] +
          corner[7] -
          corner[3];
        const length = Math.sqrt(gx * gx + gy * gy + gz * gz);
        if (length === 0) normals.push(0, 1, 0);
        else normals.push(-gx / length, -gy / length, -gz / length);
      }
    }
  }

  // one quad per crossed edge starting inside the chunk; the four cells
  // around an edge along axis a are listed counter-clockwise in the plane
  // of the next two axes (b, c), seen from +a
  const indices: number[] = [];
  const quad = (
    v0: number,
    v1: number,
    v2: number,
    v3: number,
    flip: boolean,
  ) => {
    if (flip) indices.push(v0, v3, v2, v0, v2, v1);
    else indices.push(v0, v1, v2, v0, v2, v3);
  };
  const vertex = (x: number, y: number, z: number) =>
    vertexOf[cellIndex(x, y, z)];
  const last = n - 2;
  for (let k = 1; k <= last; k++) {
    for (let j = 1; j <= last; j++) {
      for (let i = 1; i <= last; i++) {
        const here = at(i, j, k) > 0;
        // along x: cells in (y, z)
        if (here !== at(i + 1, j, k) > 0) {
          quad(
            vertex(i, j - 1, k - 1),
            vertex(i, j, k - 1),
            vertex(i, j, k),
            vertex(i, j - 1, k),
            !here,
          );
        }
        // along y: cells in (z, x)
        if (here !== at(i, j + 1, k) > 0) {
          quad(
            vertex(i - 1, j, k - 1),
            vertex(i - 1, j, k),
            vertex(i, j, k),
            vertex(i, j, k - 1),
            !here,
          );
        }
        // along z: cells in (x, y)
        if (here !== at(i, j, k + 1) > 0) {
          quad(
            vertex(i - 1, j - 1, k),
            vertex(i, j - 1, k),
            vertex(i, j, k),
            vertex(i - 1, j, k),
            !here,
          );
        }
      }
    }
  }

  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from(indices),
    cells: Int32Array.from(vertexCells),
  };
}
