// Placeholder models of buildings (#111, #174) until the team's models
// (Task 10): the boxes core's entityBoxes gives, the same that collide,
// coloured by the kind's group, with a dark strip low on the front so the
// rotation shows (building pieces have no front). Belts (Task 5) are dark,
// with an arrow per metre in the direction of flow; each length, rise and
// cut has its own model. Every port has a collar (#218) until the shared
// models (Task 11), so one sees where belts go in and out. A ground pile
// (Task 6) is a cube per kind of item it shows, in the item's colour, a
// death crate (Task 8) a dark box that lies on the ground, and a planted
// sapling the generated trees' model, small until it has grown.
// Vertices are laid out as placeholders.ts does, so the entity layer draws
// them with the objects' shader.

import {
  BUILDING_IDS,
  BUILDING_SHAPES,
  type BuildingId,
  type Entity,
  type EntityConfig,
  type ItemId,
  LEAF_COLOURS,
  type ModelBox,
  type PortSpec,
  entityBoxes,
  entityOrigin,
  faceNormal,
  isDeathCrate,
  isGrownTree,
  isPile,
  isPlanted,
  isRunKind,
  portAnchor,
  riseOf,
  runBoxes,
  runShape,
  treeBiome,
} from "@learn-sdn-hub/automata-core";

import { pileItems } from "../world/container";
import { Builder, type Vec3, placeholders } from "./placeholders";

const GROUPS: { from: BuildingId; colour: Vec3 }[] = [
  { from: "furnace", colour: [0.85, 0.5, 0.2] }, // production machines
  { from: "burnerExtractor", colour: [0.72, 0.36, 0.26] }, // extractors
  { from: "woodenSupport", colour: [0.9, 0.78, 0.28] }, // logistics
  { from: "woodenChest", colour: [0.55, 0.38, 0.22] }, // storage
  { from: "woodenPole", colour: [0.32, 0.5, 0.85] }, // power
  { from: "workbench", colour: [0.62, 0.62, 0.6] }, // building pieces
];
const WORKBENCH: Vec3 = [0.6, 0.44, 0.28];
const LANTERN: Vec3 = [0.98, 0.9, 0.55];
const CRATE: Vec3 = [0.75, 0.45, 0.2]; // the dismantle crate (Task 4)
const DEATH_CRATE: Vec3 = [0.36, 0.2, 0.26];
const BELT: Vec3 = [0.24, 0.25, 0.28];
const ARROW: Vec3 = [0.9, 0.78, 0.28];
const FRONT: Vec3 = [0.12, 0.12, 0.14];
// the ports' colours, as the asset brief's blockouts have them
const PORT_IN: Vec3 = [0.15, 0.4, 0.95];
const PORT_OUT: Vec3 = [1, 0.5, 0.05];
const PORT_BOTH: Vec3 = [0.2, 0.75, 0.3];
const PORT_FUEL: Vec3 = [0.9, 0.15, 0.1];
// the cubes of a pile: their size, metres, where they lie in its cell, and
// their colours until the items have icons (#174); parts look like metal
const CUBE = 0.26;
const PILE_SPOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.26, 0.1],
  [-0.24, 0.17],
  [0.06, -0.26],
  [-0.22, -0.2],
  [0.05, 0.27],
];
const ITEM_COLOURS: Partial<Record<ItemId, Vec3>> = {
  wood: [0.5, 0.35, 0.2],
  resin: [0.9, 0.6, 0.15],
  sapling: [0.3, 0.65, 0.25],
  stone: [0.55, 0.55, 0.53],
  copperOre: [0.75, 0.42, 0.25],
  coal: [0.12, 0.12, 0.13],
  charcoal: [0.2, 0.18, 0.17],
  salve: [0.85, 0.3, 0.4],
  copperIngot: [0.85, 0.5, 0.3],
  copperWire: [0.85, 0.5, 0.3],
  copperSheet: [0.85, 0.5, 0.3],
  stoneBrick: [0.65, 0.4, 0.33],
  woodenBeam: [0.62, 0.45, 0.26],
  ironOre: [0.55, 0.33, 0.28],
  limestone: [0.82, 0.8, 0.7],
  sulfur: [0.9, 0.85, 0.2],
  sand: [0.88, 0.78, 0.52],
  ice: [0.7, 0.88, 0.95],
  rimeglass: [0.6, 0.8, 0.9],
};
const OTHER_ITEM: Vec3 = [0.6, 0.63, 0.68];
// a sapling beside its tree, which is 7 m high
const SAPLING_SCALE = 0.15;
// a support's foot reaches this far down, so stacked ones show no gap
// above the head of the one below, and none on sloping ground
const FOOT = 0.5;
const WITHOUT_FRONT: readonly BuildingId[] = [
  "foundation",
  "ramp",
  "wall",
  "roof",
  "stairs",
  "railing",
  "window",
  "lantern",
  "woodenSupport",
  "dismantleCrate",
  "deathCrate",
];

