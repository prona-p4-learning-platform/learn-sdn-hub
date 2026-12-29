// Placeholder models of the tier 0-1 buildings (#111, Stage 3 Task 10):
// simple shapes in a few colours, each kind with its own silhouette, until
// the team's models exist. Model space as in #51: metres, the origin at the
// bottom centre of the footprint, the front towards +z. Everything stays
// within the boxes core gives a kind (grid/entities.ts), which players
// bump into; bodies end a little before the faces with ports, where the
// collars (collars.ts) are drawn. Kinds of later tiers have none yet.

import { type BuildingId, RUN_TOP } from "@learn-sdn-hub/automata-core";

import { Builder, SURFACE, type Vec3 } from "./placeholders";

export const WOOD: Vec3 = [0.6, 0.44, 0.28];
export const DARK_WOOD: Vec3 = [0.42, 0.3, 0.2];
export const LIGHT_WOOD: Vec3 = [0.72, 0.56, 0.36];
export const STONE: Vec3 = [0.55, 0.55, 0.53];
export const DARK_STONE: Vec3 = [0.4, 0.4, 0.4];
export const BRICK: Vec3 = [0.65, 0.4, 0.33];
export const DARK_BRICK: Vec3 = [0.5, 0.3, 0.25];
export const LIGHT_BRICK: Vec3 = [0.73, 0.47, 0.39];
export const COPPER: Vec3 = [0.85, 0.5, 0.3];
export const DARK_COPPER: Vec3 = [0.62, 0.34, 0.2];
export const METAL: Vec3 = [0.6, 0.63, 0.68];
export const DARK: Vec3 = [0.16, 0.16, 0.19];
export const YELLOW: Vec3 = [0.9, 0.78, 0.28];
export const LAMP: Vec3 = [1, 0.87, 0.55];
const CREAM: Vec3 = [0.85, 0.82, 0.74];
const PURPLE: Vec3 = [0.72, 0.5, 0.95];

// a support's foot reaches this far down, so stacked ones show no gap
// above the head of the one below, and none on sloping ground
const FOOT = 0.5;
// how far a body stays behind a face with a port (collars.ts)
const BEHIND = 0.09;

// where the light of a lantern is, metres above the bottom of its cell
export const LANTERN_LIGHT = 0.75;

// a post at every corner of a square
function posts(
  b: Builder,
  out: number, // from the middle to a post's outer sides
  width: number,
  y0: number,
  y1: number,
  colour: Vec3,
): void {
  for (const x of [-out, out - width]) {
    for (const z of [-out, out - width]) {
      b.box([x, y0, z], [x + width, y1, z + width], colour);
    }
  }
}

function furnace(b: Builder): void {
  const z = 1 - BEHIND;
  b.box([-0.95, 0, -z], [0.95, 1.05, z], STONE)
    .box([-1, 1.05, -1], [1, 1.2, 1], DARK_STONE)
    .taper([-0.85, 1.2, -0.85], [0.85, 1.6, 0.85], 0.35, STONE)
    .cylinder([0, 1.6, 0], 0.32, 0.34, BRICK)
    .cylinder([0, 1.94, 0], 0.38, 0.06, DARK_BRICK)
    // the fire hole beside the output
    .box([0.25, 0.2, z], [0.8, 0.75, 1 - 0.02], DARK_BRICK)
    .box([0.33, 0.27, 1 - 0.02], [0.72, 0.68, 1 - 0.01], DARK);
}

function burnerExtractor(b: Builder): void {
  posts(b, 0.88, 0.2, 0, 1.05, DARK_COPPER);
  b.box([-1, 1.05, -1], [1, 1.25, 1], DARK_STONE)
    // the drill between its legs, and the burner on top
    .cylinder([0, 0.02, 0], 0.04, 0.55, METAL, { top: 0.3 })
    .cylinder([0, 0.57, 0], 0.22, 0.5, DARK)
    .box([-0.7, 1.25, -0.7], [0.7, 2.1, 0.5], COPPER)
    .box([-0.75, 1.55, -0.75], [0.75, 1.7, 0.55], DARK_COPPER)
    .box([-0.35, 1.4, 0.5], [0.35, 1.52, 0.56], DARK)
    .cylinder([0.35, 2.1, -0.35], 0.18, 0.8, DARK_STONE)
    .cylinder([0.35, 2.88, -0.35], 0.23, 0.1, DARK)
    .taper([-0.6, 2.1, -0.5], [0, 2.45, 0.3], 0.12, DARK_COPPER);
}

