// Writes one blockout GLB per building into ../blockouts/, plus all.glb with
// every building side by side (automata/assets/README.md, "Blockouts"). The
// shapes come from core's catalogue (#215-#220), so models built around a
// blockout fit the grid, the ports and the wires the game uses.
//
//   npx ts-node --transpile-only automata/assets/tools/blockouts.ts
//
// Each building is a node named after its id, its origin at the bottom
// centre of the footprint (#51), with these children:
//   <id>_footprint      the box's edges and the floor cells, as lines
//   <id>_port<n>_...    a port: its node origin is the anchor (#216); a belt
//                       or pipe stub half a cell long outside the box, an
//                       arrow for in or out, and the collar space inside the
//                       box as lines (#218); an item cube on belt stubs
//   <id>_wire<n>        a wire anchor (#220)
//   <id>_run            the run a support carries through its top cell
//   <id>_player         a 1.8 m player off the front right corner, for scale
//
// Colours: input blue, output orange, both ways green, fuel red, wires
// yellow. Pieces of adjustable height are shown 4 m tall.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  BELT_WIDTH,
  BUILDING_IDS,
  PILE_KIND,
  PLANT_KIND,
  BUILDING_SHAPES,
  type BuildingId,
  type BuildingShape,
  COLLAR_DEPTH,
  ITEM_SIZE,
  PIPE_DIAMETER,
  PORT_HEIGHT,
  type PortSpec,
  RUN_IDS,
  faceNormal,
  portAnchor,
  wireAnchors,
} from "../../core/src/catalog";

type V3 = [number, number, number];
type Rgba = [number, number, number, number];

const SHOWN_HEIGHT = 4; // for supports and vertical pieces
const STUB_LENGTH = 0.5; // outside the box
const BELT_DEPTH = 0.25; // a belt's body below its surface
const PLAYER_HEIGHT = 1.8;
const PLAYER_WIDTH = 0.6;
const EYE_HEIGHT = 1.6;

const COLOURS: Record<string, Rgba> = {
  footprint: [0.55, 0.55, 0.55, 1],
  in: [0.15, 0.4, 0.95, 1],
  out: [1, 0.5, 0.05, 1],
  both: [0.2, 0.75, 0.3, 1],
  fuel: [0.9, 0.15, 0.1, 1],
  wire: [1, 0.85, 0.1, 1],
  run: [0.4, 0.45, 0.55, 1],
  player: [0.55, 0.3, 0.85, 1],
};

// --- geometry ---------------------------------------------------------------

class Geometry {
  readonly triangles: number[] = [];
  readonly normals: number[] = [];
  readonly lines: number[] = [];

  triangle(a: V3, b: V3, c: V3): this {
    const u = sub(b, a);
    const v = sub(c, a);
    const n = normalise([
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ]);
    for (const p of [a, b, c]) {
      this.triangles.push(...p);
      this.normals.push(...n);
    }
    return this;
  }

  // a convex quad, counter-clockwise seen from outside
  quad(a: V3, b: V3, c: V3, d: V3): this {
    return this.triangle(a, b, c).triangle(a, c, d);
  }

  line(a: V3, b: V3): this {
    this.lines.push(...a, ...b);
    return this;
  }

  box(min: V3, max: V3): this {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    return this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1])
      .quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0])
      .quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0])
      .quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1])
      .quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])
      .quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
  }

  boxLines(min: V3, max: V3): this {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    for (const y of [y0, y1]) {
      this.line([x0, y, z0], [x1, y, z0])
        .line([x1, y, z0], [x1, y, z1])
        .line([x1, y, z1], [x0, y, z1])
        .line([x0, y, z1], [x0, y, z0]);
    }
    for (const [x, z] of [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ]) {
      this.line([x, y0, z], [x, y1, z]);
    }
    return this;
  }

  octahedron(radius: number): this {
    const r = radius;
    const ring: V3[] = [
      [r, 0, 0],
      [0, 0, -r],
      [-r, 0, 0],
      [0, 0, r],
    ];
    for (let i = 0; i < 4; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % 4];
      this.triangle(a, b, [0, r, 0]).triangle(b, a, [0, -r, 0]);
    }
    return this;
  }
}

