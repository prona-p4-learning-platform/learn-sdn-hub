// A small reader of binary glTF files (#174, automata/assets/README.md):
// the static triangle meshes of the default scene with their positions,
// normals, palette UVs or vertex colours, moved to where their nodes put
// them, one part per mesh node. A node whose name starts with spin_x,
// spin_y or spin_z turns about that axis at its origin while a building
// works (#221); its parts, and those of its children, carry the axis and
// the pivot. Skins, morph targets, animations, textures, sparse accessors
// and compression are not read; lines and points are left out.

import type { Vec3 } from "../placeholders";

export interface GlbPart {
  name: string; // the node's
  // what turns it, if anything
  spin: { axis: "x" | "y" | "z"; pivot: Vec3 } | null;
  // three vertices per triangle, in model space (#51)
  positions: Float32Array; // xyz
  normals: Float32Array; // xyz, unit
  uvs: Float32Array | null; // uv, v growing downwards
  colours: Float32Array | null; // rgb, linear, 0-1
}

const MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const TRIANGLES = 4;

interface Accessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
  sparse?: unknown;
}

interface Primitive {
  attributes: Record<string, number>;
  indices?: number;
  mode?: number;
}

interface Node {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[]; // a quaternion, xyzw
  scale?: number[];
}

interface Gltf {
  asset?: { version?: string };
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: Node[];
  meshes?: { primitives: Primitive[] }[];
  accessors?: Accessor[];
  bufferViews?: {
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
  }[];
  extensionsRequired?: string[];
}

// size in bytes, and how to read one component
const COMPONENTS: Record<
  number,
  {
    size: number;
    max: number; // what a normalized 1 is stored as
    read: (view: DataView, at: number) => number;
  }
> = {
  5121: { size: 1, max: 255, read: (view, at) => view.getUint8(at) },
  5123: { size: 2, max: 65_535, read: (view, at) => view.getUint16(at, true) },
  5125: {
    size: 4,
    max: 4_294_967_295,
    read: (view, at) => view.getUint32(at, true),
  },
  5126: { size: 4, max: 1, read: (view, at) => view.getFloat32(at, true) },
};
const WIDTHS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

// column-major 4x4, float64: enough for a chain of a few nodes
type Matrix = readonly number[];
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function product(a: Matrix, b: Matrix): Matrix {
  return Array.from({ length: 16 }, (_, i) => {
    const row = i % 4;
    const col = i - row;
    return [0, 1, 2, 3].reduce(
      (sum, k) => sum + a[k * 4 + row] * b[col + k],
      0,
    );
  });
}

