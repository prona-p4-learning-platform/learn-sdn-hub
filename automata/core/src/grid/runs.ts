// Runs (Stage 3 Task 5; #53, #60, #75, #167, #216, #226, #238): a belt
// between two anchors, ports or supports at most 16 m apart, is one entity.
// It takes the cells strictly between its anchors' cells; a support's top
// cell and a port's cell stay the building's own. The entity's rotation is
// the direction of flow (0: towards +z, as a building's front), its cell
// the lowest corner of the whole run, its configuration the geometry:
//
// - length: metres (cells) from anchor to anchor, 1-15
// - rise: how much higher the end stands than the start, whole metres,
//   negative when it falls, at most half the length (1:2)
// - from, to: the metres still there, [from, to) counted along the flow;
//   left out when whole. Cutting a metre out (#238) leaves runs with the
//   same length and rise, so a slope stays exactly as it was.
//
// A belt's surface passes 0.5 m above the bottom of its anchors' cells
// (#216) and rises evenly in between. Later stages derive what a run
// connects to from the grid: its end faces a port, a support's top cell or
// another run's start (runEnds, grid/drag.ts). Nothing stores its anchors,
// so a run stays when one is removed and connects again when it is put
// back (#239).

import { RUN_IDS, type RunId } from "../catalog/buildings";
import { type Face, PORT_HEIGHT, faceNormal } from "../catalog/shapes";
import { floorDiv } from "../math/fixed";
import { type GridCell, type Rotation, turnFace } from "./cells";
import type { Entity, EntityConfig, ModelBox } from "./entities";

export const MAX_RUN_SPAN = 16; // metres between two anchors' cells (#60)
export const MAX_RUN_CELLS = MAX_RUN_SPAN - 1;

const RUNS: readonly string[] = RUN_IDS;

export function isRunKind(kind: string): kind is RunId {
  return RUNS.includes(kind);
}

export interface RunShape {
  length: number;
  rise: number;
  from: number;
  to: number;
}

type RunEntity = Pick<Entity, "cell" | "rotation" | "config">;

const isWhole = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value);

// the geometry in a run's configuration, or null if it is none
export function runShape(config: EntityConfig): RunShape | null {
  const { length, rise } = config;
  const from = config.from ?? 0;
  const to = config.to ?? length;
  if (!isWhole(length) || !isWhole(rise) || !isWhole(from) || !isWhole(to)) {
    return null;
  }
  if (length < 1 || length > MAX_RUN_CELLS) return null;
  if (2 * Math.abs(rise) > length) return null;
  if (from < 0 || to > length || from >= to) return null;
  return { length, rise, from, to };
}

export function runConfig(shape: RunShape): EntityConfig {
  const { length, rise, from, to } = shape;
  return from === 0 && to === length
    ? { length, rise }
    : { length, rise, from, to };
}

function shapeOf(run: RunEntity): RunShape {
  const shape = runShape(run.config);
  if (shape === null) throw new Error("not a run");
  return shape;
}

// the direction of flow
export function runHeading(rotation: Rotation): Face {
  return turnFace("+z", rotation);
}

// the rotation whose flow has this direction
export function headingRotation(heading: Face): Rotation {
  for (const rotation of [0, 1, 2] as const) {
    if (runHeading(rotation) === heading) return rotation;
  }
  return 3;
}

export function oppositeFace(face: Face): Face {
  return turnFace(face, 2);
}

// the metres of a run that are there
export function runMetres(run: RunEntity): number {
  const { from, to } = shapeOf(run);
  return to - from;
}

// the size of the whole run on the ground, cut or not
export function runFootprint(run: RunEntity): { width: number; depth: number } {
  const { length } = shapeOf(run);
  return run.rotation % 2 === 0
    ? { width: 1, depth: length }
    : { width: length, depth: 1 };
}

// the grid level of the start and of the end
function levels(run: RunEntity, shape: RunShape): [number, number] {
  const start = run.cell.y + Math.max(0, 0 - shape.rise);
  return [start, start + shape.rise];
}

// the column (x, z) of a metre along the flow
function columnOf(
  run: RunEntity,
  shape: RunShape,
  metre: number,
): [x: number, z: number] {
  const [nx, , nz] = faceNormal(runHeading(run.rotation));
  const along = nx + nz > 0 ? metre : shape.length - 1 - metre;
  return nx !== 0
    ? [run.cell.x + along, run.cell.z]
    : [run.cell.x, run.cell.z + along];
}

