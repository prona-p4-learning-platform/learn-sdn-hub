import {
  DEPOSIT_TARGET,
  type GatherPlan,
  type GatherTarget,
  INTERACT_REACH,
  type Inventory,
  type ItemAmount,
  type Point,
  REGION_SIZE,
  type Terrain,
  UNIT,
  addItems,
  cloneInventory,
  depositTarget,
  objectTarget,
  parseTargetId,
  regionWithin,
  withinReach,
} from "@learn-sdn-hub/automata-core";

import type { Entities } from "./Entities";

// The server's side of gathering (Stage 3 Task 3): finding the object or
// deposit a request names, checking reach, and the progress of a player
// holding the button. Core decides what a target gives and how long it
// takes (rules/gathering.ts); WorldRuntime runs the progress every tick.

// the server checks reach with a metre to spare: the pose it holds lags
// the client's by a move or two (2026-12-18 Task 3 entry)
export const SERVER_REACH = INTERACT_REACH + UNIT;

// a player holding the button on a target
export interface Gathering {
  id: string; // the target's id
  target: GatherTarget;
  plan: GatherPlan;
  stepStartedAt: number; // ms, when the current step began
}

export type FindCode = "gather.notFound" | "gather.reach";

// the object or deposit an id names, if it still stands and the eyes
// reach it. A region far from the player is refused before anything is
// generated for it.
export function findTarget(
  terrain: Terrain,
  entities: Entities,
  id: string,
  eye: Point,
): GatherTarget | FindCode {
  const parts = parseTargetId(id);
  if (parts === null) return "gather.notFound";
  // objects lie in their region, wall formations up to a region beyond
  if (
    !regionWithin(
      parts.rx,
      parts.rz,
      eye.x / UNIT,
      eye.z / UNIT,
      SERVER_REACH / UNIT + REGION_SIZE,
    )
  ) {
    return "gather.reach";
  }
  let target: GatherTarget | null = null;
  if (parts.kind === DEPOSIT_TARGET) {
    const deposit = terrain
      .depositsIn(parts.rx, parts.rz)
      .find((d) => d.id === id);
    if (deposit) target = { kind: "deposit", deposit };
  } else {
    const object = terrain
      .objectsIn(parts.rx, parts.rz)
      .find((o) => o.id === id);
    if (object && !entities.set.isHarvested(id)) {
      target = { kind: "object", object };
    }
  }
  if (target === null) return "gather.notFound";
  const shape =
    target.kind === "deposit"
      ? depositTarget(target.deposit)
      : objectTarget(target.object);
  return withinReach(eye, shape, SERVER_REACH) ? target : "gather.reach";
}

// does every amount fit into the inventory?
export function fits(
  inventory: Inventory,
  amounts: readonly ItemAmount[],
): boolean {
  const copy = cloneInventory(inventory);
  return amounts.every(({ item, count }) => addItems(copy, item, count) === 0);
}

// the steps a target still holds: a felled tree one, a formation what is
// left of it, a deposit no end (null)
export function remainingSteps(
  gathering: Pick<Gathering, "id" | "plan">,
  entities: Entities,
): number | null {
  const { total } = gathering.plan;
  if (total === null) return null;
  if (entities.set.isHarvested(gathering.id)) return 0;
  return Math.max(0, total - entities.minedOf(gathering.id));
}
