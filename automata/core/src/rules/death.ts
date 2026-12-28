// What death leaves behind (Stage 3 Task 8, #146): with the world setting
// "death crate" the hotbar and the worn suit stay with the player, and the
// other 32 slots go into a crate on the ground where they died. Nothing is
// destroyed: where no crate can stand, the player keeps everything.

import type { GridCell } from "../grid/cells";
import { HOTBAR_SLOTS, type Inventory, type Stack } from "../items/inventory";
import { STEP } from "../physics/movement";
import { UNIT } from "../physics/world";
import { type DropContext, freeSpot } from "./piles";

// a player may die in the air, in a hazard zone's shaft: the crate falls
const CRATE_FALL = 64 * UNIT;

// where the crate stands: the cell at the feet or the next free one around
// it, and how far above the cell's bottom the ground lies
export function planDeathCrate(
  context: Omit<DropContext, "slotsOf">,
): { cell: GridCell; rise: number } | null {
  const { physics, feet } = context;
  const y = physics.groundBelow(feet.x, feet.y, feet.z, STEP, CRATE_FALL);
  if (y === null) return null;
  return freeSpot({ ...context, feet: { ...feet, y } });
}

// takes the stacks beyond the hotbar out of the inventory
export function takeCarried(inventory: Inventory): Stack[] {
  const carried: Stack[] = [];
  inventory.slots.forEach((stack, slot) => {
    if (slot < HOTBAR_SLOTS || stack === null) return;
    carried.push(stack);
    inventory.slots[slot] = null;
  });
  return carried;
}
