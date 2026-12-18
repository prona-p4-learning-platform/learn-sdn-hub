import {
  BUILD_REACH,
  type BuildingLimits,
  type Deposit,
  type Entity,
  type EntityConfig,
  INTERACT_REACH,
  type Inventory,
  type ItemAmount,
  type JsonValue,
  type PlaceFields,
  type PlacementBody,
  type Point,
  type ReasonCode,
  type Terrain,
  type WorldObject,
  boxWithinReach,
  buildingPlaceable,
  buildingTier,
  canPay,
  entityBox,
  isCrate,
  limitRefusal,
  placeCost,
  placementVerdict,
  protectionRefusal,
} from "@learn-sdn-hub/automata-core";

import type { Entities } from "./Entities";

// Building on the server (Stage 3 Task 4): what a place, remove, configure
// or take request may do, decided before the runtime changes anything.
// Placing checks, in order: the kind (build.notPlaceable), the team's tier
// (build.locked), core's placement verdict (grid/placement.ts), the limits
// (#87) and the cost (#1, #56); the runtime then pays, places and collects
// the loose stones and branches in one step. Removing needs the own team or
// the world owner (#24, #72) and the build reach; the refund that does not
// fit goes into a dismantle crate (#89, #94). Reach is checked with a
// metre to spare, since the pose the server holds lags the client's (as
// gathering does).

const SLACK = 256; // 1 m in 1/256 m

// who builds: the player, their team and rights, where their eyes are
export interface Builder {
  userId: string;
  teamId: number;
  worldOwner: boolean;
  eye: Point;
  tier: number; // the team's (rules/unlocks.ts)
  inventory: Inventory;
}

export interface PlacePlan {
  code: "ok";
  cell: { x: number; y: number; z: number };
  cost: ItemAmount[];
  collected: WorldObject[];
  config: EntityConfig; // an extractor's deposit
}

export interface BuildContext {
  terrain: Terrain;
  entities: Entities;
  bodies: readonly PlacementBody[];
  limits: Required<BuildingLimits>;
}

// the settings each kind has; none before Task 6 (the chest's access)
const SETTINGS: ReadonlyMap<Entity["kind"], readonly string[]> = new Map();

export function planPlace(
  request: PlaceFields,
  builder: Builder,
  context: BuildContext,
): PlacePlan | { code: Exclude<ReasonCode, "ok"> } {
  const { kind, rotation, height } = request;
  if (!buildingPlaceable(kind)) return { code: "build.notPlaceable" };
  if ((buildingTier(kind) ?? Infinity) > builder.tier) {
    return { code: "build.locked" };
  }
  const verdict = placementVerdict(
    {
      kind,
      cell: { x: request.x, y: request.y, z: request.z },
      rotation,
      height,
    },
    {
      world: context.terrain,
      entities: context.entities.set,
      eye: builder.eye,
      bodies: context.bodies,
      reach: BUILD_REACH + SLACK,
    },
  );
  if (!verdict.ok) return { code: verdict.code };
  const limit = limitRefusal(
    {
      player: context.entities.builtBy(builder.userId),
      team: context.entities.ofTeam(builder.teamId),
      world: context.entities.size,
    },
    context.limits,
  );
  if (limit !== null) return { code: limit };
  const cost = placeCost(kind, height);
  if (!canPay(builder.inventory, cost)) return { code: "build.cost" };
  return {
    code: "ok",
    cell: verdict.cell,
    cost,
    collected: verdict.collected,
    config: depositConfig(verdict.deposit),
  };
}

function depositConfig(deposit: Deposit | null): EntityConfig {
  return deposit === null ? {} : { deposit: deposit.id };
}

// may the builder remove the entity? A crate is emptied instead
// (Container{takeAll}).
export function removeRefusal(
  entity: Entity,
  builder: Builder,
): ReasonCode | null {
  const refused = protectionRefusal(builder, entity);
  if (refused !== null) return refused;
  if (!boxWithinReach(builder.eye, entityBox(entity), BUILD_REACH + SLACK)) {
    return "build.reach";
  }
  return null;
}

// may the builder change these settings of the entity?
export function configureRefusal(
  entity: Entity,
  config: { [key: string]: JsonValue },
  builder: Builder,
): ReasonCode | null {
  const refused = removeRefusal(entity, builder);
  if (refused !== null) return refused;
  const known = SETTINGS.get(entity.kind) ?? [];
  return Object.keys(config).every((key) => known.includes(key))
    ? null
    : "build.config";
}

// may the builder empty the crate?
export function takeRefusal(
  entity: Entity | undefined,
  builder: Builder,
): ReasonCode | null {
  if (entity === undefined || !isCrate(entity)) return "container.notFound";
  const refused = protectionRefusal(builder, entity);
  if (refused !== null) return refused;
  if (!boxWithinReach(builder.eye, entityBox(entity), INTERACT_REACH + SLACK)) {
    return "container.reach";
  }
  return null;
}
