// Dragging a belt (Stage 3 Task 5; #52, #60, #61, #98, #216, #226,
// #236-#239): from one cell to another along the grid axes, with at most
// one corner. One plan, used by the client's ghost and by the server, so
// both agree on every piece and on the cost.
//
// The two cells are at the level the belt passes. Each is an anchor:
// - a building's item port of the own team, left or entered through its
//   face, an output at the start of the flow and an input at its end
//   (dragged the other way round, the belt flows back)
// - the top cell of an own support, which takes one run in and one out
// - the end of an own run, to go on in its direction: a gap closes again
// - a free cell, which gets a support
//
// In between, supports of the own team already on the line are used, the
// corner gets one, and more follow so that no two anchors are over 16 m
// apart. Those the plan adds stand evenly between the fixed ones, on the
// straight line from start to end, and rise where the ground is in the
// belt's way. A run needs at least a metre between its anchors and rises
// at most 1 m per 2 m.
//
// Buildings sink to the grid level below the ground (#58), so a port's belt
// may start up to half a metre under it. Supports the plan adds are tall
// enough to bring the belt out of the ground; between two of them it stays
// out, and next to an anchor that is fixed it may dip in by SUNK.
//
// The first check that fails decides: the path (build.short, build.long),
// the anchors (protected, build.anchor, build.taken), the end's reach, the
// levels (build.buried, build.steep), then piece by piece along the path
// its place (build.slope, build.bounds, build.blocked, build.occupied,
// build.player). Only the end needs to be within reach: the builder may
// have walked since the first click (#236).

import type { RunId } from "../catalog/buildings";
import {
  BUILDING_SHAPES,
  type BuildingId,
  type Face,
  faceNormal,
} from "../catalog/shapes";
import type { WorldObject } from "../gen/objects";
import { ONE, floorDiv } from "../math/fixed";
import { UNIT } from "../physics/world";
import type { ReasonCode } from "../protocol/codes";
import { boxWithinReach } from "../rules/reach";
import { type GridCell, type Rotation, placedPorts } from "./cells";
import {
  type Entity,
  type EntityConfig,
  type EntitySet,
  entityProblem,
} from "./entities";
import {
  BUILD_REACH,
  type PlacementCode,
  type PlacementContext,
  type PlacementWorld,
  boxObstacle,
  footprintBox,
  groundUnder,
  withinRadius,
} from "./placement";
import {
  type CellColumn,
  MAX_RUN_SPAN,
  headingRotation,
  isRunKind,
  oppositeFace,
  runColumns,
  runConfig,
  runEnds,
  runHeading,
} from "./runs";
import { SUPPORT_KIND, supportColumn } from "./supports";

export const MAX_DRAG = 128; // metres, _starting value_
const MAX_ROUNDS = 64; // of lifting supports over the ground
const SUNK = ONE / 2; // how far a belt from a fixed anchor may lie in the ground

export interface DragRequest {
  kind: RunId;
  from: GridCell;
  to: GridCell;
  first: "x" | "z"; // the axis followed before the corner
}

export interface DragContext extends PlacementContext {
  teamId: number; // the builder's: runs connect to its buildings only (#98)
}

export interface PlannedPiece {
  kind: BuildingId;
  cell: GridCell;
  rotation: Rotation;
  height: number;
  config: EntityConfig;
}

export type DragCode =
  | PlacementCode
  | Extract<
      ReasonCode,
      | "protected"
      | "build.anchor"
      | "build.taken"
      | "build.steep"
      | "build.short"
      | "build.long"
    >;

export type DragPlan =
  | {
      ok: true;
      pieces: PlannedPiece[]; // along the path from the first click
      collected: WorldObject[]; // loose stones and branches in the way
    }
  // the pieces as far as the plan got, for the ghost
  | { ok: false; code: DragCode; pieces: PlannedPiece[] };

const FACES: readonly Face[] = ["+z", "-x", "-z", "+x"];

const sameCell = (a: GridCell | null, b: GridCell): boolean =>
  a !== null && a.x === b.x && a.y === b.y && a.z === b.z;

function step(cell: GridCell, face: Face, by = 1): GridCell {
  const [nx, , nz] = faceNormal(face);
  return { x: cell.x + nx * by, y: cell.y, z: cell.z + nz * by };
}

// which way items pass an anchor, seen from the anchor: out of it into
// the run, or in from it; null for a support, which does both
type Flow = "out" | "in" | null;

export type Anchor =
  | { type: "free" }
  | { type: "support"; entity: Entity }
  | { type: "joint"; entity: Entity; flow: "out" | "in" }
  | { type: "refused"; code: "protected" | "build.anchor" };

