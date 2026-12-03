import { ONE } from "../../src/math/fixed";
import { type NetsMesh, surfaceNets } from "../../src/mesh/surfaceNets";

// surface nets on synthetic fields (spec section 10)

const N = 34;

function field(
  density: (x: number, y: number, z: number) => number,
): Int32Array {
  const samples = new Int32Array(N * N * N);
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        // sample s lies at local coordinate s - 1
        samples[x + N * (y + N * z)] = Math.round(density(x - 1, y - 1, z - 1));
      }
    }
  }
  return samples;
}

const CENTRE = 16.3;
const RADIUS = 10.4;
const sphere = field(
  (x, y, z) => (RADIUS - Math.hypot(x - CENTRE, y - CENTRE, z - CENTRE)) * ONE,
);

function vertex(mesh: NetsMesh, v: number): [number, number, number] {
  return [
    mesh.positions[v * 3],
    mesh.positions[v * 3 + 1],
    mesh.positions[v * 3 + 2],
  ];
}

describe("surface nets", () => {
  const mesh = surfaceNets(sphere, N);

  it("closes a sphere: every edge in two triangles, once each way", () => {
    expect(mesh.indices.length).toBeGreaterThan(1000);
    const directed = new Map<string, number>();
    for (let i = 0; i < mesh.indices.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const a = mesh.indices[i + e];
        const b = mesh.indices[i + ((e + 1) % 3)];
        const key = `${a}>${b}`;
        directed.set(key, (directed.get(key) ?? 0) + 1);
      }
    }
    for (const [key, count] of directed) {
      expect(count).toBe(1);
      const [a, b] = key.split(">");
      expect(directed.get(`${b}>${a}`)).toBe(1);
    }
  });

  it("puts vertices on the sphere and normals outwards", () => {
    const count = mesh.positions.length / 3;
    for (let v = 0; v < count; v++) {
      const [x, y, z] = vertex(mesh, v);
      const radial = [x - CENTRE, y - CENTRE, z - CENTRE];
      const distance = Math.hypot(...radial);
      expect(Math.abs(distance - RADIUS)).toBeLessThan(0.5);
      const normal = [
        mesh.normals[v * 3],
        mesh.normals[v * 3 + 1],
        mesh.normals[v * 3 + 2],
      ];
      expect(Math.abs(Math.hypot(...normal) - 1)).toBeLessThan(1e-5);
      const along =
        normal.reduce((sum, n, k) => sum + n * radial[k], 0) / distance;
      expect(along).toBeGreaterThan(0.9);
    }
  });

  it("winds every triangle counter-clockwise seen from outside", () => {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => vertex(mesh, mesh.indices[i + k]));
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const normal = [
        u[1] * w[2] - u[2] * w[1],
        u[2] * w[0] - u[0] * w[2],
        u[0] * w[1] - u[1] * w[0],
      ];
      const outward = [a[0] - CENTRE, a[1] - CENTRE, a[2] - CENTRE];
      expect(
        normal.reduce((sum, n, k) => sum + n * outward[k], 0),
      ).toBeGreaterThan(0);
    }
  });

  it("rounds positions to 1/256 m", () => {
    for (const value of mesh.positions) {
      expect(Number.isInteger(value * 256)).toBe(true);
    }
  });

  it("gives nothing for empty and full fields", () => {
    for (const value of [-ONE, ONE]) {
      const flat = surfaceNets(
        field(() => value),
        N,
      );
      expect(flat.positions.length).toBe(0);
      expect(flat.indices.length).toBe(0);
    }
  });

  it("meshes the same samples the same way", () => {
    const again = surfaceNets(sphere, N);
    expect(again.positions).toEqual(mesh.positions);
    expect(again.normals).toEqual(mesh.normals);
    expect(again.indices).toEqual(mesh.indices);
  });
});