export function entityColour(kind: BuildingId): Vec3 {
  if (kind === "workbench") return WORKBENCH;
  if (kind === "lantern") return LANTERN;
  if (kind === "dismantleCrate") return CRATE;
  if (isDeathCrate({ kind })) return DEATH_CRATE;
  if (isRunKind(kind)) return BELT;
  const index = BUILDING_IDS.indexOf(kind);
  let colour = GROUPS[0].colour;
  for (const group of GROUPS) {
    if (index >= BUILDING_IDS.indexOf(group.from)) colour = group.colour;
  }
  return colour;
}

// one model per kind, per height for pieces of adjustable height, and per
// geometry for runs
export function entityModelKey(
  kind: BuildingId,
  height: number,
  config: EntityConfig = {},
): string {
  const run = isRunKind(kind) ? runShape(config) : null;
  if (run !== null) {
    return `${kind}:${run.length}:${run.rise}:${run.from}:${run.to}`;
  }
  return BUILDING_SHAPES[kind].heights === null ? kind : `${kind}:${height}`;
}

function modelBoxes(
  kind: BuildingId,
  height: number,
  config: EntityConfig,
): ModelBox[] {
  // a death crate's rise moves its instance, not the model
  const own = isDeathCrate({ kind }) ? {} : config;
  const boxes = entityBoxes({ kind, height, config: own });
  if (!BUILDING_SHAPES[kind].carriesRun) return boxes;
  return boxes.map(({ min, max }) => ({
    min: [min[0], min[1] - FOOT, min[2]],
    max,
  }));
}

export function portColour({ flow, fuel }: PortSpec): Vec3 {
  if (fuel) return PORT_FUEL;
  if (flow === "both") return PORT_BOTH;
  return flow === "in" ? PORT_IN : PORT_OUT;
}

// a coloured frame around a dark opening at each port; what goes in has a
// brow above it, what comes out a lip below, so colour is not the only sign
function addCollars(builder: Builder, kind: BuildingId, height: number): void {
  const shape = BUILDING_SHAPES[kind];
  for (const port of shape.ports) {
    const [x, y, z] = portAnchor(shape, port, height);
    const [nx, , nz] = faceNormal(port.face);
    // from the wall outwards; half: half its width
    const plate = (
      half: number,
      bottom: number,
      top: number,
      out: number,
      colour: Vec3,
    ): void => {
      const [hx, hz] = nx === 0 ? [half, 0] : [0, half];
      builder.box(
        [
          x - hx + Math.min(0, nx * out),
          y + bottom,
          z - hz + Math.min(0, nz * out),
        ],
        [
          x + hx + Math.max(0, nx * out),
          y + top,
          z + hz + Math.max(0, nz * out),
        ],
        colour,
      );
    };
    const colour = portColour(port);
    plate(0.4, -0.2, 0.48, 0.03, colour);
    plate(0.3, -0.1, 0.38, 0.04, FRONT);
    if (port.flow !== "out") plate(0.4, 0.4, 0.48, 0.12, colour);
    if (port.flow !== "in") plate(0.4, -0.2, -0.12, 0.12, colour);
  }
}

// an arrow on each metre of a belt, a wide box and a narrow one ahead of
// it, each on the highest step under it
function addArrows(builder: Builder, config: EntityConfig): void {
  const run = runShape(config);
  if (run === null) return;
  const steps = runBoxes(run);
  const part = (halfWidth: number, z0: number, z1: number): void => {
    const under = steps.filter(({ min, max }) => max[2] > z0 && min[2] < z1);
    const y = Math.max(...under.map(({ max }) => max[1]));
    builder.box([-halfWidth, y, z0], [halfWidth, y + 0.015, z1], ARROW);
  };
  for (let metre = run.from; metre < run.to; metre++) {
    const z = metre + 0.5 - run.length / 2;
    part(0.2, z - 0.2, z);
    part(0.08, z, z + 0.2);
  }
}

