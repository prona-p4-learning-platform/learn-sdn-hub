// Planting a sapling (Stage 3 Task 6; #41): one verdict for the client's
// hint and the server, as placement's (grid/placement.ts). The checks, in
// order; the first that fails decides:
//
// 1. build.bounds: within the world's radius.
// 2. plant.ground: not under water.
// 3. build.slope: the ground varies by at most 1 m, as for a building.
// 4. build.bounds: below the build ceiling.
// 5. build.reach: within the interaction reach (5 m).
// 6. build.blocked: no tree or formation in its cell; loose stones and
//    branches are collected (#99).
// 7. plant.ground: no foundation or ramp there: natural ground only.
// 8. build.occupied: nothing else in the 4 m its trunk will take.
//
// Nobody is in the way: a sapling does not block, and it waits to grow
// until no one stands in its trunk (the server's WorldRuntime).

import type { WorldObject } from "../gen/objects";
import type { GridCell } from "../grid/cells";
import { GRID_MAX_Y } from "../grid/cells";
import { type EntitySet, MAX_RISE } from "../grid/entities";
import {
  GROUND_VARIATION,
  type PlacementWorld,
  boxObstacle,
  footprintBox,
  groundLevel,
  groundUnder,
  withinRadius,
} from "../grid/placement";
import { BUILDING_SHAPES } from "../catalog/shapes";
import { ONE, floorDiv } from "../math/fixed";
import { UNIT } from "../physics/world";
import type { ReasonCode } from "../protocol/codes";
import { SEA_LEVEL } from "../terrain/water";
import { INTERACT_REACH, type Point, boxWithinReach } from "./reach";
import { PLANT_KIND } from "./saplings";

export type PlantCode = Extract<
  ReasonCode,
  | "build.bounds"
  | "build.slope"
  | "build.reach"
  | "build.blocked"
  | "build.occupied"
  | "plant.ground"
>;

export type PlantVerdict =
  | {
      ok: true;
      cell: GridCell;
      rise: number; // the ground above the cell's bottom, 1/256 m
      collected: WorldObject[];
    }
  | { ok: false; code: PlantCode };

export interface PlantContext {
  world: PlacementWorld;
  entities: EntitySet;
  eye: Point;
  reach?: number; // INTERACT_REACH if left out
}

// may a sapling be planted in the column (x, z), and where does it stand?
export function plantVerdict(
  x: number,
  z: number,
  { world, entities, eye, reach = INTERACT_REACH }: PlantContext,
): PlantVerdict {
  const refuse = (code: PlantCode): PlantVerdict => ({ ok: false, code });
  if (!withinRadius(world.radius, x, z, 1, 1)) return refuse("build.bounds");

  const ground = groundUnder(world, x, z, 1, 1);
  if (ground.min < SEA_LEVEL * ONE) return refuse("plant.ground");
  if (ground.max - ground.min > GROUND_VARIATION) return refuse("build.slope");
  const cell = { x, y: groundLevel(ground.min), z };
  const height = BUILDING_SHAPES[PLANT_KIND].size[2];
  if (cell.y + height > GRID_MAX_Y) return refuse("build.bounds");
  const middle = floorDiv(ground.min + ground.max, 2);
  const rise = Math.min(MAX_RISE, floorDiv(middle - cell.y * ONE, ONE / UNIT));

  const box = footprintBox(PLANT_KIND, cell, 0);
  const foot = { ...box, maxY: box.minY + UNIT };
  if (!boxWithinReach(eye, foot, reach)) return refuse("build.reach");

  const obstacle = boxObstacle([box], world, entities, [], () => false);
  if (!obstacle.ok) return refuse("build.blocked");
  for (let y = cell.y; y < cell.y + height; y++) {
    const found = entities.occupancy.at(x, y, z);
    if (found === null) continue;
    const kind = entities.get(found)?.kind;
    return refuse(
      kind === "foundation" || kind === "ramp"
        ? "plant.ground"
        : "build.occupied",
    );
  }
  return { ok: true, cell, rise, collected: obstacle.collected };
}