function woodenChest(b: Builder): void {
  const z = 0.5 - BEHIND;
  b.box([-0.47, 0, -z], [0.47, 0.62, z], WOOD)
    .box([-0.5, 0.62, -z], [0.5, 0.7, z], DARK_WOOD)
    .taper([-0.47, 0.7, -z], [0.47, 0.98, z], 0.12, LIGHT_WOOD);
  for (const x of [-0.36, 0.26]) {
    b.box([x, 0, -z - 0.015], [x + 0.1, 0.7, z + 0.015], METAL);
  }
  b.box([-0.5, 0.28, -0.12], [-0.47, 0.36, 0.12], METAL) // handles
    .box([0.47, 0.28, -0.12], [0.5, 0.36, 0.12], METAL);
}

function woodenSupport(b: Builder, height: number): void {
  const top = height - 1 + RUN_TOP; // where the belt runs (#216)
  posts(b, 0.44, 0.16, -FOOT, top - 0.1, WOOD);
  b.box([-0.5, top - 0.1, -0.5], [0.5, top, 0.5], DARK_WOOD);
  // a ring of cross beams every metre
  for (let y = top - 0.45; y > -FOOT; y -= 1) {
    for (const side of [-0.42, 0.34]) {
      b.box([-0.44, y, side], [0.44, y + 0.12, side + 0.08], LIGHT_WOOD);
      b.box([side, y, -0.44], [side + 0.08, y + 0.12, 0.44], LIGHT_WOOD);
    }
  }
}

function verticalBelt(b: Builder, height: number): void {
  posts(b, 0.5, 0.09, 0, height, DARK_COPPER);
  b.box([-0.33, 0, -0.12], [0.33, height - 0.04, 0.12], DARK).box(
    [-0.5, height - 0.06, -0.41],
    [0.5, height, 0.41],
    COPPER,
  );
  // arrows upwards on both sides
  for (let y = 0.3; y < height - 0.3; y += 1) {
    for (const [z, out] of [
      [0.13, 1],
      [-0.13, -1],
    ]) {
      const tip: Vec3 = [0, y + 0.3, z];
      const [left, right]: Vec3[] = [
        [-0.2 * out, y, z],
        [0.2 * out, y, z],
      ];
      b.face([left, right, tip], YELLOW);
    }
  }
}

// a flat arrow on top of a block, from its middle towards an angle
// (radians from +z towards +x), pointing out or back in
function topArrow(b: Builder, y: number, angle: number, out: boolean): void {
  const [near, far] = out ? [0.1, 0.38] : [0.38, 0.1];
  const half = out ? 0.12 : -0.12; // counter-clockwise from above
  const arrow = new Builder().face(
    [
      [half, 0, near],
      [-half, 0, near],
      [0, 0, far],
    ],
    YELLOW,
  );
  b.add(arrow, { at: [0, y, 0], turn: [0, angle, 0] });
}

const QUARTER = Math.PI / 2;

function hub(b: Builder, colour: Vec3): void {
  const side = 0.5 - BEHIND;
  b.box([-side, 0, -side], [side, 0.86, side], DARK);
  posts(b, 0.49, 0.1, 0, 0.9, colour);
}

function splitter(b: Builder): void {
  hub(b, COPPER);
  b.box([-0.44, 0.86, -0.44], [0.44, 0.94, 0.44], DARK_COPPER);
  // in at the back, out at the front and the sides
  for (const angle of [0, QUARTER, -QUARTER]) topArrow(b, 0.95, angle, true);
  topArrow(b, 0.95, 2 * QUARTER, false);
}

function merger(b: Builder): void {
  hub(b, METAL);
  b.taper([-0.44, 0.86, -0.44], [0.44, 0.95, 0.44], 0.02, DARK_STONE);
  topArrow(b, 0.96, 0, true);
  for (const angle of [2 * QUARTER, QUARTER, -QUARTER]) {
    topArrow(b, 0.96, angle, false);
  }
}

function itemSink(b: Builder): void {
  b.taper([-0.42, 0, -0.42], [0.42, 0.25, 0.42], 0.08, DARK_BRICK)
    .cylinder([0, 0.25, 0.02], 0.3, 0.45, METAL, { top: 0.42 })
    .cylinder([0, 0.7, 0.02], 0.46, 0.14, COPPER)
    .cylinder([0, 0.84, 0.02], 0.36, 0.01, DARK)
    .box([-0.33, 0.25, -0.42], [0.33, 0.9, -0.2], METAL);
}

function foundation(b: Builder): void {
  b.box([-2, 0, -2], [2, 0.86, 2], BRICK).box(
    [-1.96, 0.86, -1.96],
    [1.96, 1, 1.96],
    STONE,
  );
}

