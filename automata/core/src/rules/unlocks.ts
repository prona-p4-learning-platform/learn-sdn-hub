// Unlocks (Stage 3 Task 3; #18, #64, #74, #141; spec section 14): per
// team. Tiers 0 and 1 are open from the start; completing engine phase N
// opens tier N + 1 (Stage 4). Within the team's tiers, hand recipes are
// available at once and the others once the team has obtained every input,
// that is once a member held one (#74). Items above the team's tier can be
// held and passed on, but work at most at the team's tier (#141).

import { ITEMS, type ItemId } from "../catalog/items";
import { RECIPES, type RecipeId } from "../catalog/recipes";
import { PICKAXE_LEVELS } from "../catalog/tiers";

// tiers 0 and 1 need no phase (#64)
export const OPEN_TIER = 1;

// a team's highest open tier after its completed engine phases
export function teamTier(phasesCompleted = 0): number {
  return OPEN_TIER + phasesCompleted;
}

// how many phases count towards the tier: those up to the first missing
// one. A player who leaves a team may bring a later phase than their solo
// team's next one (#81); it counts once the phases before it are complete.
export function completedInOrder(phases: readonly number[]): number {
  let count = 0;
  while (phases.includes(count + 1)) count++;
  return count;
}

// what a team has unlocked: its tier and the items it obtained, by
// catalogue id (ids a later catalogue knows may be among them)
export interface TeamUnlocks {
  tier: number;
  obtained: ReadonlySet<string>;
}

// what keeps a recipe locked: the tier it waits for (null if open) and the
// inputs the team has not obtained yet, in recipe order
export function recipeLocks(
  recipe: RecipeId,
  unlocks: TeamUnlocks,
): { tier: number | null; items: ItemId[] } {
  const spec = RECIPES[recipe];
  const tier = spec.tier > unlocks.tier ? spec.tier : null;
  const items =
    spec.station === "hand"
      ? []
      : spec.inputs
          .map((input) => input.item)
          .filter((item) => !unlocks.obtained.has(item));
  return { tier, items };
}

export function recipeUnlocked(
  recipe: RecipeId,
  unlocks: TeamUnlocks,
): boolean {
  const locks = recipeLocks(recipe, unlocks);
  return locks.tier === null && locks.items.length === 0;
}

// the level a pickaxe mines at for a team of this tier (#141): its own if
// its tier is open, else that of the team's best pickaxe below it;
// undefined for an item that is no pickaxe, or if the team has none
export function pickaxeLevelAt(item: ItemId, tier: number): number | undefined {
  const level = PICKAXE_LEVELS[item];
  if (level === undefined) return undefined;
  if (ITEMS[item].tier <= tier) return level;
  let best: number | undefined;
  for (const [other, otherLevel] of Object.entries(PICKAXE_LEVELS)) {
    if (otherLevel === undefined || otherLevel > level) continue;
    if (ITEMS[other as ItemId].tier > tier) continue;
    if (best === undefined || otherLevel > best) best = otherLevel;
  }
  return best;
}
