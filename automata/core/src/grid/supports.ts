// Supports (Stage 3 Task 5; #53, #55, #60, #216): a support is 1-8 m tall
// and carries a run through its top cell. A column of them puts a belt at
// a level: on the ground or on the building below, stacked where one is
// not tall enough. Belts carry nothing.

import type { GridCell } from "./cells";
import { ONE } from "../math/fixed";
import type { EntitySet } from "./entities";
import {
  GROUND_VARIATION,
  type PlacementWorld,
  groundLevel,
  groundUnder,
} from "./placement";
import { isRunKind } from "./runs";

export const SUPPORT_KIND = "woodenSupport"; // the one of tiers 0-1
export const MAX_SUPPORT_HEIGHT = 8; // #60

export interface SupportPiece {
  cell: GridCell;
  height: number;
}

export type SupportColumn =
  | { ok: true; pieces: SupportPiece[] } // from the bottom up
  | { ok: false; code: "build.occupied" | "build.slope" | "build.buried" };

// the supports that carry a belt through the cell (x, level, z)
export function supportColumn(
  context: { world: PlacementWorld; entities: EntitySet },
  x: number,
  z: number,
  level: number,
): SupportColumn {
  const { world, entities } = context;
  const ground = groundUnder(world, x, z, 1, 1);
  let base = groundLevel(ground.min);
  let onBuilding = false;
  for (let y = level; y >= base; y--) {
    const entityId = entities.occupancy.at(x, y, z);
    if (entityId === null) continue;
    const below = entities.get(entityId);
    if (y === level || below === undefined || isRunKind(below.kind)) {
      return { ok: false, code: "build.occupied" };
    }
    base = y + 1;
    onBuilding = true;
    break;
  }
  if (!onBuilding && ground.max - ground.min > GROUND_VARIATION) {
    return { ok: false, code: "build.slope" };
  }
  // completely in the ground, or below the lowest point of it
  if (level < base || (level + 1) * ONE <= ground.min) {
    return { ok: false, code: "build.buried" };
  }
  const pieces: SupportPiece[] = [];
  for (let y = base; y <= level; y += MAX_SUPPORT_HEIGHT) {
    pieces.push({
      cell: { x, y, z },
      height: Math.min(MAX_SUPPORT_HEIGHT, level + 1 - y),
    });
  }
  return { ok: true, pieces };
}
