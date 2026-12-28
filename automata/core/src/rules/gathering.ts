// Gathering (Stage 3 Task 3; catalogue section 2): loose stones and
// branches are picked up by hand (#13); trees are felled with the axe in
// 6 s and drop their logs, saplings and resin (#103, #144); rock and wall
// formations give their stone or ore, an item every 2 s at the minimum
// tier and 25 % faster per pickaxe level above it, at least 1 s (#17, #85,
// #103), until they are empty; solid deposits never run out (#40, #84;
// wells and vents need their machines, #93). Nothing respawns (#20). The
// item in hand is the tool; a pickaxe works at most at its team's tier
// (#141). Both the server and the client's hints use these rules.

import type { ItemAmount, ItemId } from "../catalog/items";
import { ORE_TIERS, isAxe } from "../catalog/tiers";
import {
  DEPOSIT_KINDS,
  type Deposit,
  type DepositKindName,
  depositId,
  parseDepositId,
} from "../gen/deposits";
import {
  OBJECT_KINDS,
  ObjectKind,
  type WorldObject,
  objectId,
  parseObjectId,
} from "../gen/objects";
import { ONE } from "../math/fixed";
import { hash3, unitQ } from "../math/hash";
import type { Entity } from "../grid/entities";
import type { ReasonCode } from "../protocol/codes";
import { plantedId } from "./saplings";
import { pickaxeLevelAt } from "./unlocks";

export const FELL_MS = 6000; // catalogue section 2
export const MINE_STEP_MS = 2000; // at the minimum tier (#85)
export const MINE_MIN_MS = 1000; // #103
export const ROCK_YIELD = 15; // stone, then the formation is gone
export const WALL_YIELD = 10; // ore

// the item of each deposit kind; null for wells and vents, which only
// their machines tap (#84, #93)
export const DEPOSIT_ITEMS: Readonly<Record<DepositKindName, ItemId | null>> =
  Object.freeze({
    stone: "stone",
    coal: "coal",
    copperOre: "copperOre",
    ironOre: "ironOre",
    limestone: "limestone",
    sand: "sand",
    ice: "ice",
    thrumite: "thrumite",
    sulfur: "sulfur",
    pyrelithOre: "pyrelithOre",
    rimeglass: "rimeglass",
    waterWell: null,
    crudeOil: null,
    naturalGas: null,
    geothermalVent: null,
  });

// --- targets ---------------------------------------------------------------

// a target's kind: one of OBJECT_KINDS, or this for a deposit
export const DEPOSIT_TARGET = OBJECT_KINDS.length;

export interface TargetParts {
  kind: number; // ObjectKind, or DEPOSIT_TARGET
  rx: number;
  rz: number;
  index: number;
}

// an object's or a deposit's id as parts, or null
export function parseTargetId(id: string): TargetParts | null {
  const deposit = parseDepositId(id);
  if (deposit !== null) return { kind: DEPOSIT_TARGET, ...deposit };
  return parseObjectId(id);
}

export function targetId({ kind, rx, rz, index }: TargetParts): string {
  return kind === DEPOSIT_TARGET
    ? depositId(rx, rz, index)
    : objectId(kind, rx, rz, index);
}

// stones and branches are picked up (E); the rest is gathered by holding
// the button
export function isPickUpKind(kind: number): boolean {
  return kind === ObjectKind.stone || kind === ObjectKind.branch;
}

// a planted tree (rules/saplings.ts) is an entity, felled like a generated
// one; its target id is plantedId's
export type GatherTarget =
  | { kind: "object"; object: WorldObject }
  | { kind: "deposit"; deposit: Deposit }
  | { kind: "planted"; entity: Entity };

export function gatherTargetId(target: GatherTarget): string {
  switch (target.kind) {
    case "object":
      return target.object.id;
    case "deposit":
      return target.deposit.id;
    case "planted":
      return plantedId(target.entity.entityId);
  }
}

// --- picking up and felling ------------------------------------------------

// what picking up a loose stone or a branch gives, or null for other objects
export function pickUpYield(o: WorldObject): ItemAmount | null {
  if (o.kind === ObjectKind.stone) return { item: "stone", count: 1 };
  if (o.kind === ObjectKind.branch) return { item: "wood", count: 1 };
  return null;
}

