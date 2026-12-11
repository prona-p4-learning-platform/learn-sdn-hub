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
//
// This runs for every chunk a client streams, so it avoids closures,
// destructuring and growing plain arrays in its loops (the chunk budget,
// spec section 21). Its output is pinned bit for bit by the golden meshes,
// the normals included.

export interface NetsMesh {
  positions: Float32Array; // x, y, z per vertex, chunk-local metres
  normals: Float32Array; // unit, out of the solid side
  indices: Uint32Array; // triangles, counter-clockwise seen from outside
  // the lattice cell of each vertex: x, y, z of its lowest sample. Two
  // chunks build a shared vertex in the same world cell (tests).
  cells: Int32Array;
}

const QUANTUM = 256; // positions in 1/256 m

// The 12 edges of a cell, corner c at (c & 1, (c >> 1) & 1, (c >> 2) & 1).
// Each edge runs from corner A, whose bit on the edge's axis is 0, to
// corner B, whose bit is 1, and the crossing t = A / (A - B) lies in
// [0, 1]. So the crossing's coordinate along the edge's axis is t, and its
// other two are A's bits. The order is the order the crossings are summed
// in, which the float sums depend on.
const EDGE_A = Int8Array.of(0, 2, 4, 6, 0, 1, 4, 5, 0, 1, 2, 3);
const EDGE_B = Int8Array.of(1, 3, 5, 7, 2, 3, 6, 7, 4, 5, 6, 7);
const EDGE_AXIS = Int8Array.of(0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2);

// buffers reused from call to call: a worker meshes one chunk at a time,
// and the results are copied out of them
let solid = new Uint8Array(0);
let vertexOf = new Int32Array(0);
let positions = new Float32Array(0);
let normals = new Float32Array(0);
let vertexCells = new Int32Array(0);
let indices = new Uint32Array(0);

function grownF32(a: Float32Array, need: number): Float32Array {
  if (need <= a.length) return a;
  const next = new Float32Array(Math.max(need, a.length * 2));
  next.set(a);
  return next;
}

function grownI32(a: Int32Array, need: number): Int32Array {
  if (need <= a.length) return a;
  const next = new Int32Array(Math.max(need, a.length * 2));
  next.set(a);
  return next;
}

function grownU32(a: Uint32Array, need: number): Uint32Array {
  if (need <= a.length) return a;
  const next = new Uint32Array(Math.max(need, a.length * 2));
  next.set(a);
  return next;
}

