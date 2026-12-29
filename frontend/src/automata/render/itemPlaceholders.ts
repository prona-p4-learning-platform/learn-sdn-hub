// Placeholder models of the items (#8, #111, #219; Stage 3 Task 10): within
// a 0.4 m cube, the origin at its bottom centre, at most 200 triangles.
// Ground piles show them, icons are rendered from them (icons.ts), and
// belts will carry them (Stage 4). What a player holds has a model of its
// own (#225): the grip at the origin, the handle up +y, its front towards
// +z; an item without one is held as it is, a little smaller.

import type { ItemId } from "@learn-sdn-hub/automata-core";

import {
  BRICK,
  COPPER,
  DARK,
  DARK_BRICK,
  DARK_COPPER,
  DARK_STONE,
  DARK_WOOD,
  LIGHT_BRICK,
  LIGHT_WOOD,
  METAL,
  STONE,
  WOOD,
} from "./buildingPlaceholders";
import { Builder, SURFACE, type Vec3 } from "./placeholders";

const GREEN: Vec3 = [0.3, 0.62, 0.25];
const LIGHT_GREEN: Vec3 = [0.45, 0.75, 0.32];
const AMBER: Vec3 = [0.92, 0.6, 0.14];
const COAL: Vec3 = [0.13, 0.13, 0.15];
const LIGHT_COAL: Vec3 = [0.24, 0.24, 0.27];
const FLINT: Vec3 = [0.44, 0.46, 0.5];
const WHITE: Vec3 = [0.93, 0.93, 0.9];
const RED: Vec3 = [0.85, 0.25, 0.3];
const SCREEN: Vec3 = [0.4, 0.95, 0.7];

type Build = (b: Builder) => void;

// a lying cylinder along x
function log(
  b: Builder,
  at: Vec3,
  radius: number,
  length: number,
  colour: Vec3,
  sides = 6,
): void {
  const piece = new Builder().cylinder(
    [0, -length / 2, 0],
    radius,
    length,
    colour,
    { sides },
  );
  b.add(piece, { at, turn: [0, 0, Math.PI / 2] });
}

// a lump of rock with pieces of ore in it
function ore(colour: Vec3, rock: Vec3 = STONE): Build {
  return (b) => {
    b.taper([-0.17, 0, -0.14], [0.13, 0.17, 0.15], 0.05, rock)
      .taper([-0.02, 0, -0.17], [0.18, 0.12, 0.04], 0.04, rock)
      .taper([-0.12, 0.17, -0.09], [0.07, 0.27, 0.08], 0.05, rock);
    const spots: [Vec3, number][] = [
      [[-0.1, 0.17, 0.09], 0.07],
      [[0.09, 0.14, 0.08], 0.065],
      [[0.1, 0.11, -0.08], 0.06],
      [[-0.03, 0.26, 0.01], 0.07],
      [[-0.13, 0.08, 0.1], 0.05],
    ];
    for (const [at, size] of spots) {
      b.crystal(at, size, size * 1.1, colour, SURFACE.plain);
    }
  };
}

function lumps(colour: Vec3, light: Vec3): Build {
  return (b) => {
    b.taper([-0.18, 0, -0.1], [0.02, 0.15, 0.1], 0.05, colour)
      .taper([0.01, 0, -0.16], [0.18, 0.13, 0.03], 0.05, light)
      .taper([-0.02, 0, 0.02], [0.16, 0.12, 0.17], 0.04, colour)
      .taper([-0.09, 0.12, -0.08], [0.09, 0.26, 0.08], 0.05, light);
  };
}

// bars, bricks or beams: two below, one across
function stack(size: Vec3, colour: Vec3, top: Vec3, inset = 0): Build {
  const [w, h, d] = size;
  return (b) => {
    for (const z of [-d - 0.015, 0.015]) {
      b.taper([-w / 2, 0, z], [w / 2, h, z + d], inset, colour);
    }
    b.taper([-w / 2, h, -d / 2], [w / 2, 2 * h, d / 2], inset, top);
  };
}