// a slope through the front edges of the steps bodies walk up
function ramp(b: Builder): void {
  const [x0, x1] = [-2, 2];
  b.face(
    [
      [x0, 1, 2],
      [x1, 1, 2],
      [x1, 0, -2],
      [x0, 0, -2],
    ],
    STONE,
  )
    .face(
      [
        [x0, 0, -2],
        [x1, 0, -2],
        [x1, 0, 2],
        [x0, 0, 2],
      ],
      BRICK,
    )
    .face(
      [
        [x0, 0, 2],
        [x1, 0, 2],
        [x1, 1, 2],
        [x0, 1, 2],
      ],
      BRICK,
    )
    .face(
      [
        [x0, 0, -2],
        [x0, 0, 2],
        [x0, 1, 2],
      ],
      BRICK,
    )
    .face(
      [
        [x1, 0, 2],
        [x1, 0, -2],
        [x1, 1, 2],
      ],
      BRICK,
    );
}

const STEPS = 32; // as core's, 0.125 m high and deep

function stairs(b: Builder): void {
  for (let i = 0; i < STEPS; i++) {
    const [z0, z1] = [-2 + i / 8, -2 + (i + 1) / 8];
    // two shades in turn, so one sees the steps in flat light
    b.box([-1.9, 0, z0], [1.9, (i + 1) / 8, z1], i % 2 === 0 ? BRICK : STONE);
    for (const x of [-2, 1.9]) {
      b.box([x, 0, z0], [x + 0.1, (i + 1) / 8, z1], DARK_BRICK);
    }
  }
}

function wall(b: Builder): void {
  b.box([-2, 0, -0.5], [2, 0.3, 0.5], DARK_BRICK)
    .box([-2, 3.75, -0.5], [2, 4, 0.5], DARK_BRICK)
    .box([-2, 0.3, -0.5], [-1.75, 3.75, 0.5], BRICK)
    .box([1.75, 0.3, -0.5], [2, 3.75, 0.5], BRICK);
  // courses of bricks between them, in two shades
  for (let i = 0; i < 8; i++) {
    const y = 0.3 + (i * 3.45) / 8;
    b.box(
      [-1.75, y, -0.44],
      [1.75, y + 3.45 / 8, 0.44],
      i % 2 === 0 ? BRICK : LIGHT_BRICK,
    );
  }
}

// a deck of copper sheets on beams along its edges, open underneath
function roof(b: Builder): void {
  for (const side of [-2, 1.75]) {
    b.box([-2, 0, side], [2, 0.75, side + 0.25], WOOD);
    b.box([side, 0, -1.75], [side + 0.25, 0.75, 1.75], WOOD);
  }
  b.box([-2, 0.75, -2], [2, 0.86, 2], DARK_WOOD);
  for (let i = 0; i < 4; i++) {
    b.box([-1.98 + i, 0.86, -2], [-1.02 + i, 1, 2], COPPER);
  }
}

// on the front edge of its strip (#255)
function railing(b: Builder): void {
  for (const x of [-2, -0.09, 1.82]) {
    b.box([x, 0, 0.26], [x + 0.18, 0.9, 0.49], DARK_WOOD);
  }
  b.box([-2, 0.88, 0.25], [2, 1, 0.5], LIGHT_WOOD)
    .box([-2, 0.52, 0.32], [2, 0.64, 0.43], WOOD)
    .box([-2, 0.2, 0.32], [2, 0.32, 0.43], WOOD);
}

function lantern(b: Builder): void {
  b.taper([-0.18, 0, -0.18], [0.18, 0.1, 0.18], 0.06, DARK_WOOD)
    .box([-0.05, 0.1, -0.05], [0.05, 0.56, 0.05], WOOD)
    .box([-0.17, 0.56, -0.17], [0.17, 0.61, 0.17], DARK)
    .box([-0.12, 0.61, -0.12], [0.12, 0.88, 0.12], LAMP, SURFACE.glowing)
    .taper([-0.18, 0.88, -0.18], [0.18, 1, 0.18], 0.12, DARK);
  posts(b, 0.17, 0.035, 0.61, 0.88, DARK);
}

