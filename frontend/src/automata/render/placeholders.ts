// Placeholder models built in code (#111, #174): simple shapes in palette
// colours with a distinct silhouette per kind, until the team's models
// exist. Each vertex: position (3), normal (3), colour (3) and its surface
// (1). The models of buildings, items and avatars are built with the same
// Builder (buildingPlaceholders.ts, itemPlaceholders.ts, avatar.ts), and a
// GLB file's model is laid out alike (gltf/palette.ts).

export const PLACEHOLDER_FLOATS = 10;

// what a surface does with its colour: keeps it, takes the instance's
// colour (leaves by biome, ore colours, a player's suit), or glows
// whatever the light (lanterns)
export const SURFACE = { plain: 0, tinted: 1, glowing: 2 } as const;

export type PlaceholderName =
  | "tree"
  | "stone"
  | "branch"
  | "rock"
  | "wall"
  | "deposit"
  | "wreck"
  | "sealedWreck"
  | "vault"
  | "seal";

export type Vec3 = [number, number, number];

const BARK: Vec3 = [0.42, 0.3, 0.2];
const STONE: Vec3 = [0.55, 0.55, 0.53];
const RUST: Vec3 = [0.45, 0.32, 0.24];
const ANCIENT: Vec3 = [0.36, 0.38, 0.42];
const WHITE: Vec3 = [1, 1, 1];

// where a part of a model goes: turned about x, then z, then y (radians),
// scaled, then moved
export interface Placement {
  at?: Vec3;
  turn?: Vec3;
  scale?: number;
}

// builds placeholder models; every face is given counter-clockwise as seen
// from outside. surface: one of SURFACE
export class Builder {
  readonly data: number[] = [];

  private vertex(p: Vec3, n: Vec3, colour: Vec3, surface: number) {
    this.data.push(...p, ...n, ...colour, surface);
  }

  // a flat convex polygon
  face(points: readonly Vec3[], colour: Vec3, surface = 0): this {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const length = Math.hypot(...n);
    const unit = n.map((value) => value / length) as Vec3;
    for (let i = 1; i + 1 < points.length; i++) {
      for (const p of [a, points[i], points[i + 1]]) {
        this.vertex(p, unit, colour, surface);
      }
    }
    return this;
  }

  // a box whose top is smaller by inset on each side
  taper(min: Vec3, max: Vec3, inset: number, colour: Vec3, surface = 0): this {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const low: Vec3[] = [
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y0, z0],
      [x0, y0, z0],
    ];
    const high: Vec3[] = [
      [x0 + inset, y1, z1 - inset],
      [x1 - inset, y1, z1 - inset],
      [x1 - inset, y1, z0 + inset],
      [x0 + inset, y1, z0 + inset],
    ];
    this.face(high, colour, surface);
    this.face([...low].reverse(), colour, surface);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.face([low[i], low[j], high[j], high[i]], colour, surface);
    }
    return this;
  }

  // an upright cylinder or, with another radius at the top, a cone's part
  cylinder(
    [x, y, z]: Vec3, // the middle of its bottom
    radius: number,
    height: number,
    colour: Vec3,
    { top = radius, sides = 8, surface = 0 } = {},
  ): this {
    const ring = (r: number, level: number): Vec3[] =>
      Array.from({ length: sides }, (_, i) => {
        const angle = (-2 * Math.PI * (i + 0.5)) / sides;
        return [x + r * Math.cos(angle), level, z + r * Math.sin(angle)];
      });
    const low = ring(radius, y);
    const high = ring(top, y + height);
    if (top > 0) this.face(high, colour, surface);
    this.face([...low].reverse(), colour, surface);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.face(
        top > 0
          ? [low[i], low[j], high[j], high[i]]
          : [low[i], low[j], high[i]],
        colour,
        surface,
      );
    }
    return this;
  }

  // another model, or what was built of one, as a part of this one
  add(
    model: Builder | ArrayLike<number>,
    { at = [0, 0, 0], turn = [0, 0, 0], scale = 1 }: Placement = {},
  ): this {
    const data = model instanceof Builder ? model.data : model;
    const [sx, sy, sz] = turn.map(Math.sin);
    const [cx, cy, cz] = turn.map(Math.cos);
    const turned = (x: number, y: number, z: number): Vec3 => {
      const [y1, z1] = [y * cx - z * sx, y * sx + z * cx];
      const [x2, y2] = [x * cz - y1 * sz, x * sz + y1 * cz];
      return [x2 * cy + z1 * sy, y2, z1 * cy - x2 * sy];
    };
    for (let i = 0; i < data.length; i += PLACEHOLDER_FLOATS) {
      const p = turned(data[i], data[i + 1], data[i + 2]);
      this.vertex(
        [0, 1, 2].map((axis) => p[axis] * scale + at[axis]) as Vec3,
        turned(data[i + 3], data[i + 4], data[i + 5]),
        [data[i + 6], data[i + 7], data[i + 8]],
        data[i + 9],
      );
    }
    return this;
  }

  // an axis-aligned box from min to max, counter-clockwise from outside
  box(min: Vec3, max: Vec3, colour: Vec3, surface = 0): this {
    const faces: [Vec3, Vec3[]][] = [
      [
        [1, 0, 0],
        [
          [max[0], min[1], max[2]],
          [max[0], min[1], min[2]],
          [max[0], max[1], min[2]],
          [max[0], max[1], max[2]],
        ],
      ],
      [
        [-1, 0, 0],
        [
          [min[0], min[1], min[2]],
          [min[0], min[1], max[2]],
          [min[0], max[1], max[2]],
          [min[0], max[1], min[2]],
        ],
      ],
      [
        [0, 1, 0],
        [
          [min[0], max[1], max[2]],
          [max[0], max[1], max[2]],
          [max[0], max[1], min[2]],
          [min[0], max[1], min[2]],
        ],
      ],
      [
        [0, -1, 0],
        [
          [min[0], min[1], min[2]],
          [max[0], min[1], min[2]],
          [max[0], min[1], max[2]],
          [min[0], min[1], max[2]],
        ],
      ],
      [
        [0, 0, 1],
        [
          [min[0], min[1], max[2]],
          [max[0], min[1], max[2]],
          [max[0], max[1], max[2]],
          [min[0], max[1], max[2]],
        ],
      ],
      [
        [0, 0, -1],
        [
          [max[0], min[1], min[2]],
          [min[0], min[1], min[2]],
          [min[0], max[1], min[2]],
          [max[0], max[1], min[2]],
        ],
      ],
    ];
    for (const [n, [a, b, c, d]] of faces) {
      for (const p of [a, b, c, a, c, d]) this.vertex(p, n, colour, surface);
    }
    return this;
  }

  // an octahedron: a crystal
  crystal(
    centre: Vec3,
    radius: number,
    height: number,
    colour: Vec3,
    surface = 1,
  ): this {
    const [x, y, z] = centre;
    const top: Vec3 = [x, y + height, z];
    const bottom: Vec3 = [x, y - height / 3, z];
    const ring: Vec3[] = [
      [x + radius, y, z],
      [x, y, z - radius],
      [x - radius, y, z],
      [x, y, z + radius],
    ];
    for (let i = 0; i < 4; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % 4];
      for (const [tip, order] of [
        [top, [a, b]],
        [bottom, [b, a]],
      ] as [Vec3, Vec3[]][]) {
        const [p, q] = order;
        const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
        const v = [tip[0] - p[0], tip[1] - p[1], tip[2] - p[2]];
        const n: Vec3 = [
          u[1] * v[2] - u[2] * v[1],
          u[2] * v[0] - u[0] * v[2],
          u[0] * v[1] - u[1] * v[0],
        ];
        const length = Math.hypot(...n);
        const unit = n.map((value) => value / length) as Vec3;
        for (const point of [p, q, tip]) {
          this.vertex(point, unit, colour, surface);
        }
      }
    }
    return this;
  }

  build(): Float32Array {
    return Float32Array.from(this.data);
  }
}

