import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { PLACEHOLDER_FLOATS, SURFACE } from "../../placeholders";
import { type GlbPart, parseGlb } from "../glb";
import { type Palette, bakeModel } from "../palette";

// The GLB reader (#174) against fixture.glb, which Blender 5.3 exported: a
// body 2 x 1 x 1 m on the ground (swatch 3, 2), a leaf on top (tinted row),
// a lamp at its front right (glowing row) and a node spin_y_fan with a
// blade as its child, turned by a quarter about the vertical (#221). Blender
// has z up and the front towards -y, so the export turned all of it.

const here = dirname(fileURLToPath(import.meta.url));
const file = readFileSync(join(here, "fixture.glb"));
const bytes = file.buffer.slice(
  file.byteOffset,
  file.byteOffset + file.byteLength,
);

function part(parts: GlbPart[], name: string): GlbPart {
  const found = parts.find((p) => p.name === name);
  if (found === undefined) throw new Error(`no part ${name}`);
  return found;
}

function bounds({ positions }: GlbPart): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  positions.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  const round = (v: number) => Math.round(v * 1000) / 1000 + 0;
  return { min: min.map(round), max: max.map(round) };
}

// the triangles wind counter-clockwise as seen from outside
function facesOutwards({ positions, normals }: GlbPart): boolean {
  for (let i = 0; i < positions.length; i += 9) {
    const p = Array.from(positions.subarray(i, i + 9));
    const u = [p[3] - p[0], p[4] - p[1], p[5] - p[2]];
    const v = [p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const n = normals.subarray(i, i + 3);
    const along =
      (u[1] * v[2] - u[2] * v[1]) * n[0] +
      (u[2] * v[0] - u[0] * v[2]) * n[1] +
      (u[0] * v[1] - u[1] * v[0]) * n[2];
    if (along <= 0) return false;
  }
  return true;
}

// a GLB of one triangle built by hand, for what Blender does not write
function glb(json: object, floats: number[]): ArrayBuffer {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const padded = Math.ceil(text.length / 4) * 4;
  const data = new Float32Array(floats);
  const total = 12 + 8 + padded + 8 + data.byteLength;
  const out = new ArrayBuffer(total);
  const view = new DataView(out);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, padded, true);
  view.setUint32(16, 0x4e4f534a, true);
  const bytes = new Uint8Array(out);
  bytes.fill(0x20, 20, 20 + padded);
  bytes.set(text, 20);
  view.setUint32(20 + padded, data.byteLength, true);
  view.setUint32(24 + padded, 0x004e4942, true);
  bytes.set(new Uint8Array(data.buffer), 28 + padded);
  return out;
}