function entityAt(entities: EntitySet, cell: GridCell): Entity | null {
  const entityId = entities.occupancy.at(cell.x, cell.y, cell.z);
  return entityId === null ? null : (entities.get(entityId) ?? null);
}

// is it a support whose top cell this is?
export function carriesAt(entity: Entity, cell: GridCell): boolean {
  return (
    BUILDING_SHAPES[entity.kind].carriesRun &&
    entity.cell.y + entity.height - 1 === cell.y
  );
}

// what a run that leaves or enters the cell through this face finds there
export function anchorAt(
  entities: EntitySet,
  cell: GridCell,
  face: Face,
  teamId: number,
): Anchor {
  const entity = entityAt(entities, cell);
  if (entity === null) return { type: "free" };
  if (entity.teamId !== teamId) return { type: "refused", code: "protected" };
  if (carriesAt(entity, cell)) return { type: "support", entity };
  if (isRunKind(entity.kind)) {
    const { start, end } = runEnds(entity);
    const heading = runHeading(entity.rotation);
    if (heading === face && sameCell(end, cell)) {
      return { type: "joint", entity, flow: "out" };
    }
    if (oppositeFace(heading) === face && sameCell(start, cell)) {
      return { type: "joint", entity, flow: "in" };
    }
  } else {
    for (const port of placedPorts(
      entity.kind,
      entity.cell,
      entity.rotation,
      entity.height,
    )) {
      if (
        port.spec.kind === "item" &&
        port.spec.flow !== "both" &&
        port.face === face &&
        sameCell(port.cell, cell)
      ) {
        return { type: "joint", entity, flow: port.spec.flow };
      }
    }
  }
  return { type: "refused", code: "build.anchor" };
}

// the runs a support's top cell has: one that arrives, one that leaves
export function supportUse(
  entities: EntitySet,
  top: GridCell,
): { arrives: boolean; leaves: boolean } {
  const use = { arrives: false, leaves: false };
  for (const face of FACES) {
    const cell = step(top, face);
    const run = entityAt(entities, cell);
    if (run === null || !isRunKind(run.kind)) continue;
    const { start, end } = runEnds(run);
    const heading = runHeading(run.rotation);
    if (heading === face && sameCell(start, cell)) use.leaves = true;
    if (heading === oppositeFace(face) && sameCell(end, cell)) {
      use.arrives = true;
    }
  }
  return use;
}

// a point of the path where the belt is held
interface Node {
  t: number; // metres from the start
  level: number;
  add: boolean; // the plan builds a support here
  lift: boolean; // its level may rise
}

interface Leg {
  heading: Face;
  length: number;
}

function legsOf(request: DragRequest): Leg[] {
  const dx = request.to.x - request.from.x;
  const dz = request.to.z - request.from.z;
  const x: Leg = { heading: dx > 0 ? "+x" : "-x", length: Math.abs(dx) };
  const z: Leg = { heading: dz > 0 ? "+z" : "-z", length: Math.abs(dz) };
  return (request.first === "x" ? [x, z] : [z, x]).filter(
    ({ length }) => length > 0,
  );
}

// the lowest level at which a belt through this column is out of the
// ground, whose highest corner counts: where its free ends are held
export function clearLevel(
  world: PlacementWorld,
  x: number,
  z: number,
): number {
  const ground = groundUnder(world, x, z, 1, 1);
  return ceilDiv(ground.max - ONE / 2, ONE);
}

function ceilDiv(a: number, b: number): number {
  return floorDiv(a + b - 1, b);
}