function wreck(sealed: boolean): Float32Array {
  const b = new Builder()
    .box([-4, 0, -4], [4, 3, -3.5], RUST)
    .box([-4, 0, -3.5], [-3.5, 3, 3.5], RUST)
    .box([3.5, 0, -3.5], [4, 2.2, 3.5], RUST)
    .box([-4, 2.6, -4], [1, 3, 2], RUST); // what is left of the roof
  if (sealed) b.box([-4, 0, 3.5], [4, 3, 4], RUST);
  else
    b.box([-4, 0, 3.5], [-1, 3, 4], RUST).box([1, 0, 3.5], [4, 2.4, 4], RUST);
  return b.build();
}

function seal(): Float32Array {
  const b = new Builder().box([-5.5, 0, -5.5], [5.5, 0.3, 5.5], ANCIENT);
  const ring: [number, number][] = [
    [0, -5],
    [3.5, -3.5],
    [5, 0],
    [3.5, 3.5],
    [0, 5],
    [-3.5, 3.5],
    [-5, 0],
    [-3.5, -3.5],
  ];
  for (const [x, z] of ring)
    b.box([x - 0.6, 0, z - 0.6], [x + 0.6, 4, z + 0.6], ANCIENT);
  return b.crystal([0, 1.5, 0], 1, 2, WHITE).build();
}

export function placeholders(): Record<PlaceholderName, Float32Array> {
  return {
    tree: new Builder()
      .box([-0.25, 0, -0.25], [0.25, 4, 0.25], BARK)
      .box([-1.5, 3, -1.5], [1.5, 5.5, 1.5], WHITE, 1)
      .box([-1, 5.5, -1], [1, 7, 1], WHITE, 1)
      .build(),
    stone: new Builder().box([-0.25, 0, -0.2], [0.25, 0.3, 0.2], STONE).build(),
    branch: new Builder()
      .box([-0.6, 0, -0.06], [0.6, 0.12, 0.06], BARK)
      .build(),
    rock: new Builder()
      .box([-1.6, 0, -1.4], [1.4, 2, 1.6], STONE)
      .box([-0.6, 1.5, -0.8], [1.2, 2.8, 0.6], STONE)
      .build(),
    wall: new Builder().crystal([0, 0, 0], 0.8, 1.4, WHITE).build(),
    deposit: new Builder()
      .box([-1.5, -0.2, -1.5], [1.5, 0.3, 1.5], WHITE, 1)
      .crystal([0, 0.3, 0], 0.7, 1, WHITE)
      .build(),
    wreck: wreck(false),
    sealedWreck: wreck(true),
    vault: new Builder()
      .box([-3, 0, -3], [3, 4, 3], ANCIENT)
      .box([-1.2, 0, 3], [1.2, 3, 3.2], WHITE, 1) // the door
      .build(),
    seal: seal(),
  };
}
