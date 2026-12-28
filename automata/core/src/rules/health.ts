// Player health (Stage 3 Task 8; GDD section 16, #143-#149). Players have
// 100 HP. Falls beyond 5 m and hazard zones cost health, nothing else does;
// it comes back slowly after 10 s without damage, or with a healing item.
// At 0 HP the player is dead and comes back at the spawn 5 s later (#246).
// The server owns health and passes the time in (WorldRuntime); the client
// shows what it sends (protocol Health) and asks these rules only whether
// an item heals.

import { ITEMS, type ItemId } from "../catalog/items";
import { floorDiv } from "../math/fixed";
import { UNIT } from "../physics/world";
import type { ReasonCode } from "../protocol/codes";
import type { HazardZone } from "../terrain/zones";

export const MAX_HEALTH = 100; // HP

// health is counted in units, so that a millisecond of regeneration is one
export const HP = 2000;
export const FULL_HEALTH = MAX_HEALTH * HP;

export const SAFE_FALL = 5 * UNIT; // harmless up to here (#143)
const FALL_HP_PER_METRE = 10;
const ZONE_UNITS_PER_MS = (5 * HP) / 1000; // 5 HP/s
const REGEN_UNITS_PER_MS = HP / 2 / 1000; // 0.5 HP/s (#144)
export const REGEN_DELAY_MS = 10_000; // without damage
export const USE_MS = 1000; // using a healing item takes this long (#144)
export const RESPAWN_MS = 5000; // from death to the spawn (#146)

export interface Vitals {
  units: number; // 0 to FULL_HEALTH; dead at 0
  hurtAt: number; // the last damage, ms of the server's clock
}

// so many HP, regenerating 10 s from now on at the earliest
export function vitalsOf(hp: number, nowMs: number): Vitals {
  return { units: hp * HP, hurtAt: nowMs };
}

// whole HP as shown and stored, rounded up: 0 means dead
export function shownHealth({ units }: Vitals): number {
  return -floorDiv(-units, HP);
}

// what a fall of this height (1/256 m) costs, in units; the movement check
// measures it and reports none into water (physics/check.ts, #249)
export function fallDamage(fall: number): number {
  return floorDiv(Math.max(0, fall - SAFE_FALL) * FALL_HP_PER_METRE * HP, UNIT);
}

export function hurt(vitals: Vitals, units: number, nowMs: number): Vitals {
  if (units <= 0) return vitals;
  return { units: Math.max(0, vitals.units - units), hurtAt: nowMs };
}

// the time from one tick to the next: in a hazard zone without protection
// health falls, otherwise it comes back once the last damage is 10 s ago
export function passTime(
  vitals: Vitals,
  fromMs: number,
  toMs: number,
  inHazard: boolean,
): Vitals {
  if (inHazard) {
    return hurt(vitals, Math.max(0, toMs - fromMs) * ZONE_UNITS_PER_MS, toMs);
  }
  const healing = toMs - Math.max(fromMs, vitals.hurtAt + REGEN_DELAY_MS);
  if (healing <= 0 || vitals.units >= FULL_HEALTH) return vitals;
  const units = vitals.units + healing * REGEN_UNITS_PER_MS;
  return { ...vitals, units: Math.min(FULL_HEALTH, units) };
}

// --- suits (#145) -------------------------------------------------------------

const SUITS: Readonly<Record<HazardZone, ItemId>> = Object.freeze({
  heat: "heatSuit",
  cold: "coldSuit",
});

// what the worn suit does against a zone; the order is the wire's (Health)
export const SUIT_STATES = ["none", "locked", "protects"] as const;

export type SuitState = (typeof SUIT_STATES)[number];

// the zone's own suit protects once the team has unlocked its tier (#141)
export function suitAgainst(
  zone: HazardZone,
  suit: ItemId | null,
  teamTier: number,
): SuitState {
  if (suit !== SUITS[zone]) return "none";
  return ITEMS[suit].tier <= teamTier ? "protects" : "locked";
}

// --- healing items (#144) -----------------------------------------------------

// HP per item; the medkit joins with tier 4's items
const HEALING: ReadonlyMap<ItemId, number> = new Map([["salve", 40]]);

// what an item heals, or null for one that does not
export function healingOf(item: ItemId): number | null {
  return HEALING.get(item) ?? null;
}

export function healed(vitals: Vitals, item: ItemId): Vitals {
  const units = vitals.units + (healingOf(item) ?? 0) * HP;
  return { ...vitals, units: Math.min(FULL_HEALTH, units) };
}

export type UseCode = Extract<
  ReasonCode,
  "use.nothing" | "use.locked" | "use.full"
>;

// why the item in hand cannot be used now, or null
export function useRefusal(
  item: ItemId | null,
  teamTier: number,
  vitals: Vitals,
): UseCode | null {
  if (item === null || healingOf(item) === null) return "use.nothing";
  if (ITEMS[item].tier > teamTier) return "use.locked"; // #141
  return vitals.units >= FULL_HEALTH ? "use.full" : null;
}
