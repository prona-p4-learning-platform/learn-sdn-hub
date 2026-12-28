// Where dropped items go (Stage 3 Task 6; #140, #148, #240): into a ground
// pile at the player's feet. A pile takes one 1 m cell and holds up to 40
// stacks; what does not fit goes into the next free cell, on the same
// ground or a step up or down, where a player can stand. A cell taken by a
// building, a belt under the player's feet for example, is passed over.
// From more than 3 m above the ground nothing is dropped, so no item ends
// up out of reach.

import type { ItemAmount } from "../catalog/items";
import type { GridCell } from "../grid/cells";
import type { EntitySet } from "../grid/entities";
import { addToSlots } from "../items/inventory";
import { floorDiv } from "../math/fixed";
import { HEIGHT, STEP, bodyBlocked } from "../physics/movement";
import { type PhysicsWorld, UNIT } from "../physics/world";
import type { ReasonCode } from "../protocol/codes";
import {
  type Slots,
  PILE_KIND,
  cloneSlots,
  emptySlots,
  isPile,
} from "./containers";
import type { Point } from "./reach";

const DROP_FALL = 3 * UNIT; // the deepest a dropped item falls
const SPREAD = 3; // cells around the player's own that are tried

export interface DropContext {
  physics: PhysicsWorld;
  entities: EntitySet;
  feet: Point; // 1/256 m
  slotsOf: (entityId: number) => Slots | null; // a pile's
}

export type DropPlan =
  | {
      ok: true;
      into: { entityId: number; slots: Slots }[]; // piles that stand, after
      start: { cell: GridCell; rise: number; slots: Slots }[]; // new ones
    }
  | { ok: false; code: Extract<ReasonCode, "container.noRoom"> };

// the columns around the player's own, nearest first
const COLUMNS: readonly (readonly [dx: number, dz: number])[] = (() => {
  const columns: [number, number][] = [];
  for (let dx = -SPREAD; dx <= SPREAD; dx++) {
    for (let dz = -SPREAD; dz <= SPREAD; dz++) columns.push([dx, dz]);
  }
  const far = ([dx, dz]: [number, number]) => dx * dx + dz * dz;
  return columns.sort((a, b) => far(a) - far(b) || a[0] - b[0] || a[1] - b[1]);
})();

// the cell on the ground of a column and how far above its bottom the
// ground lies, or null where nothing can lie
function spotIn(
  { physics, feet }: Omit<DropContext, "slotsOf">,
  dx: number,
  dz: number,
): { cell: GridCell; rise: number } | null {
  const own = dx === 0 && dz === 0;
  const x = floorDiv(feet.x, UNIT) + dx;
  const z = floorDiv(feet.z, UNIT) + dz;
  // under the feet, or in the middle of another cell
  const px = own ? feet.x : x * UNIT + UNIT / 2;
  const pz = own ? feet.z : z * UNIT + UNIT / 2;
  const ground = physics.groundBelow(px, feet.y, pz, STEP, DROP_FALL);
  if (ground === null) return null;
  if (!own && bodyBlocked(physics, px, ground, pz, HEIGHT)) return null;
  const y = floorDiv(ground, UNIT);
  return { cell: { x, y, z }, rise: ground - y * UNIT };
}

// the nearest cell that takes a container of its own (a death crate,
// rules/death.ts), or null
export function freeSpot(
  context: Omit<DropContext, "slotsOf">,
): { cell: GridCell; rise: number } | null {
  for (const [dx, dz] of COLUMNS) {
    const spot = spotIn(context, dx, dz);
    if (spot === null) continue;
    const { x, y, z } = spot.cell;
    if (context.entities.occupancy.at(x, y, z) === null) return spot;
  }
  return null;
}

// where all of the items go, or a refusal if they find no room
export function planDrop(
  items: readonly ItemAmount[],
  context: DropContext,
): DropPlan {
  let rest = items.filter(({ count }) => count > 0);
  const into: { entityId: number; slots: Slots }[] = [];
  const start: { cell: GridCell; rise: number; slots: Slots }[] = [];
  const fill = (slots: Slots): boolean => {
    const left = rest
      .map(({ item, count }) => ({
        item,
        count: addToSlots(slots, item, count),
      }))
      .filter(({ count }) => count > 0);
    const moved = total(left) < total(rest);
    rest = left;
    return moved;
  };
  for (const [dx, dz] of COLUMNS) {
    if (rest.length === 0) break;
    const spot = spotIn(context, dx, dz);
    if (spot === null) continue;
    const { x, y, z } = spot.cell;
    const found = context.entities.occupancy.at(x, y, z);
    if (found === null) {
      const slots = emptySlots(PILE_KIND);
      fill(slots);
      start.push({ ...spot, slots });
      continue;
    }
    const entity = context.entities.get(found);
    const held = entity && isPile(entity) ? context.slotsOf(found) : null;
    if (held === null) continue;
    const slots = cloneSlots(held);
    if (fill(slots)) into.push({ entityId: found, slots });
  }
  return rest.length === 0
    ? { ok: true, into, start }
    : { ok: false, code: "container.noRoom" };
}

function total(items: readonly ItemAmount[]): number {
  return items.reduce((sum, { count }) => sum + count, 0);
}