// a suit: a helmet over a torso with sleeves
function suit(colour: Vec3, trim: Vec3): Build {
  return (b) => {
    b.taper([-0.11, 0, -0.07], [0.11, 0.24, 0.07], 0.01, colour)
      .box([-0.115, 0.06, -0.075], [0.115, 0.09, 0.075], trim)
      .box([-0.19, 0.06, -0.05], [-0.11, 0.23, 0.05], colour)
      .box([0.11, 0.06, -0.05], [0.19, 0.23, 0.05], colour)
      .taper([-0.08, 0.24, -0.08], [0.08, 0.39, 0.08], 0.025, trim)
      .box([-0.055, 0.28, 0.06], [0.055, 0.34, 0.085], DARK);
  };
}

function axeHead(b: Builder, y: number, scale: number): void {
  const [h, reach] = [0.09 * scale, 0.2 * scale];
  // a wedge: thick at the handle, broad and thin at its edge
  const t = 0.045 * scale;
  const back = -0.06 * scale;
  b.box([-t, y - h / 2, back], [t, y + h / 2, 0.05 * scale], FLINT);
  const [z0, z1] = [0.05 * scale, reach];
  b.face(
    [
      [t, y - h / 2, z0],
      [0, y - h, z1],
      [0, y + h, z1],
      [t, y + h / 2, z0],
    ].reverse() as Vec3[],
    DARK_STONE,
  )
    .face(
      [
        [-t, y + h / 2, z0],
        [0, y + h, z1],
        [0, y - h, z1],
        [-t, y - h / 2, z0],
      ].reverse() as Vec3[],
      DARK_STONE,
    )
    .face(
      [
        [-t, y + h / 2, z0],
        [t, y + h / 2, z0],
        [0, y + h, z1],
      ].reverse() as Vec3[],
      FLINT,
    )
    .face(
      [
        [t, y - h / 2, z0],
        [-t, y - h / 2, z0],
        [0, y - h, z1],
      ].reverse() as Vec3[],
      FLINT,
    );
}

function axe(b: Builder): void {
  b.box([-0.02, -0.14, -0.025], [0.02, 0.5, 0.025], WOOD).box(
    [-0.026, -0.14, -0.031],
    [0.026, 0.02, 0.031],
    DARK_WOOD,
  );
  axeHead(b, 0.41, 1);
}

function pickaxe(b: Builder): void {
  b.box([-0.02, -0.14, -0.025], [0.02, 0.5, 0.025], WOOD)
    .box([-0.026, -0.14, -0.031], [0.026, 0.02, 0.031], DARK_WOOD)
    .box([-0.04, 0.38, -0.07], [0.04, 0.47, 0.07], FLINT);
  for (const side of [1, -1]) {
    const spike = new Builder().cylinder([0, 0, 0], 0.045, 0.2, DARK_STONE, {
      top: 0,
      sides: 4,
    });
    b.add(spike, {
      at: [0, 0.425, side * 0.06],
      turn: [side * (Math.PI / 2 + 0.25), 0, 0],
    });
  }
}

function scanner(b: Builder): void {
  b.box([-0.03, -0.12, -0.03], [0.03, 0.02, 0.03], DARK_WOOD)
    .box([-0.1, 0.02, -0.05], [0.1, 0.2, 0.05], COPPER)
    .box([-0.11, 0.09, -0.055], [0.11, 0.12, 0.055], WOOD)
    .box([-0.075, 0.05, -0.06], [0.075, 0.17, -0.05], SCREEN, SURFACE.glowing)
    .cylinder([0, 0.2, 0], 0.015, 0.08, METAL, { sides: 5 })
    .cylinder([0, 0.27, 0], 0.075, 0.03, METAL, { top: 0.1, sides: 8 });
}

function salve(b: Builder): void {
  b.cylinder([0, 0, 0], 0.13, 0.2, WHITE, { sides: 8 })
    .cylinder([0, 0.2, 0], 0.145, 0.07, DARK_WOOD, { sides: 8 })
    .cylinder([0, 0.17, 0], 0.133, 0.03, RED, { sides: 8 });
  // a cross on both sides: others see one, the player the other
  for (const [z0, z1] of [
    [0.115, 0.135],
    [-0.135, -0.115],
  ]) {
    b.box([-0.02, 0.03, z0], [0.02, 0.15, z1], RED).box(
      [-0.06, 0.07, z0],
      [0.06, 0.11, z1],
      RED,
    );
  }
}