// the cells one metre takes: those its belt (0.25 m thick) and the items
// on it (0.4 m tall) pass through, in twentieths of a metre times the
// length, so they stay whole
export function runMetreCells(run: RunEntity, metre: number): GridCell[] {
  const shape = shapeOf(run);
  const { length, rise } = shape;
  const [start] = levels(run, shape);
  const [x, z] = columnOf(run, shape, metre);
  const low = Math.min(rise * metre, rise * (metre + 1));
  const high = Math.max(rise * metre, rise * (metre + 1));
  const unit = 20 * length;
  const first = floorDiv(20 * low + 5 * length, unit);
  const last = floorDiv(20 * high + 18 * length - 1, unit);
  const cells: GridCell[] = [];
  for (let y = first; y <= last; y++) cells.push({ x, y: start + y, z });
  return cells;
}

// every cell the run takes, in the order of flow
export function runCells(run: RunEntity): GridCell[] {
  const { from, to } = shapeOf(run);
  const cells: GridCell[] = [];
  for (let metre = from; metre < to; metre++) {
    cells.push(...runMetreCells(run, metre));
  }
  return cells;
}

// the metre whose column holds the cell, or null if it is not there
export function runMetreAt(
  run: RunEntity,
  cell: { x: number; z: number },
): number | null {
  const shape = shapeOf(run);
  for (let metre = shape.from; metre < shape.to; metre++) {
    const [x, z] = columnOf(run, shape, metre);
    if (x === cell.x && z === cell.z) return metre;
  }
  return null;
}

// the cells a run connects at, at the level of its surface: where it
// starts and ends. A cut end of a sloped run lies between two levels and
// connects to nothing.
export function runEnds(run: RunEntity): {
  start: GridCell | null;
  end: GridCell | null;
} {
  const shape = shapeOf(run);
  const { length, rise, from, to } = shape;
  const [low, high] = levels(run, shape);
  const at = (metre: number, y: number): GridCell => {
    const [x, z] = columnOf(run, shape, metre);
    return { x, y, z };
  };
  return {
    start: from === 0 || rise === 0 ? at(from, low) : null,
    end: to === length || rise === 0 ? at(to - 1, high) : null,
  };
}

// the box of one metre's column of cells
export interface CellColumn {
  x: number;
  z: number;
  minY: number;
  maxY: number; // one above the highest cell
}

export function runColumns(run: RunEntity): CellColumn[] {
  const { from, to } = shapeOf(run);
  return Array.from({ length: to - from }, (_, i) => {
    const cells = runMetreCells(run, from + i);
    return {
      x: cells[0].x,
      z: cells[0].z,
      minY: cells[0].y,
      maxY: cells[cells.length - 1].y + 1,
    };
  });
}

// half the width bodies collide with, and the belt's thickness (#219)
const HALF_WIDTH = 0.375;
const THICKNESS = 0.25;
// where bodies walk on a belt and on a support's head: a position unit
// under the belt's surface at 0.5 m, since a step of 0.5 m (physics STEP)
// already stops a body, and belts on the ground are walked over (#216)
export const RUN_TOP = PORT_HEIGHT - 1 / 256;
const STEPS_PER_METRE_OF_RISE = 8; // 0.125 m each, as stairs have

// what the run is made of, in the model space of the whole run: the flow
// towards +z, the origin at the bottom centre of its lowest row. A level
// run is one flat box, a slope steps a body walks up.
export function runBoxes(shape: RunShape): ModelBox[] {
  const { length, rise, from, to } = shape;
  const start = Math.max(0, 0 - rise) + RUN_TOP;
  const box = (z0: number, z1: number, top: number): ModelBox => ({
    min: [-HALF_WIDTH, top - THICKNESS, z0 - length / 2],
    max: [HALF_WIDTH, top, z1 - length / 2],
  });
  if (rise === 0) return [box(from, to, start)];
  const steps = STEPS_PER_METRE_OF_RISE * Math.abs(rise);
  const boxes: ModelBox[] = [];
  for (let i = 0; i < steps; i++) {
    const z0 = Math.max(from, (length * i) / steps);
    const z1 = Math.min(to, (length * (i + 1)) / steps);
    if (z0 >= z1) continue;
    const higher = rise > 0 ? i + 1 : i; // the step's higher edge
    boxes.push(box(z0, z1, start + (rise * higher) / steps));
  }
  return boxes;
}

// what is left when a metre is cut out (#75, #238): two runs, one or none;
// null if that metre is not there
export function cutRun(run: RunEntity, metre: number): RunShape[] | null {
  const shape = shapeOf(run);
  if (metre < shape.from || metre >= shape.to) return null;
  return [
    { ...shape, to: metre },
    { ...shape, from: metre + 1 },
  ].filter(({ from, to }) => from < to);
}
