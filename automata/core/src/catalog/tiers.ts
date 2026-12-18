// Harvest tiers (#17): ores are tiered, and an ore of tier N is mined with
// a pickaxe of level N - 1 or higher, so the stone pickaxe (level 0) mines
// copper ore (tier 1). Non-tiered deposits (stone, coal, limestone,
// sulfur, sand, ice) take any pickaxe. Each level above the minimum mines
// faster (#103, rules/gathering.ts). There is one axe, without tiers
// (#103).

import type { ItemId } from "./items";

export const PICKAXE_LEVELS: Readonly<Partial<Record<ItemId, number>>> =
  Object.freeze({ stonePickaxe: 0 });

export const ORE_TIERS: Readonly<Partial<Record<ItemId, number>>> =
  Object.freeze({
    copperOre: 1,
    ironOre: 2,
    thrumite: 3,
    pyrelithOre: 4,
    rimeglass: 5,
  });

export const AXES: readonly ItemId[] = Object.freeze(["stoneAxe"]);

export function isAxe(item: ItemId): boolean {
  return AXES.includes(item);
}

// a pickaxe of this level mines an ore of this tier (0: not tiered)
export function levelMines(level: number, oreTier: number): boolean {
  return oreTier <= level + 1;
}

export function pickaxeMines(pickaxe: ItemId, resource: ItemId): boolean {
  const level = PICKAXE_LEVELS[pickaxe];
  if (level === undefined) return false;
  return levelMines(level, ORE_TIERS[resource] ?? 0);
}