function localMatrix(node: Node): Matrix {
  if (node.matrix !== undefined) return node.matrix;
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

function point(m: Matrix, [x, y, z]: Vec3): Vec3 {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function unit(v: Vec3): Vec3 {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

// the axes of a matrix: what a normal is turned by, and its handedness
function columns(m: Matrix): [Vec3, Vec3, Vec3] {
  return [
    [m[0], m[1], m[2]],
    [m[4], m[5], m[6]],
    [m[8], m[9], m[10]],
  ];
}

class Reader {
  constructor(
    private readonly json: Gltf,
    private readonly bin: DataView,
  ) {}

  // an accessor's values, one after the other, and how many per element
  values(index: number): { data: number[]; width: number } {
    const accessor = this.json.accessors?.[index];
    if (accessor === undefined) throw new Error("GLB: no such accessor");
    const width = WIDTHS[accessor.type];
    const component = COMPONENTS[accessor.componentType];
    if (width === undefined || component === undefined) {
      throw new Error("GLB: an accessor of an unknown type");
    }
    const view = this.json.bufferViews?.[accessor.bufferView ?? -1];
    if (accessor.sparse !== undefined || view === undefined) {
      throw new Error("GLB: sparse accessors are not supported");
    }
    const { size, max, read } = component;
    const stride = view.byteStride ?? size * width;
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const scale = accessor.normalized === true ? 1 / max : 1;
    const data: number[] = [];
    for (let i = 0; i < accessor.count; i++) {
      for (let c = 0; c < width; c++) {
        // beyond the buffer, DataView throws
        data.push(read(this.bin, start + i * stride + c * size) * scale);
      }
    }
    return { data, width };
  }

  part(
    name: string,
    primitive: Primitive,
    matrix: Matrix,
    spin: GlbPart["spin"],
  ): GlbPart {
    const { POSITION, NORMAL, TEXCOORD_0, COLOR_0 } = primitive.attributes;
    if (POSITION === undefined)
      throw new Error(`GLB: ${name} has no positions`);
    const source = this.values(POSITION).data;
    const indices =
      primitive.indices === undefined
        ? Array.from({ length: source.length / 3 }, (_, i) => i)
        : this.values(primitive.indices).data;
    const [ax, ay, az] = columns(matrix);
    // normals turn with the inverse transpose: for the columns a, b, c of
    // the matrix that is b x c, c x a, a x b, but for its scale
    const turned = [cross(ay, az), cross(az, ax), cross(ax, ay)];
    const mirrored =
      ax[0] * turned[0][0] + ax[1] * turned[0][1] + ax[2] * turned[0][2] < 0;
    const order: number[] = [];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
      // a mirrored triangle would face inwards
      order.push(a, ...(mirrored ? [c, b] : [b, c]));
    }

    const xyz = (data: number[], i: number): Vec3 => [
      data[i * 3],
      data[i * 3 + 1],
      data[i * 3 + 2],
    ];
    const positions = order.map((i) => point(matrix, xyz(source, i)));
    let normals: Vec3[];
    if (NORMAL === undefined) {
      normals = positions.map((_, i) => {
        const [p, q, r] = positions.slice(i - (i % 3), i - (i % 3) + 3);
        const edge = (to: Vec3): Vec3 => [
          to[0] - p[0],
          to[1] - p[1],
          to[2] - p[2],
        ];
        return unit(cross(edge(q), edge(r)));
      });
    } else {
      const own = this.values(NORMAL).data;
      const sign = mirrored ? -1 : 1;
      normals = order.map((i) => {
        const n = xyz(own, i);
        const [u, v, w] = turned;
        return unit([
          sign * (u[0] * n[0] + v[0] * n[1] + w[0] * n[2]),
          sign * (u[1] * n[0] + v[1] * n[1] + w[1] * n[2]),
          sign * (u[2] * n[0] + v[2] * n[1] + w[2] * n[2]),
        ]);
      });
    }
    const pick = (accessor: number | undefined, count: number) => {
      if (accessor === undefined) return null;
      const { data, width } = this.values(accessor);
      return Float32Array.from(
        order.flatMap((i) => data.slice(i * width, i * width + count)),
      );
    };
    return {
      name,
      spin,
      positions: Float32Array.from(positions.flat()),
      normals: Float32Array.from(normals.flat()),
      uvs: pick(TEXCOORD_0, 2),
      colours: pick(COLOR_0, 3),
    };
  }
}

function chunksOf(bytes: ArrayBuffer): { json: Gltf; bin: DataView } {
  const view = new DataView(bytes);
  if (view.byteLength < 20 || view.getUint32(0, true) !== MAGIC) {
    throw new Error("GLB: not a binary glTF file");
  }
  if (view.getUint32(4, true) !== 2) throw new Error("GLB: not version 2");
  let json: Gltf | null = null;
  let bin = new DataView(new ArrayBuffer(0));
  const end = Math.min(view.getUint32(8, true), view.byteLength);
  for (let at = 12; at + 8 <= end;) {
    const length = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    if (at + 8 + length > end) throw new Error("GLB: cut off");
    const chunk = new Uint8Array(bytes, at + 8, length);
    if (type === JSON_CHUNK) {
      json = JSON.parse(new TextDecoder().decode(chunk)) as Gltf;
    } else if (type === BIN_CHUNK) {
      bin = new DataView(bytes, at + 8, length);
    }
    at += 8 + length;
  }
  if (json === null) throw new Error("GLB: no JSON chunk");
  return { json, bin };
}

export function parseGlb(bytes: ArrayBuffer): GlbPart[] {
  const { json, bin } = chunksOf(bytes);
  const required = json.extensionsRequired ?? [];
  if (required.length > 0) {
    // Draco and other compression (#51)
    throw new Error(`GLB: needs ${required.join(", ")}`);
  }
  const reader = new Reader(json, bin);
  const parts: GlbPart[] = [];
  const visit = (
    index: number,
    parent: Matrix,
    turning: GlbPart["spin"],
    depth: number,
  ): void => {
    const node = json.nodes?.[index];
    if (node === undefined || depth > 32) throw new Error("GLB: bad node tree");
    const name = node.name ?? "";
    const matrix = product(parent, localMatrix(node));
    const axis = /^spin_([xyz])/.exec(name)?.[1] as "x" | "y" | "z" | undefined;
    const spin =
      axis === undefined ? turning : { axis, pivot: point(matrix, [0, 0, 0]) };
    if (node.mesh !== undefined) {
      for (const primitive of json.meshes?.[node.mesh]?.primitives ?? []) {
        if ((primitive.mode ?? TRIANGLES) !== TRIANGLES) continue;
        parts.push(reader.part(name, primitive, matrix, spin));
      }
    }
    for (const child of node.children ?? []) {
      visit(child, matrix, spin, depth + 1);
    }
  };
  for (const root of json.scenes?.[json.scene ?? 0]?.nodes ?? []) {
    visit(root, IDENTITY, null, 0);
  }
  return parts;
}