export function planDrag(request: DragRequest, context: DragContext): DragPlan {
  const { from, to, kind } = request;
  const { world, entities, teamId } = context;
  const pieces: PlannedPiece[] = [];
  const refuse = (code: DragCode): DragPlan => ({ ok: false, code, pieces });

  // the path
  const legs = legsOf(request);
  const total = legs.reduce((sum, { length }) => sum + length, 0);
  if (total === 0) return refuse("build.short");
  if (total > MAX_DRAG) return refuse("build.long");
  const corner = legs.length === 2 ? legs[0].length : null;
  const legAt = (t: number): Leg =>
    corner !== null && t >= corner ? legs[1] : legs[0];
  // the cell at t metres, at a level
  const cellAt = (t: number, level: number): GridCell => {
    const first = Math.min(t, corner ?? t);
    const turned = step(from, legs[0].heading, first);
    const cell = first < t ? step(turned, legs[1].heading, t - first) : turned;
    return { ...cell, y: level };
  };

  // the anchors at both ends, and with them the direction of flow
  const last = legs[legs.length - 1];
  const start = anchorAt(entities, from, legs[0].heading, teamId);
  const end = anchorAt(entities, to, oppositeFace(last.heading), teamId);
  if (start.type === "refused") return refuse(start.code);
  if (end.type === "refused") return refuse(end.code);
  const startFlow: Flow = start.type === "joint" ? start.flow : null;
  const endFlow: Flow = end.type === "joint" ? end.flow : null;
  const back = startFlow === "in" || endFlow === "out";
  if (back && (startFlow === "out" || endFlow === "in")) {
    return refuse("build.anchor");
  }
  if (start.type === "support") {
    const use = supportUse(entities, from);
    if (back ? use.arrives : use.leaves) return refuse("build.taken");
  }
  if (end.type === "support") {
    const use = supportUse(entities, to);
    if (back ? use.leaves : use.arrives) return refuse("build.taken");
  }

  // the end within reach
  const toBox = footprintBox(SUPPORT_KIND, to, 0, 1);
  if (!boxWithinReach(context.eye, toBox, context.reach ?? BUILD_REACH)) {
    return refuse("build.reach");
  }

  // the points that hold the belt: both ends, the corner, supports that
  // stand on the line, and new ones where two are too far apart
  const rise = to.y - from.y;
  const levelAt = (t: number) =>
    from.y + floorDiv(2 * rise * t + total, 2 * total);
  const fixed: Node[] = [
    { t: 0, level: from.y, add: start.type === "free", lift: false },
  ];
  for (let t = 1; t < total; t++) {
    const level = levelAt(t);
    if (t !== corner && (rise * t) % total !== 0) continue;
    const cell = cellAt(t, level);
    const standing = entityAt(entities, cell);
    if (
      standing !== null &&
      standing.teamId === teamId &&
      carriesAt(standing, cell)
    ) {
      const use = supportUse(entities, cell);
      if (use.arrives || use.leaves) return refuse("build.taken");
      fixed.push({ t, level, add: false, lift: false });
    } else if (t === corner) {
      fixed.push({ t, level, add: true, lift: true });
    }
  }
  fixed.push({ t: total, level: to.y, add: end.type === "free", lift: false });
  const nodes: Node[] = [fixed[0]];
  for (let i = 1; i < fixed.length; i++) {
    const a = fixed[i - 1];
    const b = fixed[i];
    const span = b.t - a.t;
    if (span < 2) return refuse("build.short");
    const parts = Math.ceil(span / MAX_RUN_SPAN);
    for (let part = 1; part < parts; part++) {
      const t = a.t + Math.round((span * part) / parts);
      nodes.push({ t, level: levelAt(t), add: true, lift: true });
    }
    nodes.push(b);
  }

  // the ground on the belt's middle line at each edge between two cells
  const groundAt = (t: number): number => {
    const { heading } = legAt(t);
    const [nx, , nz] = faceNormal(heading);
    const { x, z } = cellAt(t, 0);
    const ex = x + (nx > 0 ? 1 : 0);
    const ez = z + (nz > 0 ? 1 : 0);
    const a = world.surfaceHeightQ(ex, ez);
    const b = world.surfaceHeightQ(
      ex + (nx === 0 ? 1 : 0),
      ez + (nz === 0 ? 1 : 0),
    );
    return floorDiv(a + b, 2);
  };
  const edges = Array.from({ length: total }, (_, t) => groundAt(t));
  const surfaceOf = (node: Node) => node.level * ONE + ONE / 2;
  // how far the ground stands above the belt from a to b at most, less what
  // it may, in whole metres
  const lack = (a: Node, b: Node, sunk: number): number => {
    const length = b.t - a.t - 1;
    let most = 0;
    for (let i = 0; i <= length; i++) {
      const surface =
        surfaceOf(a) + floorDiv((b.level - a.level) * ONE * i, length);
      most = Math.max(most, edges[a.t + i] - sunk - surface);
    }
    return ceilDiv(most, ONE);
  };
  // the level the far end needs for the belt from a fixed anchor to clear
  // the ground, or null if it is in the way at the anchor itself
  const levelFrom = (anchor: Node, far: Node): number | null => {
    const length = Math.abs(far.t - anchor.t) - 1;
    const first = Math.min(anchor.t, far.t);
    const surface = surfaceOf(anchor);
    let level = far.level;
    for (let i = 0; i <= length; i++) {
      // negative where the belt may fall below its anchor
      const missing = edges[first + i] - SUNK - surface;
      const away = anchor.t < far.t ? i : length - i;
      if (away === 0) {
        if (missing > 0) return null;
        continue;
      }
      const needed = surface + ceilDiv(missing * length, away);
      level = Math.max(level, ceilDiv(needed - ONE / 2, ONE));
    }
    return level;
  };
  for (const node of nodes) {
    if (!node.lift) continue;
    const { x, z } = cellAt(node.t, 0);
    node.level = Math.max(node.level, clearLevel(world, x, z));
  }
  let refused: DragCode | null = null;
  for (let round = 0, lifted = true; lifted && refused === null; round++) {
    lifted = false;
    if (round === MAX_ROUNDS) refused = "build.steep";
    for (let i = 1; i < nodes.length && refused === null; i++) {
      const [a, b] = [nodes[i - 1], nodes[i]];
      const missing = lack(a, b, a.lift && b.lift ? 0 : SUNK);
      if (missing > 0 && a.lift && b.lift) {
        a.level += missing;
        b.level += missing;
        lifted = true;
      } else if (missing > 0) {
        const [anchor, far] = a.lift ? [b, a] : [a, b];
        const level = far.lift ? levelFrom(anchor, far) : null;
        if (level === null) refused = "build.buried";
        else far.level = level;
        lifted = true;
      }
      const over = Math.abs(b.level - a.level) - floorDiv(b.t - a.t - 1, 2);
      if (over > 0) {
        const low = a.level < b.level ? a : b;
        if (!low.lift) refused ??= "build.steep";
        else low.level += over;
        lifted = true;
      }
    }
  }

  // the pieces, along the path
  const addSupports = (node: Node): void => {
    if (!node.add) return;
    const { x, z } = cellAt(node.t, 0);
    const column = supportColumn(context, x, z, node.level);
    if (!column.ok) {
      refused ??= column.code;
      return;
    }
    for (const { cell, height } of column.pieces) {
      pieces.push({
        kind: SUPPORT_KIND,
        cell,
        rotation: 0,
        height,
        config: {},
      });
    }
  };
  addSupports(nodes[0]);
  for (let i = 1; i < nodes.length; i++) {
    const [a, b] = [nodes[i - 1], nodes[i]];
    const length = b.t - a.t - 1;
    const climb = b.level - a.level;
    if (2 * Math.abs(climb) <= length) {
      const near = cellAt(a.t + 1, 0);
      const far = cellAt(b.t - 1, 0);
      const { heading } = legAt(a.t);
      pieces.push({
        kind,
        cell: {
          x: Math.min(near.x, far.x),
          y: Math.min(a.level, b.level),
          z: Math.min(near.z, far.z),
        },
        rotation: headingRotation(back ? oppositeFace(heading) : heading),
        height: 1,
        config: runConfig({
          length,
          rise: back ? 0 - climb : climb,
          from: 0,
          to: length,
        }),
      });
    }
    addSupports(b);
  }
  if (refused !== null) return refuse(refused);

  // each piece's place
  const collected = new Map<string, WorldObject>();
  for (const piece of pieces) {
    const code = pieceRefusal(piece, context, collected);
    if (code !== null) return refuse(code);
  }
  return { ok: true, pieces, collected: [...collected.values()] };
}

