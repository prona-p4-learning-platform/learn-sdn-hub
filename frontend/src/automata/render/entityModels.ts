// The models of placed entities (#111, #174) and where each is drawn: the
// team's model of a building where there is one (models.ts), and else a
// placeholder built in code (buildingPlaceholders.ts), which stays within
// the boxes that collide (core's entityBoxes), with a collar at every port
// (#218, collars.ts). Belts (Task 5) are the boxes themselves, dark, with an
// arrow per metre in the direction of flow; each length, rise and cut has
// its own model. A ground pile (Task 6) shows the model of each kind of item
// in it (#140), a death crate (Task 8) lies on the ground, and a planted
// sapling is the generated trees' model, small until it has grown.
// Buildings of later tiers are plain boxes in their group's colour, with a
// dark strip low on the front so the rotation shows. Vertices are laid out
// as placeholders.ts does, so the entity layer draws them with the objects'
// shader.

import {
  BUILDING_IDS,
  BUILDING_SHAPES,
  type BuildingId,
  type Entity,
  type EntityConfig,
  type ItemId,
  LEAF_COLOURS,
  entityBoxes,
  entityOrigin,
  isDeathCrate,
  isGrownTree,
  isPile,
  isPlanted,
  isRunKind,
  riseOf,
  runBoxes,
  runShape,
  treeBiome,
} from "@learn-sdn-hub/automata-core";

import { pileItems } from "../world/container";
import { DARK, YELLOW, buildingPlaceholder } from "./buildingPlaceholders";
import { addCollars } from "./collars";
import { heldPlaceholder, itemPlaceholder } from "./itemPlaceholders";
import { assetModel } from "./models";
import {
  Builder,
  PLACEHOLDER_FLOATS,
  SURFACE,
  type Vec3,
  placeholders,
} from "./placeholders";

const GROUPS: { from: BuildingId; colour: Vec3 }[] = [
  { from: "furnace", colour: [0.85, 0.5, 0.2] }, // production machines
  { from: "burnerExtractor", colour: [0.72, 0.36, 0.26] }, // extractors
  { from: "woodenSupport", colour: [0.9, 0.78, 0.28] }, // logistics
  { from: "woodenChest", colour: [0.55, 0.38, 0.22] }, // storage
  { from: "woodenPole", colour: [0.32, 0.5, 0.85] }, // power
  { from: "workbench", colour: [0.62, 0.62, 0.6] }, // building pieces
];
const BELT: Vec3 = [0.24, 0.25, 0.28];
// where the items of a pile lie in its cell, metres, and how large they are
const PILE_SPOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.26, 0.1],
  [-0.24, 0.17],
  [0.06, -0.26],
  [-0.22, -0.2],
  [0.05, 0.27],
];
const PILE_SCALE = 0.8;
const UNKNOWN_ITEM: ItemId = "stone";
// a sapling beside its tree, which is 7 m high
const SAPLING_SCALE = 0.15;