function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function normalise(v: V3): V3 {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function axisBox(a: V3, b: V3): [V3, V3] {
  return [
    [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
    [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
  ];
}

// A port's frame: a along the outward normal, b along the face, c up. The
// faces are axis-aligned, so boxes in this frame stay axis-aligned.
function portFrame(port: PortSpec): (a: number, b: number, c: number) => V3 {
  const [nx, , nz] = faceNormal(port.face);
  const t: V3 = [nz, 0, -nx];
  return (a, b, c) => [a * nx + b * t[0], c, a * nz + b * t[2]];
}

function portGeometry(port: PortSpec): Geometry {
  const at = portFrame(port);
  const g = new Geometry();
  const frameBox = (a: V3, b: V3) => {
    const [min, max] = axisBox(at(...a), at(...b));
    g.box(min, max);
  };
  const frameLines = (a: V3, b: V3) => {
    const [min, max] = axisBox(at(...a), at(...b));
    g.boxLines(min, max);
  };

  // the collar's space inside the box: the port cell's face, COLLAR_DEPTH deep
  frameLines([-COLLAR_DEPTH, -0.5, -PORT_HEIGHT], [0, 0.5, 1 - PORT_HEIGHT]);

  let arrowHeight: number;
  if (port.kind === "item") {
    const half = BELT_WIDTH / 2;
    frameBox([0, -half, -BELT_DEPTH], [STUB_LENGTH, half, 0]);
    const item = ITEM_SIZE / 2;
    frameLines([0.05, -item, 0], [0.05 + ITEM_SIZE, item, ITEM_SIZE]);
    arrowHeight = 0.01;
  } else {
    const radius = PIPE_DIAMETER / 2;
    const ring = Array.from({ length: 8 }, (_, i) => {
      const angle = ((i + 0.5) * Math.PI) / 4;
      return [radius * Math.cos(angle), radius * Math.sin(angle)];
    });
    for (let i = 0; i < 8; i++) {
      const [b0, c0] = ring[i];
      const [b1, c1] = ring[(i + 1) % 8];
      g.quad(
        at(0, b0, c0),
        at(0, b1, c1),
        at(STUB_LENGTH, b1, c1),
        at(STUB_LENGTH, b0, c0),
      );
      g.triangle(
        at(STUB_LENGTH, 0, 0),
        at(STUB_LENGTH, b0, c0),
        at(STUB_LENGTH, b1, c1),
      );
    }
    arrowHeight = radius + 0.02;
  }

  // the arrow lies flat above the stub, pointing the way things flow
  const arrow = (from: number, to: number) => {
    const p = (a: number, b: number) => at(a, b, arrowHeight);
    g.triangle(p(from, -0.15), p(to, 0), p(from, 0.15));
    g.triangle(p(from, 0.15), p(to, 0), p(from, -0.15));
  };
  if (port.flow === "out") arrow(0.1, 0.45);
  else if (port.flow === "in") arrow(0.45, 0.1);
  else {
    arrow(0.27, 0.45);
    arrow(0.23, 0.05);
  }
  return g;
}

function footprintGeometry(shape: BuildingShape, height: number): Geometry {
  const [width, depth] = shape.size;
  const g = new Geometry().boxLines(
    [-width / 2, 0, -depth / 2],
    [width / 2, height, depth / 2],
  );
  for (let x = 1; x < width; x++) {
    g.line([x - width / 2, 0, -depth / 2], [x - width / 2, 0, depth / 2]);
  }
  for (let z = 1; z < depth; z++) {
    g.line([-width / 2, 0, z - depth / 2], [width / 2, 0, z - depth / 2]);
  }
  return g;
}

function playerGeometry(): Geometry {
  const half = PLAYER_WIDTH / 2;
  const g = new Geometry().box([-half, 0, -half], [half, PLAYER_HEIGHT, half]);
  // eye height, a ring a little outside the body
  const ring = half + 0.05;
  return g
    .line([-ring, EYE_HEIGHT, -ring], [ring, EYE_HEIGHT, -ring])
    .line([ring, EYE_HEIGHT, -ring], [ring, EYE_HEIGHT, ring])
    .line([ring, EYE_HEIGHT, ring], [-ring, EYE_HEIGHT, ring])
    .line([-ring, EYE_HEIGHT, ring], [-ring, EYE_HEIGHT, -ring]);
}

// --- glTF ---------------------------------------------------------------------

interface GltfNode {
  name: string;
  translation?: V3;
  mesh?: number;
  children?: number[];
  extras?: Record<string, unknown>;
}

class GlbWriter {
  private readonly json = {
    asset: { version: "2.0", generator: "learn-sdn-hub automata blockouts" },
    scene: 0,
    scenes: [{ nodes: [] as number[] }],
    nodes: [] as GltfNode[],
    meshes: [] as object[],
    materials: [] as object[],
    accessors: [] as object[],
    bufferViews: [] as object[],
    buffers: [] as { byteLength: number }[],
  };
  private readonly data: Buffer[] = [];
  private byteLength = 0;
  private readonly materialIndex = new Map<string, number>();

  private material(name: string): number {
    let index = this.materialIndex.get(name);
    if (index === undefined) {
      index = this.json.materials.length;
      this.json.materials.push({
        name: `blockout_${name}`,
        doubleSided: true,
        pbrMetallicRoughness: {
          baseColorFactor: COLOURS[name],
          metallicFactor: 0,
          roughnessFactor: 1,
        },
      });
      this.materialIndex.set(name, index);
    }
    return index;
  }

  private accessor(values: number[], bounds: boolean): number {
    const bytes = Buffer.from(new Float32Array(values).buffer);
    this.json.bufferViews.push({
      buffer: 0,
      byteOffset: this.byteLength,
      byteLength: bytes.length,
      target: 34962, // ARRAY_BUFFER
    });
    this.data.push(bytes);
    this.byteLength += bytes.length; // floats keep 4-byte alignment
    const accessor: Record<string, unknown> = {
      bufferView: this.json.bufferViews.length - 1,
      componentType: 5126, // FLOAT
      count: values.length / 3,
      type: "VEC3",
    };
    if (bounds) {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < values.length; i++) {
        min[i % 3] = Math.min(min[i % 3], values[i]);
        max[i % 3] = Math.max(max[i % 3], values[i]);
      }
      accessor.min = min;
      accessor.max = max;
    }
    this.json.accessors.push(accessor);
    return this.json.accessors.length - 1;
  }

  mesh(name: string, geometry: Geometry, colour: string): number {
    const material = this.material(colour);
    const primitives: object[] = [];
    if (geometry.triangles.length > 0) {
      primitives.push({
        mode: 4, // TRIANGLES
        material,
        attributes: {
          POSITION: this.accessor(geometry.triangles, true),
          NORMAL: this.accessor(geometry.normals, false),
        },
      });
    }
    if (geometry.lines.length > 0) {
      primitives.push({
        mode: 1, // LINES
        material,
        attributes: { POSITION: this.accessor(geometry.lines, true) },
      });
    }
    this.json.meshes.push({ name, primitives });
    return this.json.meshes.length - 1;
  }

  node(node: GltfNode): number {
    this.json.nodes.push(node);
    return this.json.nodes.length - 1;
  }

  root(node: number): void {
    this.json.scenes[0].nodes.push(node);
  }

  toGlb(): Buffer {
    this.json.buffers = [{ byteLength: this.byteLength }];
    let json = Buffer.from(JSON.stringify(this.json), "utf8");
    json = Buffer.concat([
      json,
      Buffer.alloc((4 - (json.length % 4)) % 4, 0x20),
    ]);
    const bin = Buffer.concat(this.data);
    const header = Buffer.alloc(12);
    const total = 12 + 8 + json.length + 8 + bin.length;
    header.writeUInt32LE(0x46546c67, 0); // "glTF"
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(total, 8);
    const chunk = (type: number, body: Buffer) => {
      const head = Buffer.alloc(8);
      head.writeUInt32LE(body.length, 0);
      head.writeUInt32LE(type, 4);
      return Buffer.concat([head, body]);
    };
    return Buffer.concat([
      header,
      chunk(0x4e4f534a, json), // JSON
      chunk(0x004e4942, bin), // BIN
    ]);
  }
}

// --- buildings ----------------------------------------------------------------

function shownHeight(shape: BuildingShape): number {
  if (!shape.heights) return shape.size[2];
  const [min, max] = shape.heights;
  return Math.min(max, Math.max(min, SHOWN_HEIGHT));
}

function portName(port: PortSpec, index: number): string {
  return `port${index}_${port.kind}_${port.flow}${port.fuel ? "_fuel" : ""}`;
}

function addBuilding(gltf: GlbWriter, id: BuildingId, at: V3): number {
  const shape = BUILDING_SHAPES[id];
  const height = shownHeight(shape);
  const [width, depth] = shape.size;
  const children: number[] = [];
  const child = (
    name: string,
    geometry: Geometry,
    colour: string,
    translation?: V3,
  ) =>
    children.push(
      gltf.node({
        name: `${id}_${name}`,
        translation,
        mesh: gltf.mesh(`${id}_${name}`, geometry, colour),
      }),
    );

  child("footprint", footprintGeometry(shape, height), "footprint");
  shape.ports.forEach((port, index) => {
    const colour = port.fuel ? "fuel" : port.flow;
    const anchor = portAnchor(shape, port, height);
    child(portName(port, index), portGeometry(port), colour, [...anchor]);
  });
  wireAnchors(shape, height).forEach((anchor, index) => {
    child(`wire${index}`, new Geometry().octahedron(0.15), "wire", [...anchor]);
  });
  if (shape.carriesRun) {
    const half = BELT_WIDTH / 2;
    const surface = height - 1 + PORT_HEIGHT;
    child(
      "run",
      new Geometry().box(
        [-half, surface - BELT_DEPTH, -0.5],
        [half, surface, 0.5],
      ),
      "run",
    );
  }
  // off the front right corner, clear of every port stub
  child("player", playerGeometry(), "player", [
    width / 2 + 1,
    0,
    depth / 2 + 1,
  ]);

  return gltf.node({
    name: id,
    translation: at,
    children,
    extras: {
      catalogueId: id,
      size: [width, depth, height],
      heights: shape.heights ? [...shape.heights] : null,
    },
  });
}

// belts have pieces of their own in the brief (#226), no building's box;
// piles show their items, and planted trees look like generated ones
const NO_BLOCKOUT: readonly string[] = [...RUN_IDS, PILE_KIND, PLANT_KIND];
const BLOCKOUT_IDS = BUILDING_IDS.filter((id) => !NO_BLOCKOUT.includes(id));

function main(): void {
  const out = join(__dirname, "..", "blockouts");
  mkdirSync(out, { recursive: true });

  for (const id of BLOCKOUT_IDS) {
    const gltf = new GlbWriter();
    gltf.root(addBuilding(gltf, id, [0, 0, 0]));
    writeFileSync(join(out, `${id}.glb`), gltf.toGlb());
  }

  // every building in rows, in catalogue order, for comparing sizes
  const all = new GlbWriter();
  const ROW_LENGTH = 60;
  let x = 0;
  let z = 0;
  let rowDepth = 0;
  for (const id of BLOCKOUT_IDS) {
    const [width, depth] = BUILDING_SHAPES[id].size;
    if (x > 0 && x + width > ROW_LENGTH) {
      x = 0;
      z += rowDepth + 4;
      rowDepth = 0;
    }
    all.root(addBuilding(all, id, [x + width / 2, 0, z + depth / 2]));
    x += width + 3; // room for the player figure
    rowDepth = Math.max(rowDepth, depth);
  }
  writeFileSync(join(out, "all.glb"), all.toGlb());

  console.log(`${BLOCKOUT_IDS.length} blockouts and all.glb written to ${out}`);
}

main();
