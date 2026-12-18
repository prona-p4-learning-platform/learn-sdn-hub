// Building limits (Stage 3 Task 4; #87, #139, #167): per player, per team
// and per world, counted per entity (a run, from Task 5 on, is one; a
// dismantle crate is one, as piles are, #140). The world owner changes
// them within the server's caps; a lower limit refuses new buildings and
// removes nothing.

import type { BuildingLimits } from "../protocol/control";
import type { ReasonCode } from "../protocol/codes";

export interface BuildingCounts {
  player: number; // the entities the player built
  team: number; // the entities of the player's team
  world: number;
}

export type LimitCode = Extract<
  ReasonCode,
  "limit.player" | "limit.team" | "limit.world"
>;

// why one more entity is refused, or null
export function limitRefusal(
  counts: BuildingCounts,
  limits: Required<BuildingLimits>,
): LimitCode | null {
  if (counts.player >= limits.perPlayer) return "limit.player";
  if (counts.team >= limits.perTeam) return "limit.team";
  if (counts.world >= limits.perWorld) return "limit.world";
  return null;
}