export function surfaceNets(samples: Int32Array, n: number): NetsMesh {
  const cells = n - 1;
  const nn = n * n;
  const total = nn * n;
  const cellCount = cells * cells * cells;

  if (solid.length < total) solid = new Uint8Array(total);
  for (let s = 0; s < total; s++) solid[s] = samples[s] > 0 ? 1 : 0;
  if (vertexOf.length < cellCount) vertexOf = new Int32Array(cellCount);
  vertexOf.fill(-1, 0, cellCount);

  // sample offsets of the corners, and of each edge's two corners
  const cornerAt = Int32Array.of(
    0,
    1,
    n,
    n + 1,
    nn,
    nn + 1,
    nn + n,
    nn + n + 1,
  );
  const corner = new Float64Array(8);
  let vertices = 0;

  for (let z = 0; z < cells; z++) {
    for (let y = 0; y < cells; y++) {
      let base = n * (y + n * z);
      let cell = cells * (y + cells * z);
      for (let x = 0; x < cells; x++, base++, cell++) {
        const mask =
          solid[base] |
          (solid[base + 1] << 1) |
          (solid[base + n] << 2) |
          (solid[base + n + 1] << 3) |
          (solid[base + nn] << 4) |
          (solid[base + nn + 1] << 5) |
          (solid[base + nn + n] << 6) |
          (solid[base + nn + n + 1] << 7);
        if (mask === 0 || mask === 255) continue;

        for (let c = 0; c < 8; c++) corner[c] = samples[base + cornerAt[c]];

        let sx = 0;
        let sy = 0;
        let sz = 0;
        let crossings = 0;
        for (let e = 0; e < 12; e++) {
          const a = EDGE_A[e];
          const b = EDGE_B[e];
          if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
          const t = corner[a] / (corner[a] - corner[b]);
          const axis = EDGE_AXIS[e];
          sx += axis === 0 ? t : a & 1;
          sy += axis === 1 ? t : (a >> 1) & 1;
          sz += axis === 2 ? t : (a >> 2) & 1;
          crossings++;
        }

        positions = grownF32(positions, (vertices + 1) * 3);
        normals = grownF32(normals, (vertices + 1) * 3);
        vertexCells = grownI32(vertexCells, (vertices + 1) * 3);
        const p = vertices * 3;
        vertexOf[cell] = vertices++;
        vertexCells[p] = x;
        vertexCells[p + 1] = y;
        vertexCells[p + 2] = z;
        positions[p] = Math.round((x - 1 + sx / crossings) * QUANTUM) / QUANTUM;
        positions[p + 1] =
          Math.round((y - 1 + sy / crossings) * QUANTUM) / QUANTUM;
        positions[p + 2] =
          Math.round((z - 1 + sz / crossings) * QUANTUM) / QUANTUM;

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
        if (length === 0) {
          normals[p] = 0;
          normals[p + 1] = 1;
          normals[p + 2] = 0;
        } else {
          normals[p] = -gx / length;
          normals[p + 1] = -gy / length;
          normals[p + 2] = -gz / length;
        }
      }
    }
  }

  // one quad per crossed edge starting inside the chunk; the four cells
  // around an edge along axis a are listed counter-clockwise in the plane
  // of the next two axes (b, c), seen from +a. A quad's cells all hold a
  // vertex: the edge is one of each cell's edges, so each cell is mixed.
  const cx = 1; // cell index steps
  const cy = cells;
  const cz = cells * cells;
  let count = 0;
  const last = n - 2;
  for (let k = 1; k <= last; k++) {
    for (let j = 1; j <= last; j++) {
      let s = 1 + n * (j + n * k);
      // the cell whose lowest sample is (i, j, k)
      let c = 1 + cells * (j + cells * k);
      for (let i = 1; i <= last; i++, s++, c++) {
        const here = solid[s];
        // along x: cells in (y, z)
        if (here !== solid[s + 1]) {
          indices = grownU32(indices, count + 6);
          count = quad(
            count,
            vertexOf[c - cy - cz],
            vertexOf[c - cz],
            vertexOf[c],
            vertexOf[c - cy],
            here === 0,
          );
        }
        // along y: cells in (z, x)
        if (here !== solid[s + n]) {
          indices = grownU32(indices, count + 6);
          count = quad(
            count,
            vertexOf[c - cx - cz],
            vertexOf[c - cx],
            vertexOf[c],
            vertexOf[c - cz],
            here === 0,
          );
        }
        // along z: cells in (x, y)
        if (here !== solid[s + nn]) {
          indices = grownU32(indices, count + 6);
          count = quad(
            count,
            vertexOf[c - cx - cy],
            vertexOf[c - cy],
            vertexOf[c],
            vertexOf[c - cx],
            here === 0,
          );
        }
      }
    }
  }

  return {
    positions: positions.slice(0, vertices * 3),
    normals: normals.slice(0, vertices * 3),
    indices: indices.slice(0, count),
    cells: vertexCells.slice(0, vertices * 3),
  };
}

// two triangles of a quad into the shared index buffer; the next free slot
function quad(
  at: number,
  v0: number,
  v1: number,
  v2: number,
  v3: number,
  flip: boolean,
): number {
  const out = indices;
  out[at] = v0;
  if (flip) {
    out[at + 1] = v3;
    out[at + 2] = v2;
    out[at + 3] = v0;
    out[at + 4] = v2;
    out[at + 5] = v1;
  } else {
    out[at + 1] = v1;
    out[at + 2] = v2;
    out[at + 3] = v0;
    out[at + 4] = v2;
    out[at + 5] = v3;
  }
  return at + 6;
}
