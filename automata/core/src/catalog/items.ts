// The items of tiers 0 and 1 (catalogue sections 2-4, #131): their stack
// sizes (#112) and tiers (#64). Stage 4 Task 1 completes the catalogue in
// code. The two suits are here already, though from tiers 4 and 5, so the
// suit slot (#145) has its items and the development give command (#227)
// can hand them out; their recipes come with Stage 4. So are the raw
// resources of tiers 2-5 (Task 3), so every solid deposit and wall
// formation yields an item: the stone pickaxe mines the non-tiered ones
// (limestone, sulfur, sand, ice) already, while their recipes wait for
// their tiers (#64).
//
// The order of ITEM_IDS is part of the wire protocol: InventoryView sends an
// item as its index here. Appending keeps old indices; any other change
// needs a new protocol version.

export const ITEM_IDS = [
  // tier 0: resources from the world (catalogue section 2)
  "wood",
  "resin",
  "sapling",
  "stone",
  // tier 1 resources
  "copperOre",
  "coal",
  // tools and healing (section 3)
  "stoneAxe",
  "stonePickaxe",
  "salve",
  "scanner",
  // tier 1 parts (section 4)
  "copperIngot",
  "stoneBrick",
  "charcoal",
  "copperWire",
  "copperSheet",
  "woodenBeam",
  "wiredFrame",
  "brickHousing",
  // suits (#145)
  "heatSuit",
  "coldSuit",
  // raw resources of tiers 2-5 (catalogue section 2, Task 3)
  "ironOre",
  "limestone",
  "thrumite",
  "sulfur",
  "pyrelithOre",
  "sand",
  "rimeglass",
  "ice",
] as const;

export type ItemId = (typeof ITEM_IDS)[number];

// what an item is for: tools and suits stack to 1, engine parts to 10
export type ItemKind =
  "resource" | "part" | "enginePart" | "tool" | "healing" | "suit";

export type StackSize = 1 | 10 | 50 | 100;

export interface ItemSpec {
  readonly tier: number; // the tier whose unlock makes it available (#64)
  readonly kind: ItemKind;
  readonly stack: StackSize; // S100, S50, S10, S1 (#112)
}

function item(tier: number, kind: ItemKind, stack: StackSize): ItemSpec {
  return { tier, kind, stack };
}

export const ITEMS: Readonly<Record<ItemId, ItemSpec>> = Object.freeze({
  wood: item(0, "resource", 100),
  resin: item(0, "resource", 100),
  sapling: item(0, "resource", 50),
  stone: item(0, "resource", 100),
  copperOre: item(1, "resource", 100),
  coal: item(1, "resource", 100),
  stoneAxe: item(0, "tool", 1),
  stonePickaxe: item(0, "tool", 1),
  salve: item(0, "healing", 50),
  scanner: item(1, "tool", 1),
  copperIngot: item(1, "part", 100),
  stoneBrick: item(1, "part", 100),
  charcoal: item(1, "part", 100),
  copperWire: item(1, "part", 100),
  copperSheet: item(1, "part", 100),
  woodenBeam: item(1, "part", 100),
  wiredFrame: item(1, "enginePart", 10),
  brickHousing: item(1, "enginePart", 10),
  heatSuit: item(4, "suit", 1),
  coldSuit: item(5, "suit", 1),
  ironOre: item(2, "resource", 100),
  limestone: item(2, "resource", 100),
  thrumite: item(3, "resource", 100),
  sulfur: item(3, "resource", 100),
  pyrelithOre: item(4, "resource", 100),
  sand: item(4, "resource", 100),
  rimeglass: item(5, "resource", 100),
  ice: item(5, "resource", 100),
});

// the largest stack of any item
export const MAX_STACK = 100;

const IDS: readonly unknown[] = ITEM_IDS;

// a value from outside (the wire, a stored record) checked before it
// indexes ITEMS, so "constructor" never reaches Object.prototype's
export function isItemId(value: unknown): value is ItemId {
  return IDS.includes(value);
}

export function stackSize(item: ItemId): StackSize {
  return ITEMS[item].stack;
}

export function isSuit(item: ItemId): boolean {
  return ITEMS[item].kind === "suit";
}

// engine parts (and relics, from Stage 4 on) stay within a team: they are
// never dropped or put into a public container (#141)
export function isBound(item: ItemId): boolean {
  return ITEMS[item].kind === "enginePart";
}

// an item and an amount of it, as recipes and costs use them
export interface ItemAmount {
  readonly item: ItemId;
  readonly count: number;
}