// a tool laid down so that it fits the cube of an item
function lying(tool: Build): Build {
  return (b) => {
    const model = new Builder();
    tool(model);
    b.add(model, { at: [0.1, 0.078, 0], turn: [0, 0, 0.75], scale: 0.62 });
  };
}

const ITEMS: Record<ItemId, Build> = {
  wood: (b) => {
    log(b, [0, 0.075, -0.08], 0.075, 0.38, DARK_WOOD);
    log(b, [0, 0.075, 0.08], 0.075, 0.38, WOOD);
    log(b, [0, 0.21, 0], 0.075, 0.38, DARK_WOOD);
  },
  resin: (b) =>
    b
      .crystal([-0.05, 0.08, 0], 0.1, 0.24, AMBER, SURFACE.plain)
      .crystal([0.1, 0.05, 0.06], 0.07, 0.15, [1, 0.74, 0.3], SURFACE.plain),
  sapling: (b) => {
    b.taper([-0.09, 0, -0.09], [0.09, 0.1, 0.09], 0.02, DARK_WOOD)
      .box([-0.012, 0.1, -0.012], [0.012, 0.27, 0.012], WOOD)
      .crystal([0, 0.29, 0], 0.07, 0.1, LIGHT_GREEN, SURFACE.plain);
    for (const [turn, y] of [
      [0.4, 0.2],
      [2.5, 0.23],
      [4.5, 0.18],
    ]) {
      const leaf = new Builder().crystal(
        [0, 0, 0],
        0.04,
        0.12,
        GREEN,
        SURFACE.plain,
      );
      b.add(leaf, { at: [0, y, 0], turn: [1.1, turn, 0] });
    }
  },
  stone: (b) =>
    b
      .taper([-0.18, 0, -0.13], [0.12, 0.2, 0.14], 0.06, STONE)
      .taper([0.02, 0, -0.16], [0.19, 0.12, 0.06], 0.04, DARK_STONE),
  copperOre: ore(COPPER),
  coal: lumps(COAL, LIGHT_COAL),
  stoneAxe: lying(axe),
  stonePickaxe: lying(pickaxe),
  salve,
  scanner: (b) => {
    const model = new Builder();
    scanner(model);
    b.add(model, { at: [0, 0.12, 0], turn: [0, Math.PI, 0], scale: 0.92 });
  },
  copperIngot: stack([0.34, 0.11, 0.13], COPPER, [0.93, 0.6, 0.38], 0.025),
  stoneBrick: stack([0.32, 0.12, 0.15], BRICK, LIGHT_BRICK),
  charcoal: (b) => {
    log(b, [0, 0.06, -0.07], 0.055, 0.32, COAL, 5);
    log(b, [0.02, 0.06, 0.07], 0.055, 0.3, LIGHT_COAL, 5);
    b.add(
      new Builder().cylinder([0, -0.15, 0], 0.05, 0.3, COAL, { sides: 5 }),
      { at: [0, 0.16, 0], turn: [Math.PI / 2, 0.5, 0] },
    );
  },
  copperWire: (b) =>
    // a spool
    b
      .cylinder([0, 0, 0], 0.17, 0.04, DARK_WOOD, { sides: 10 })
      .cylinder([0, 0.04, 0], 0.13, 0.2, COPPER, { sides: 10 })
      .cylinder([0, 0.09, 0], 0.137, 0.025, DARK_COPPER, { sides: 10 })
      .cylinder([0, 0.165, 0], 0.137, 0.025, DARK_COPPER, { sides: 10 })
      .cylinder([0, 0.24, 0], 0.17, 0.04, DARK_WOOD, { sides: 10 }),
  copperSheet: (b) => {
    for (let i = 0; i < 3; i++) {
      const sheet = new Builder().box(
        [-0.17, 0, -0.14],
        [0.17, 0.025, 0.14],
        i === 1 ? DARK_COPPER : COPPER,
      );
      b.add(sheet, { at: [0, i * 0.045, 0], turn: [0, (i - 1) * 0.16, 0] });
    }
  },
  woodenBeam: stack([0.39, 0.09, 0.1], LIGHT_WOOD, WOOD),
  wiredFrame: (b) => {
    for (const x of [-0.17, 0.12]) {
      b.box([x, 0, -0.06], [x + 0.05, 0.36, 0.06], LIGHT_WOOD);
    }
    b.box([-0.17, 0, -0.06], [0.17, 0.05, 0.06], WOOD).box(
      [-0.17, 0.31, -0.06],
      [0.17, 0.36, 0.06],
      WOOD,
    );
    for (let i = 0; i < 4; i++) {
      const y = 0.09 + i * 0.06;
      b.box([-0.18, y, -0.07], [0.18, y + 0.02, 0.07], COPPER);
    }
  },
  brickHousing: (b) => {
    b.box([-0.18, 0, -0.14], [0.18, 0.06, 0.14], DARK_BRICK)
      .box([-0.18, 0.06, -0.14], [-0.11, 0.28, 0.14], BRICK)
      .box([0.11, 0.06, -0.14], [0.18, 0.28, 0.14], BRICK)
      .box([-0.11, 0.06, -0.14], [0.11, 0.28, -0.08], DARK_BRICK)
      .box([-0.19, 0.28, -0.15], [0.19, 0.34, 0.15], COPPER);
  },
  heatSuit: suit([0.88, 0.45, 0.16], [0.95, 0.75, 0.3]),
  coldSuit: suit([0.28, 0.5, 0.82], [0.85, 0.9, 0.95]),
  ironOre: ore([0.62, 0.3, 0.22]),
  limestone: lumps([0.84, 0.82, 0.73], [0.92, 0.9, 0.82]),
  thrumite: ore([0.66, 0.4, 0.92], DARK_STONE),
  sulfur: ore([0.93, 0.87, 0.2], [0.68, 0.65, 0.5]),
  pyrelithOre: ore([1, 0.36, 0.12], [0.27, 0.2, 0.2]),
  sand: (b) =>
    b
      .cylinder([0, 0, 0], 0.19, 0.2, [0.88, 0.78, 0.52], { top: 0.03 })
      .cylinder([0.09, 0, 0.09], 0.1, 0.09, [0.94, 0.85, 0.6], { top: 0.02 }),
  rimeglass: (b) =>
    b
      .crystal([0, 0.1, 0], 0.08, 0.29, [0.5, 0.9, 0.95], SURFACE.plain)
      .crystal([-0.11, 0.06, 0.04], 0.06, 0.18, [0.7, 0.96, 1], SURFACE.plain)
      .crystal([0.1, 0.05, 0.06], 0.06, 0.15, [0.4, 0.78, 0.9], SURFACE.plain),
  ice: (b) =>
    b
      .taper([-0.16, 0, -0.14], [0.12, 0.24, 0.14], 0.02, [0.74, 0.88, 0.97])
      .taper([0, 0, 0.02], [0.19, 0.14, 0.18], 0.015, [0.86, 0.95, 1]),
};

export function itemPlaceholder(item: ItemId): Builder {
  const builder = new Builder();
  ITEMS[item](builder);
  return builder;
}

// tools and healing items, as they are held (#225)
const HELD: Partial<Record<ItemId, Build>> = {
  stoneAxe: axe,
  stonePickaxe: pickaxe,
  scanner,
  salve: (b) => {
    const jar = new Builder();
    salve(jar);
    b.add(jar, { at: [0, -0.04, 0], scale: 0.75 });
  },
};

// the items with a model for the hand of their own
export const HELD_IDS = Object.keys(HELD) as ItemId[];

export function heldPlaceholder(item: ItemId): Builder | null {
  const build = HELD[item];
  if (build === undefined) return null;
  const builder = new Builder();
  build(builder);
  return builder;
}