function columnsOf(piece: PlannedPiece): CellColumn[] {
  if (isRunKind(piece.kind)) return runColumns(piece);
  const { x, y, z } = piece.cell;
  return [{ x, z, minY: y, maxY: y + piece.height }];
}

// what stands where the piece goes, or null; adds the loose stones and
// branches there to collected
function pieceRefusal(
  piece: PlannedPiece,
  context: DragContext,
  collected: Map<string, WorldObject>,
): DragCode | null {
  const { world, entities, bodies } = context;
  // id 0 is no entity's, so every one that stands there blocks
  const candidate: Entity = { ...piece, entityId: 0, teamId: context.teamId };
  if (entityProblem({ ...candidate, entityId: 1 }) !== null) {
    return "build.bounds";
  }
  const boxes = columnsOf(piece).map(({ x, z, minY, maxY }) => ({
    minX: x * UNIT,
    minY: minY * UNIT,
    minZ: z * UNIT,
    maxX: (x + 1) * UNIT,
    maxY: maxY * UNIT,
    maxZ: (z + 1) * UNIT,
  }));
  for (const box of boxes) {
    if (!withinRadius(world.radius, box.minX / UNIT, box.minZ / UNIT, 1, 1)) {
      return "build.bounds";
    }
  }
  const obstacle = boxObstacle(
    boxes,
    world,
    entities,
    bodies,
    () => entities.blocking(candidate) !== null,
  );
  if (!obstacle.ok) return obstacle.code;
  for (const o of obstacle.collected) collected.set(o.id, o);
  return null;
}