export function entityModel(
  kind: BuildingId,
  height: number,
  config: EntityConfig = {},
): Float32Array {
  if (isPlanted({ kind })) return placeholders().tree;
  const builder = new Builder();
  if (isPile({ kind })) {
    const half = CUBE / 2;
    return builder
      .box([-half, 0, -half], [half, CUBE, half], [1, 1, 1], 1)
      .build();
  }
  const colour = entityColour(kind);
  for (const { min, max } of modelBoxes(kind, height, config)) {
    builder.box([min[0], min[1], min[2]], [max[0], max[1], max[2]], colour);
  }
  addCollars(builder, kind, height);
  if (isRunKind(kind)) addArrows(builder, config);
  else if (!WITHOUT_FRONT.includes(kind)) {
    const [width, depth] = BUILDING_SHAPES[kind].size;
    const half = (width / 2) * 0.6;
    builder.box(
      [-half, 0.1, depth / 2],
      [half, Math.min(0.4, height / 2), depth / 2 + 0.02],
      FRONT,
    );
  }
  return builder.build();
}

// the ghost of the build mode (Task 4): the same boxes, white and fully
// tinted, so the instance's colour (green or red) shows, and the ports in
// their own colours
export function ghostModel(
  kind: BuildingId,
  height: number,
  config: EntityConfig = {},
): Float32Array {
  const builder = new Builder();
  for (const { min, max } of modelBoxes(kind, height, config)) {
    builder.box(
      [min[0], min[1], min[2]],
      [max[0], max[1], max[2]],
      [1, 1, 1],
      1,
    );
  }
  addCollars(builder, kind, height);
  return builder.build();
}

export const ENTITY_INSTANCE_FLOATS = 12; // as the objects' instances

// a model and where it is drawn
export interface ModelInstances {
  kind: BuildingId;
  height: number;
  config: EntityConfig;
  data: number[];
}

// one drawing of an entity's model: where its origin is from the entity's,
// its yaw, the colour of its tinted parts and its scale
interface Part {
  offset: readonly [number, number, number];
  yaw: number;
  colour: Vec3;
  scale: number;
}

function partsOf(entity: Entity): Part[] {
  const { entityId, config } = entity;
  const rise = riseOf(config) / 256;
  if (isPile(entity)) {
    const colours = pileItems(config).map(
      (item) => ITEM_COLOURS[item] ?? OTHER_ITEM,
    );
    return (colours.length > 0 ? colours : [OTHER_ITEM])
      .slice(0, PILE_SPOTS.length)
      .map((colour, i) => ({
        offset: [PILE_SPOTS[i][0], rise, PILE_SPOTS[i][1]],
        yaw: i * 1.1,
        colour,
        scale: 1,
      }));
  }
  if (isPlanted(entity)) {
    const [r, g, b] = LEAF_COLOURS[treeBiome(config)];
    return [
      {
        offset: [0, rise, 0],
        yaw: (entityId * 2.4) % (2 * Math.PI), // no two alike in a row
        colour: [r / 255, g / 255, b / 255],
        scale: isGrownTree(entity) ? 1 : SAPLING_SCALE,
      },
    ];
  }
  const yaw = (entity.rotation * Math.PI) / 2;
  const up = isDeathCrate(entity) ? rise : 0;
  return [{ offset: [0, up, 0], yaw, colour: [1, 1, 1], scale: 1 }];
}

// the instances to draw, per model: the model's origin relative to the
// anchor (metres), its yaw (a rotation turns clockwise seen from above,
// as the shader's compass yaw does), its tint (white for buildings), its
// scale, upright; one per entity, for a pile one per kind of item
export function entityInstances(
  entities: Iterable<Entity>,
  anchorX: number,
  anchorZ: number,
): Map<string, ModelInstances> {
  const out = new Map<string, ModelInstances>();
  for (const entity of entities) {
    const { kind, height, config } = entity;
    const key = entityModelKey(kind, height, config);
    let model = out.get(key);
    if (model === undefined) {
      model = { kind, height, config, data: [] };
      out.set(key, model);
    }
    const [x, y, z] = entityOrigin(entity);
    for (const { offset, yaw, colour, scale } of partsOf(entity)) {
      model.data.push(
        x + offset[0] - anchorX,
        y + offset[1],
        z + offset[2] - anchorZ,
        yaw,
        ...colour,
        scale,
        0,
        0,
        0,
        0,
      );
    }
  }
  return out;
}