// the colour of a building without a placeholder of its own, by its group
function groupColour(kind: BuildingId): Vec3 {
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

// an arrow on each metre of a belt, a wide box and a narrow one ahead of
// it, each on the highest step under it
function addArrows(builder: Builder, config: EntityConfig): void {
  const run = runShape(config);
  if (run === null) return;
  const steps = runBoxes(run);
  const part = (halfWidth: number, z0: number, z1: number): void => {
    const under = steps.filter(({ min, max }) => max[2] > z0 && min[2] < z1);
    const y = Math.max(...under.map(({ max }) => max[1]));
    builder.box([-halfWidth, y, z0], [halfWidth, y + 0.015, z1], YELLOW);
  };
  for (let metre = run.from; metre < run.to; metre++) {
    const z = metre + 0.5 - run.length / 2;
    part(0.2, z - 0.2, z);
    part(0.08, z, z + 0.2);
  }
}

// a building without its collars: the placeholder, or its boxes
function placeholder(
  kind: BuildingId,
  height: number,
  config: EntityConfig,
): Builder {
  const known = buildingPlaceholder(kind, height);
  if (known !== null) return known;
  const builder = new Builder();
  const colour = isRunKind(kind) ? BELT : groupColour(kind);
  for (const { min, max } of entityBoxes({ kind, height, config })) {
    builder.box([min[0], min[1], min[2]], [max[0], max[1], max[2]], colour);
  }
  if (isRunKind(kind)) addArrows(builder, config);
  else {
    const [width, depth] = BUILDING_SHAPES[kind].size;
    const half = (width / 2) * 0.6;
    builder.box(
      [-half, 0.1, depth / 2],
      [half, Math.min(0.4, height / 2), depth / 2 + 0.02],
      DARK,
    );
  }
  return builder;
}

// a building's own model, without its collars; one file cannot show every
// height of a piece or every shape of a belt
function buildingModel(
  kind: BuildingId,
  height: number,
  config: EntityConfig,
): Builder {
  const fixed = BUILDING_SHAPES[kind].heights === null && !isRunKind(kind);
  const own = fixed ? assetModel(kind) : null;
  return own === null
    ? placeholder(kind, height, config)
    : new Builder().add(own);
}

export function entityModel(
  kind: BuildingId,
  height: number,
  config: EntityConfig = {},
): Float32Array {
  if (isPlanted({ kind })) return placeholders().tree;
  const builder = buildingModel(kind, height, config);
  addCollars(builder, kind, height);
  return builder.build();
}

// the ghost of the build mode (Task 4): the same model, white and tinted
// all over, so the instance's colour (green or red) shows, and the ports in
// their own colours
export function ghostModel(
  kind: BuildingId,
  height: number,
  config: EntityConfig = {},
): Float32Array {
  const builder = buildingModel(kind, height, config);
  const { data } = builder;
  for (let i = 0; i < data.length; i += PLACEHOLDER_FLOATS) {
    for (let c = 0; c < 3; c++) data[i + 6 + c] = 1;
    data[i + 9] = SURFACE.tinted;
  }
  addCollars(builder, kind, height);
  return builder.build();
}

// an item as it lies in a pile and on belts (#8, #219)
export function itemModel(item: ItemId): Float32Array {
  return assetModel(item) ?? itemPlaceholder(item).build();
}

const HELD_SCALE = 0.6;

// an item in a hand: its grip at the origin (#225), or the item itself, a
// little smaller and around the hand
export function heldModel(item: ItemId): Float32Array {
  const own = assetModel(`${item}_held`) ?? heldPlaceholder(item)?.build();
  return (
    own ??
    new Builder()
      .add(itemModel(item), { at: [0, -0.03, 0.02], scale: HELD_SCALE })
      .build()
  );
}

export const ENTITY_INSTANCE_FLOATS = 12; // as the objects' instances

// a model, built when it is first drawn, and where it is drawn
export interface ModelInstances {
  model: () => Float32Array;
  data: number[];
}

// one drawing of an entity: its model, where the model's origin is from the
// entity's, its yaw, the colour of its tinted parts and its scale
interface Part {
  key: string;
  model: () => Float32Array;
  offset: readonly [number, number, number];
  yaw: number;
  colour: Vec3;
  scale: number;
}

function partsOf(entity: Entity): Part[] {
  const { entityId, kind, height, config } = entity;
  const rise = riseOf(config) / 256;
  if (isPile(entity)) {
    const items = pileItems(config);
    // never nothing: a pile of items this client does not know
    return (items.length > 0 ? items : [UNKNOWN_ITEM])
      .slice(0, PILE_SPOTS.length)
      .map((item, i) => ({
        key: `item:${item}`,
        model: () => itemModel(item),
        offset: [PILE_SPOTS[i][0], rise, PILE_SPOTS[i][1]],
        yaw: i * 1.1,
        colour: [1, 1, 1],
        scale: PILE_SCALE,
      }));
  }
  const building = {
    key: entityModelKey(kind, height, config),
    model: () => entityModel(kind, height, config),
  };
  if (isPlanted(entity)) {
    const [r, g, b] = LEAF_COLOURS[treeBiome(config)];
    return [
      {
        ...building,
        offset: [0, rise, 0],
        yaw: (entityId * 2.4) % (2 * Math.PI), // no two alike in a row
        colour: [r / 255, g / 255, b / 255],
        scale: isGrownTree(entity) ? 1 : SAPLING_SCALE,
      },
    ];
  }
  return [
    {
      ...building,
      offset: [0, isDeathCrate(entity) ? rise : 0, 0],
      yaw: (entity.rotation * Math.PI) / 2,
      colour: [1, 1, 1],
      scale: 1,
    },
  ];
}

// the instances to draw, per model: the model's origin relative to the
// anchor (metres), its yaw (a rotation turns clockwise seen from above,
// as the shader's compass yaw does), its tint (white for buildings), its
// scale, how dark it is underground (0-1), upright; one per entity, for a
// pile one per kind of item
export function entityInstances(
  entities: Iterable<Entity>,
  anchorX: number,
  anchorZ: number,
  underground: (entity: Entity) => number = () => 0,
): Map<string, ModelInstances> {
  const out = new Map<string, ModelInstances>();
  for (const entity of entities) {
    const [x, y, z] = entityOrigin(entity);
    const dark = underground(entity);
    for (const part of partsOf(entity)) {
      let model = out.get(part.key);
      if (model === undefined) {
        model = { model: part.model, data: [] };
        out.set(part.key, model);
      }
      const { offset, yaw, colour, scale } = part;
      model.data.push(
        x + offset[0] - anchorX,
        y + offset[1],
        z + offset[2] - anchorZ,
        yaw,
        ...colour,
        scale,
        dark,
        0,
        0,
        0,
      );
    }
  }
  return out;
}
