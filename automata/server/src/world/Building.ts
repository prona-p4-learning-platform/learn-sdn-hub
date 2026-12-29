import {
  BUILD_REACH,
  type BuildingCounts,
  type BuildingLimits,
  type Deposit,
  type DragRequest,
  type Entity,
  type EntityConfig,
  INTERACT_REACH,
  type Inventory,
  type ItemAmount,
  type JsonValue,
  type PlaceFields,
  type PlacementBody,
  type PlannedPiece,
  type Point,
  type ReasonCode,
  type Terrain,
  UNIT,
  type WorldObject,
  boxWithinReach,
  buildingPlaceable,
  buildingTier,
  canPay,
  dragCost,
  entityBox,
  isGrownTree,
  isRunKind,
  limitRefusal,
  placeCost,
  placementVerdict,
  planDrag,
  plantVerdict,
  protectionRefusal,
  riseConfig,
  runMetreCells,
  runShape,
} from "@learn-sdn-hub/automata-core";

import type { Entities } from "./Entities";

// Building on the server (Stage 3 Task 4): what a place, remove, configure
// or take request may do, decided before the runtime changes anything.
// Placing checks, in order: the kind (build.notPlaceable), the team's tier
// (build.locked), core's placement verdict (grid/placement.ts), the limits
// (#87) and the cost (#1, #56); the runtime then pays, places and collects
// the loose stones and branches in one step. A dragged belt (Task 5) is
// checked the same way, with core's plan (grid/drag.ts) of its runs and
// supports, all of them or none (#61). Removing needs the own team or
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
  // an extractor's deposit, a lantern's or railing's height (#258)
  config: EntityConfig;
}

export interface BuildContext {
  terrain: Terrain;
  entities: Entities;
  bodies: readonly PlacementBody[];
  limits: Required<BuildingLimits>;
}

// the settings each kind has; none yet: a chest's access has its own
// request, Container{setAccess}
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
    countsFor(builder, context.entities),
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
    config: { ...depositConfig(verdict.deposit), ...riseConfig(verdict.rise) },
  };
}

export interface RunPlan {
  code: "ok";
  pieces: PlannedPiece[];
  cost: ItemAmount[];
  collected: WorldObject[];
}

// a belt with its supports (#61, #236): the tiers, core's plan, the limits
// for every piece, the cost of all
export function planRun(
  request: DragRequest,
  builder: Builder,
  context: BuildContext,
): RunPlan | { code: Exclude<ReasonCode, "ok"> } {
  if ((buildingTier(request.kind) ?? Infinity) > builder.tier) {
    return { code: "build.locked" };
  }
  const plan = planDrag(request, {
    world: context.terrain,
    entities: context.entities.set,
    eye: builder.eye,
    bodies: context.bodies,
    reach: BUILD_REACH + SLACK,
    teamId: builder.teamId,
  });
  if (!plan.ok) return { code: plan.code };
  const limit = limitRefusal(
    countsFor(builder, context.entities),
    context.limits,
    plan.pieces.length,
  );
  if (limit !== null) return { code: limit };
  const cost = dragCost(plan.pieces);
  if (!canPay(builder.inventory, cost)) return { code: "build.cost" };
  return { code: "ok", pieces: plan.pieces, cost, collected: plan.collected };
}

export function countsFor(
  builder: Builder,
  entities: Entities,
): BuildingCounts {
  return {
    player: entities.builtBy(builder.userId),
    team: entities.ofTeam(builder.teamId),
    world: entities.size,
  };
}

function depositConfig(deposit: Deposit | null): EntityConfig {
  return deposit === null ? {} : { deposit: deposit.id };
}

export interface PlantPlan {
  code: "ok";
  cell: { x: number; y: number; z: number };
  cost: ItemAmount[];
  collected: WorldObject[];
  config: EntityConfig;
}

// a sapling (Task 6, #41): core's verdict, the limits, the sapling itself
export function planPlant(
  { x, z }: { x: number; z: number },
  builder: Builder,
  context: BuildContext,
): PlantPlan | { code: Exclude<ReasonCode, "ok"> } {
  const verdict = plantVerdict(x, z, {
    world: context.terrain,
    entities: context.entities.set,
    eye: builder.eye,
    reach: INTERACT_REACH + SLACK,
  });
  if (!verdict.ok) return { code: verdict.code };
  const limit = limitRefusal(
    countsFor(builder, context.entities),
    context.limits,
  );
  if (limit !== null) return { code: limit };
  const cost: ItemAmount[] = [{ item: "sapling", count: 1 }];
  if (!canPay(builder.inventory, cost)) return { code: "build.cost" };
  return {
    code: "ok",
    cell: verdict.cell,
    cost,
    collected: verdict.collected,
    config: { biome: context.terrain.biomeAt(x, z), rise: verdict.rise },
  };
}

// may the builder remove the entity? A crate or pile is emptied instead
// (Container{takeAll}), and a private container asks more
// (rules/containers.ts, removesPrivate).
export function removeRefusal(
  entity: Entity,
  builder: Builder,
): ReasonCode | null {
  const refused = protectionRefusal(builder, entity);
  if (refused !== null) return refused;
  if (!boxWithinReach(builder.eye, entityBox(entity), BUILD_REACH + SLACK)) {
    return "build.reach";
  }
  return isGrownTree(entity) ? "plant.grown" : null;
}

// may the builder cut this metre out of the run (#238)? Its own cells must
// be within reach.
export function cutRefusal(
  entity: Entity,
  metre: number,
  builder: Builder,
): ReasonCode | null {
  const refused = protectionRefusal(builder, entity);
  if (refused !== null) return refused;
  const shape = isRunKind(entity.kind) ? runShape(entity.config) : null;
  if (shape === null || metre < shape.from || metre >= shape.to) {
    return "build.notFound";
  }
  const cells = runMetreCells(entity, metre);
  const { x, y, z } = cells[0];
  const box = {
    minX: x * UNIT,
    minY: y * UNIT,
    minZ: z * UNIT,
    maxX: (x + 1) * UNIT,
    maxY: (y + cells.length) * UNIT,
    maxZ: (z + 1) * UNIT,
  };
  return boxWithinReach(builder.eye, box, BUILD_REACH + SLACK)
    ? null
    : "build.reach";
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