function workbench(b: Builder): void {
  b.box([-1, 0.86, -0.5], [1, 1, 0.5], LIGHT_WOOD)
    .box([-0.9, 0.7, -0.42], [0.9, 0.86, 0.42], DARK_WOOD)
    .box([-0.85, 0.2, -0.4], [0.85, 0.27, 0.4], WOOD)
    // a drawer in front, and boxes on the shelf
    .box([-0.7, 0.72, 0.42], [-0.1, 0.84, 0.45], WOOD)
    .box([-0.45, 0.76, 0.45], [-0.35, 0.8, 0.48], METAL)
    .box([0.1, 0.27, -0.25], [0.65, 0.52, 0.25], COPPER)
    .box([-0.7, 0.27, -0.2], [-0.25, 0.45, 0.2], STONE);
  for (const x of [-0.95, 0.8]) {
    for (const z of [-0.46, 0.31]) {
      b.box([x, 0, z], [x + 0.15, 0.86, z + 0.15], WOOD);
    }
  }
}

// what a removal leaves: an open crate with parts in it
function dismantleCrate(b: Builder): void {
  b.box([-0.45, 0, -0.45], [0.45, 0.08, 0.45], DARK_WOOD);
  posts(b, 0.48, 0.12, 0, 0.72, DARK_WOOD);
  for (let i = 0; i < 3; i++) {
    const [y0, y1] = [0.1 + i * 0.2, 0.25 + i * 0.2];
    for (const side of [-0.45, 0.39]) {
      b.box([-0.45, y0, side], [0.45, y1, side + 0.06], WOOD);
      b.box([side, y0, -0.45], [side + 0.06, y1, 0.45], WOOD);
    }
  }
  b.add(new Builder().box([-0.2, 0, -0.1], [0.2, 0.5, 0.1], COPPER), {
    at: [-0.12, 0.3, 0.05],
    turn: [0.3, 0.5, 0.35],
  }).add(new Builder().box([-0.12, 0, -0.12], [0.12, 0.45, 0.12], METAL), {
    at: [0.18, 0.3, -0.1],
    turn: [-0.25, 0.2, -0.3],
  });
}

// what a player who died had: a closed dark crate with a light cross
function deathCrate(b: Builder): void {
  const colour: Vec3 = [0.36, 0.2, 0.26];
  b.box([-0.38, 0, -0.38], [0.38, 0.52, 0.38], colour)
    .box([-0.4, 0, -0.4], [0.4, 0.08, 0.4], DARK)
    .taper([-0.4, 0.52, -0.4], [0.4, 0.68, 0.4], 0.08, DARK)
    .box([-0.05, 0.68, -0.26], [0.05, 0.7, 0.26], CREAM)
    .box([-0.17, 0.68, 0.04], [0.17, 0.7, 0.14], CREAM);
  for (const [z0, z1] of [
    [0.38, 0.4],
    [-0.4, -0.38],
  ]) {
    b.box([-0.05, 0.14, z0], [0.05, 0.46, z1], CREAM).box(
      [-0.15, 0.3, z0],
      [0.15, 0.38, z1],
      CREAM,
    );
  }
}

// from Stage 4 on (#64); an input on every side
function engineLink(b: Builder): void {
  const side = 2 - BEHIND;
  b.box([-side, 0, -side], [side, 1, side], DARK_BRICK)
    .taper([-1.6, 1, -1.6], [1.6, 2, 1.6], 0.5, BRICK)
    .crystal([0, 3, 0], 0.55, 1.7, PURPLE, SURFACE.glowing);
  for (const angle of [0, 1, 2, 3]) {
    b.add(new Builder().box([-0.12, 0, -0.12], [0.12, 2.4, 0.12], COPPER), {
      at: [
        Math.cos((angle + 0.5) * QUARTER) * 1.3,
        1.6,
        Math.sin((angle + 0.5) * QUARTER) * 1.3,
      ],
    });
  }
}

const MODELS = new Map<BuildingId, (b: Builder, height: number) => void>([
  ["furnace", furnace],
  ["burnerExtractor", burnerExtractor],
  ["woodenSupport", woodenSupport],
  ["verticalBelt", verticalBelt],
  ["splitter", splitter],
  ["merger", merger],
  ["itemSink", itemSink],
  ["woodenChest", woodenChest],
  ["workbench", workbench],
  ["engineLink", engineLink],
  ["foundation", foundation],
  ["ramp", ramp],
  ["wall", wall],
  ["roof", roof],
  ["stairs", stairs],
  ["railing", railing],
  ["lantern", lantern],
  ["dismantleCrate", dismantleCrate],
  ["deathCrate", deathCrate],
]);

// the placeholder of a building at a height (its own, or as chosen), or
// null for a kind without one
export function buildingPlaceholder(
  kind: BuildingId,
  height: number,
): Builder | null {
  const build = MODELS.get(kind);
  if (build === undefined) return null;
  const builder = new Builder();
  build(builder, height);
  return builder;
}
