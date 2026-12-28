// Protection (Stage 3 Task 4; #24, #72, #98, #133): there are no claims,
// but what a team builds only that team removes or configures; the world
// owner has full rights on every building (#24). A public container (#133,
// Task 6) is opened by everyone, but configured and removed only by its
// team and the world owner, so these rules do not look at its setting.
// Platform admins have no rights in a world from being admins; the
// development Build ops (#227) are theirs. Everything a banned player built
// for their solo team is removed from the member list (#82, #245).

import type { Entity } from "../grid/entities";

export interface Actor {
  teamId: number;
  worldOwner: boolean;
}

// may the actor remove or configure the entity?
export function mayChange(actor: Actor, entity: Entity): boolean {
  return actor.worldOwner || actor.teamId === entity.teamId;
}

export function protectionRefusal(
  actor: Actor,
  entity: Entity,
): "protected" | null {
  return mayChange(actor, entity) ? null : "protected";
}
