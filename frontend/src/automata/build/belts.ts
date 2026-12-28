// Belts in the build mode (Stage 3 Task 5; #236-#238): the first click
// picks where a belt starts, the second where it ends, and core's planDrag,
// the one the server runs, says which runs and supports that makes. The
// crosshair picks a building's nearest item port, a support's head, the end
// of a belt, or a free spot, on the ground or on a building, where a
// support will stand; the wheel raises such a free end.

import {
  BUILDING_SHAPES,
  type DragCode,
  type DragRequest,
  type EntitySet,
  type GridCell,
  type ItemAmount,
  type PlacedPort,
  type RunId,
  type WorldObject,
  carriesAt,
  clearLevel,
  dragCost,
  faceNormal,
  headingRotation,
  isRunKind,
  oppositeFace,
  placedPorts,
  planDrag,
  runEnds,
  runMetres,
  runShape,
  supportColumn,
  supportUse,
} from "@learn-sdn-hub/automata-core";

import { type AimHit, aimHit } from "./aim";
import type { BuildInput, GhostPiece } from "./BuildMode";

export interface BeltAim {
  cell: GridCell; // at the level the belt passes
  port: PlacedPort | null; // the port it belongs to
}

// the nearest item port to a point, or null if the building has none
function nearestPort(hit: AimHit): PlacedPort | null {
  if (hit.building === null) return null;
  const { kind, cell, rotation, height } = hit.building.entity;
  let best: PlacedPort | null = null;
  let bestDistance = Infinity;
  for (const port of placedPorts(kind, cell, rotation, height)) {
    if (port.spec.kind !== "item") continue;
    const [x, y, z] = port.anchor;
    const distance = Math.hypot(x - hit.x, y - hit.y, z - hit.z);
    if (distance < bestDistance) {
      best = port;
      bestDistance = distance;
    }
  }
  return best;
}

// where a belt would start or end under the crosshair; raised is how many
// metres above the lowest a free end is held
export function beltAim(input: BuildInput, raised: number): BeltAim | null {
  const { world, entities } = input;
  const hit = aimHit(input.eye, input.dir, world, entities);
  if (hit === null) return null;
  const x = Math.floor(hit.x);
  const z = Math.floor(hit.z);
  if (hit.building !== null) {
    const { entity, metre, onTop } = hit.building;
    if (BUILDING_SHAPES[entity.kind].carriesRun) {
      const { cell, height } = entity;
      return { cell: { ...cell, y: cell.y + height - 1 }, port: null };
    }
    if (isRunKind(entity.kind)) {
      // the nearer end: a belt connects nowhere else
      const { start, end } = runEnds(entity);
      const shape = runShape(entity.config);
      const nearStart =
        shape !== null &&
        (metre ?? 0) - shape.from < shape.to - 1 - (metre ?? 0);
      const cell = (nearStart ? start : end) ?? start ?? end;
      return cell === null ? null : { cell, port: null };
    }
    const port = nearestPort(hit);
    if (port !== null) return { cell: port.cell, port };
    if (onTop) {
      const y = entity.cell.y + entity.height + raised;
      return { cell: { x, y, z }, port: null };
    }
  }
  return { cell: { x, y: clearLevel(world, x, z) + raised, z }, port: null };
}

export interface BeltGhost {
  stage: "start" | "end";
  cell: GridCell;
  code: DragCode | "ok";
  pieces: GhostPiece[];
  cost: ItemAmount[];
  metres: number; // of belt
  collected: WorldObject[];
  drag: DragRequest | null; // what the second click sends
}

// may a belt start here? The second click decides about the rest.
function startOf(
  aim: BeltAim,
  kind: RunId,
  input: BuildInput,
): Pick<BeltGhost, "code" | "pieces"> {
  const { entities, teamId } = input;
  const { cell, port } = aim;
  const entityId = entities.occupancy.at(cell.x, cell.y, cell.z);
  const entity = entityId === null ? undefined : entities.get(entityId);
  if (entity === undefined) {
    const column = supportColumn(input, cell.x, cell.z, cell.y);
    return column.ok
      ? {
          code: "ok",
          pieces: column.pieces.map((piece) => ({
            kind: "woodenSupport",
            rotation: 0,
            config: {},
            ...piece,
          })),
        }
      : { code: column.code, pieces: [] };
  }
  if (entity.teamId !== teamId) return { code: "protected", pieces: [] };
  // a port shows as a metre of belt in front of it, a support or a belt
  // that is there already as itself
  if (port !== null) {
    return { code: "ok", pieces: portMarker(port, kind, entities) };
  }
  const { arrives, leaves } = carriesAt(entity, cell)
    ? supportUse(entities, cell)
    : { arrives: false, leaves: false };
  const { cell: stands, rotation, height, config } = entity;
  return {
    code: arrives && leaves ? "build.taken" : "ok",
    pieces: [{ kind: entity.kind, cell: stands, rotation, height, config }],
  };
}

function portMarker(
  port: PlacedPort,
  kind: RunId,
  entities: EntitySet,
): GhostPiece[] {
  const [nx, , nz] = faceNormal(port.face);
  const cell = { x: port.cell.x + nx, y: port.cell.y, z: port.cell.z + nz };
  if (entities.occupancy.at(cell.x, cell.y, cell.z) !== null) return [];
  const heading = port.spec.flow === "in" ? oppositeFace(port.face) : port.face;
  return [
    {
      kind,
      cell,
      rotation: headingRotation(heading),
      height: 1,
      config: { length: 1, rise: 0 },
    },
  ];
}

// the ghost before the first click (start null) or after it
export function beltGhost(
  kind: RunId,
  start: GridCell | null,
  first: "x" | "z",
  raised: number,
  input: BuildInput,
  context: Omit<Parameters<typeof planDrag>[1], "teamId">,
): BeltGhost | null {
  const aim = beltAim(input, raised);
  if (aim === null) return null;
  if (start === null) {
    return {
      stage: "start",
      cell: aim.cell,
      ...startOf(aim, kind, input),
      cost: [],
      metres: 0,
      collected: [],
      drag: null,
    };
  }
  const drag: DragRequest = { kind, from: start, to: aim.cell, first };
  const plan = planDrag(drag, { ...context, teamId: input.teamId });
  return {
    stage: "end",
    cell: aim.cell,
    code: plan.ok ? "ok" : plan.code,
    pieces: plan.pieces,
    cost: dragCost(plan.pieces),
    metres: plan.pieces.reduce(
      (sum, piece) => sum + (isRunKind(piece.kind) ? runMetres(piece) : 0),
      0,
    ),
    collected: plan.ok ? plan.collected : [],
    drag,
  };
}