const TRIANGLE = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const triangle = (extra: object = {}, node: object = {}) => ({
  asset: { version: "2.0" },
  scenes: [{ nodes: [0] }],
  nodes: [{ name: "one", mesh: 0, ...node }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" }],
  bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
  ...extra,
});

describe("parseGlb", () => {
  const parts = parseGlb(bytes);

  it("reads every mesh node, in metres, +y up and the front +z (#51)", () => {
    expect(parts.map((p) => p.name).sort()).toEqual([
      "blade",
      "body",
      "lamp",
      "leaf",
      "spin_y_fan",
    ]);
    expect(bounds(part(parts, "body"))).toEqual({
      min: [-1, 0, -0.5],
      max: [1, 1, 0.5],
    });
    expect(bounds(part(parts, "leaf"))).toEqual({
      min: [-0.25, 1, -0.25],
      max: [0.25, 1.5, 0.25],
    });
    // at Blender's x 0.5, y -0.5: the right of the front
    expect(bounds(part(parts, "lamp"))).toEqual({
      min: [0.375, 0.625, 0.375],
      max: [0.625, 0.875, 0.625],
    });
  });

  it("gives whole triangles that face outwards, with unit normals", () => {
    for (const p of parts) {
      expect(p.positions).toHaveLength(12 * 9); // a box each
      expect(p.normals).toHaveLength(p.positions.length);
      expect(facesOutwards(p)).toBe(true);
      for (let i = 0; i < p.normals.length; i += 3) {
        expect(Math.hypot(...p.normals.subarray(i, i + 3))).toBeCloseTo(1, 5);
      }
    }
  });

  it("applies the nodes' transforms down to their children, and what turns", () => {
    // 1 m long along x, turned a quarter about the vertical
    const fan = part(parts, "spin_y_fan");
    expect(bounds(fan)).toEqual({
      min: [-0.563, 1.438, -0.5],
      max: [-0.437, 1.563, 0.5],
    });
    expect(fan.spin?.axis).toBe("y");
    fan.spin?.pivot.forEach((v, i) =>
      expect(v).toBeCloseTo([-0.5, 1.5, 0][i], 5),
    );
    // the blade turns with it: same axis and pivot
    const blade = part(parts, "blade");
    expect(blade.spin).toEqual(fan.spin);
    expect(bounds(blade).min[1]).toBeCloseTo(1.563, 3);
    expect(part(parts, "body").spin).toBeNull();
  });

  it("reads the palette UVs of each face, on its swatch's centre (#222)", () => {
    const { uvs } = part(parts, "body");
    expect(uvs).toHaveLength(12 * 6);
    for (let i = 0; i < (uvs?.length ?? 0); i += 2) {
      expect(uvs?.[i]).toBeCloseTo(3.5 / 16, 5);
      expect(uvs?.[i + 1]).toBeCloseTo(2.5 / 16, 5);
    }
  });

  it("makes flat normals where a file has none", () => {
    const [one] = parseGlb(glb(triangle(), TRIANGLE));
    expect([...one.normals]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    expect(one.uvs).toBeNull();
  });

  it("keeps a mirrored mesh facing outwards", () => {
    const [one] = parseGlb(glb(triangle({}, { scale: [-1, 1, 1] }), TRIANGLE));
    expect(one.normals[2]).toBeCloseTo(1);
    expect(Math.min(...one.positions)).toBe(-1);
  });

  it("leaves out lines, such as the blockouts' (#51)", () => {
    const lines = triangle({
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 1 }] }],
    });
    expect(parseGlb(glb(lines, TRIANGLE))).toEqual([]);
  });

  it("refuses what it cannot read", () => {
    expect(() => parseGlb(new ArrayBuffer(4))).toThrow(/not a binary glTF/);
    expect(() => parseGlb(bytes.slice(0, 600))).toThrow(/cut off/);
    const draco = triangle({
      extensionsRequired: ["KHR_draco_mesh_compression"],
    });
    expect(() => parseGlb(glb(draco, TRIANGLE))).toThrow(/draco/);
    // positions beyond the end of the buffer
    expect(() => parseGlb(glb(triangle(), [0, 0, 0]))).toThrow();
  });
});

describe("bakeModel", () => {
  // each swatch in a colour of its own: red its column, green its row
  const size = 256;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4;
      data.set([Math.floor(x / 16) * 17, Math.floor(y / 16) * 17, 0, 255], at);
    }
  }
  const palette: Palette = { width: size, height: size, data };

  it("gives each vertex its swatch's colour and its row's surface", () => {
    const parts = parseGlb(bytes);
    const looks = (name: string) => {
      const model = bakeModel([part(parts, name)], palette);
      expect(model.length).toBe(36 * PLACEHOLDER_FLOATS);
      const [r, g, b, surface] = model.subarray(6, 10);
      return [Math.round(r * 15), Math.round(g * 15), b, surface];
    };
    expect(looks("body")).toEqual([3, 2, 0, SURFACE.plain]);
    expect(looks("leaf")).toEqual([0, 14, 0, SURFACE.tinted]);
    expect(looks("lamp")).toEqual([5, 15, 0, SURFACE.glowing]);
  });

  it("takes vertex colours where there are no UVs", () => {
    const [one] = parseGlb(glb(triangle(), TRIANGLE));
    const colours = new Float32Array([1, 0.5, 0, 1, 0.5, 0, 1, 0.5, 0]);
    const model = bakeModel([{ ...one, colours }], null);
    expect(model[6]).toBeCloseTo(1);
    expect(model[7]).toBeCloseTo(0.735, 2); // from linear to displayed
    expect(model[9]).toBe(SURFACE.plain);
  });

  it("names the part that has no colour", () => {
    const [one] = parseGlb(glb(triangle(), TRIANGLE));
    expect(() => bakeModel([one], palette)).toThrow(/one has neither/);
    expect(() => bakeModel(parseGlb(bytes), null)).toThrow(/palette/);
  });
});