const SAPLING_SALT = 0x5a91_1e9b;

// a felled tree's yields: 6 wood, 1 sapling and a second one for half the
// trees (from the id's hash, the same on every server), 1 resin
export function treeYields(id: string): ItemAmount[] {
  const parts = parseObjectId(id);
  return fellingYields(
    parts !== null && secondSapling(parts.rx, parts.rz, parts.index),
  );
}

// a planted tree gives the same, its second sapling by its entity id
export function plantedYields(entityId: number): ItemAmount[] {
  return fellingYields(secondSapling(entityId, 0, 0));
}

function secondSapling(a: number, b: number, c: number): boolean {
  return unitQ(hash3(SAPLING_SALT, a, b, c)) < ONE / 2;
}

function fellingYields(second: boolean): ItemAmount[] {
  return [
    { item: "wood", count: 6 },
    { item: "sapling", count: second ? 2 : 1 },
    { item: "resin", count: 1 },
  ];
}

// --- mining ------------------------------------------------------------------

// the time per item with a pickaxe this many levels above the target's
// minimum: 2 s, then 25 % less per level, at least 1 s (#85, #103)
export function mineStepMs(levelsAbove: number): number {
  let ms = MINE_STEP_MS;
  for (let i = 0; i < levelsAbove && ms > MINE_MIN_MS; i++) {
    ms = Math.max(MINE_MIN_MS, (ms * 3) / 4);
  }
  return ms;
}

// what holding the button on a target does: fell (one step, every yield
// at once) or mine (one item per step), with the time per step and the
// steps the target holds (null: endless)
export interface GatherPlan {
  action: "fell" | "mine";
  stepMs: number;
  yields: ItemAmount[]; // per step
  total: number | null;
}

export type GatherRefusal = Extract<
  ReasonCode,
  "gather.tool" | "gather.tier" | "gather.notSolid"
>;

function minePlan(
  held: ItemId | null,
  item: ItemId,
  total: number | null,
  tier: number,
): GatherPlan | GatherRefusal {
  const level = held === null ? undefined : pickaxeLevelAt(held, tier);
  if (level === undefined) return "gather.tool";
  // an ore of tier N needs a pickaxe of level N - 1 (#17)
  const minimum = Math.max(0, (ORE_TIERS[item] ?? 0) - 1);
  if (level < minimum) return "gather.tier";
  return {
    action: "mine",
    stepMs: mineStepMs(level - minimum),
    yields: [{ item, count: 1 }],
    total,
  };
}

function fellPlan(
  held: ItemId | null,
  yields: ItemAmount[],
): GatherPlan | GatherRefusal {
  if (held === null || !isAxe(held)) return "gather.tool";
  return { action: "fell", stepMs: FELL_MS, yields, total: 1 };
}

// the plan for holding the button on a target with an item in hand (null:
// the bare hand) for a team of this tier, or why it does nothing
export function gatherPlan(
  target: GatherTarget,
  held: ItemId | null,
  tier: number,
): GatherPlan | GatherRefusal {
  if (target.kind === "deposit") {
    const item = DEPOSIT_ITEMS[DEPOSIT_KINDS[target.deposit.kind]];
    if (item === null || item === undefined) return "gather.notSolid";
    return minePlan(held, item, null, tier);
  }
  if (target.kind === "planted") {
    return fellPlan(held, plantedYields(target.entity.entityId));
  }
  const o = target.object;
  switch (o.kind) {
    case ObjectKind.tree:
      return fellPlan(held, treeYields(o.id));
    case ObjectKind.rock:
      return minePlan(held, "stone", ROCK_YIELD, tier);
    case ObjectKind.wall: {
      const item = o.ore === null ? null : DEPOSIT_ITEMS[DEPOSIT_KINDS[o.ore]];
      if (item === null || item === undefined) return "gather.notSolid";
      return minePlan(held, item, WALL_YIELD, tier);
    }
    default:
      // stones and branches are picked up, not held
      return "gather.tool";
  }
}
