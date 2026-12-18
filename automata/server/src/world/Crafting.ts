import {
  type CraftCode,
  type CraftRequest,
  type EntitySet,
  type Point,
  type TeamUnlocks,
  craft,
  recipeUnlocked,
  workbenchInReach,
} from "@learn-sdn-hub/automata-core";

import type { HeldInventory } from "./Inventories";
import { SERVER_REACH } from "./Gathering";

// Crafting on the server (Stage 3 Task 3): core's rules (rules/crafting.ts)
// with what only the server knows, the team's unlocks and the workbenches
// near where it has the player (#110: a workbench of the team in reach,
// with the reach's slack of Gathering.ts).

export function applyCraft(
  held: HeldInventory,
  request: CraftRequest,
  unlocks: TeamUnlocks,
  entities: EntitySet,
  teamId: number,
  eye: Point,
): CraftCode {
  return craft(held.inventory, request.recipe, request.count, {
    unlocked: recipeUnlocked(request.recipe, unlocks),
    atWorkbench: workbenchInReach(entities, teamId, eye, SERVER_REACH),
  });
}
