// Placeholder models of buildings (#111, #174) until the team's models
// (Task 10): the boxes core's shapeBoxes gives, the same that collide,
// coloured by the kind's group, with a dark strip low on the front so the
// rotation shows (building pieces have no front). Vertices are laid out as
// placeholders.ts does, so the entity layer draws them with the objects'
// shader.

import {
  BUILDING_IDS,
  BUILDING_SHAPES,
  type BuildingId,
  type Entity,
  modelOrigin,
  shapeBoxes,
} from "@learn-sdn-hub/automata-core";

import { Builder, type Vec3 } from "./placeholders";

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
const FRONT: Vec3 = [0.12, 0.12, 0.14];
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
];

export function entityColour(kind: BuildingId): Vec3 {
  if (kind === "workbench") return WORKBENCH;
  if (kind === "lantern") return LANTERN;
  if (kind === "dismantleCrate") return CRATE;
  const index = BUILDING_IDS.indexOf(kind);
  let colour = GROUPS[0].colour;
  for (const group of GROUPS) {
    if (index >= BUILDING_IDS.indexOf(group.from)) colour = group.colour;
  }
  return colour;
}

// one model per kind, and per height for pieces of adjustable height
export function entityModelKey(kind: BuildingId, height: number): string {
  return BUILDING_SHAPES[kind].heights === null ? kind : `${kind}:${height}`;
}

export function entityModel(kind: BuildingId, height: number): Float32Array {
  const builder = new Builder();
  const colour = entityColour(kind);
  for (const { min, max } of shapeBoxes(kind, height)) {
    builder.box([min[0], min[1], min[2]], [max[0], max[1], max[2]], colour);
  }
  if (!WITHOUT_FRONT.includes(kind)) {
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
// tinted, so the instance's colour (green or red) shows
export function ghostModel(kind: BuildingId, height: number): Float32Array {
  const builder = new Builder();
  for (const { min, max } of shapeBoxes(kind, height)) {
    builder.box(
      [min[0], min[1], min[2]],
      [max[0], max[1], max[2]],
      [1, 1, 1],
      1,
    );
  }
  return builder.build();
}

export const ENTITY_INSTANCE_FLOATS = 12; // as the objects' instances

// the instances to draw, per model: the model's origin relative to the
// anchor (metres), its yaw (a rotation turns clockwise seen from above,
// as the shader's compass yaw does), white (no tint), scale 1, upright
export function entityInstances(
  entities: Iterable<Entity>,
  anchorX: number,
  anchorZ: number,
): Map<string, { kind: BuildingId; height: number; data: number[] }> {
  const out = new Map<
    string,
    { kind: BuildingId; height: number; data: number[] }
  >();
  for (const entity of entities) {
    const key = entityModelKey(entity.kind, entity.height);
    let model = out.get(key);
    if (model === undefined) {
      model = { kind: entity.kind, height: entity.height, data: [] };
      out.set(key, model);
    }
    const [x, y, z] = modelOrigin(entity.kind, entity.cell, entity.rotation);
    model.data.push(
      x - anchorX,
      y,
      z - anchorZ,
      (entity.rotation * Math.PI) / 2,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      0,
    );
  }
  return out;
}
