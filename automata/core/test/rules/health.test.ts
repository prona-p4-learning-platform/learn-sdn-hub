import type { ItemId } from "../../src/catalog/items";
import { UNIT } from "../../src/physics/world";
import {
  FULL_HEALTH,
  HP,
  REGEN_DELAY_MS,
  type Vitals,
  fallDamage,
  healed,
  healingOf,
  hurt,
  passTime,
  shownHealth,
  suitAgainst,
  useRefusal,
  vitalsOf,
} from "../../src/rules/health";

// player health (Stage 3 Task 8; GDD section 16, #143-#149)

const T0 = 1_000_000;
const TICK = 50;

// passes time in ticks of the world server
function wait(vitals: Vitals, from: number, ms: number, hazard: boolean) {
  let state = vitals;
  for (let t = 0; t < ms; t += TICK) {
    state = passTime(state, from + t, from + t + TICK, hazard);
  }
  return state;
}

describe("falls (#143)", () => {
  it.each([
    [0, 0],
    [4.9, 0],
    [5, 0],
    [6, 10],
    [7.5, 25],
    [15, 100],
    [20, 150],
  ])("a fall of %d m costs %d HP", (metres, hp) => {
    expect(fallDamage(Math.round(metres * UNIT))).toBe(hp * HP);
  });

  it("counts the part of a metre", () => {
    const damage = fallDamage(5 * UNIT + 1);
    expect(damage).toBeGreaterThan(0);
    expect(damage).toBeLessThan(HP);
    expect(Number.isInteger(damage)).toBe(true);
  });

  it("15 m from full health is fatal, a little less is not", () => {
    const full = vitalsOf(100, T0);
    expect(hurt(full, fallDamage(15 * UNIT), T0).units).toBe(0);
    const alive = hurt(full, fallDamage(15 * UNIT - 1), T0);
    expect(alive.units).toBeGreaterThan(0);
    // a living player never shows 0
    expect(shownHealth(alive)).toBe(1);
  });

  it("health does not go below 0", () => {
    expect(hurt(vitalsOf(20, T0), fallDamage(100 * UNIT), T0).units).toBe(0);
  });
});

describe("hazard zones (#143, #145, #149)", () => {
  it("costs 5 HP a second, so full health lasts 20 s", () => {
    const full = vitalsOf(100, T0);
    expect(shownHealth(wait(full, T0, 1000, true))).toBe(95);
    expect(shownHealth(wait(full, T0, 19_950, true))).toBe(1);
    expect(wait(full, T0, 20_000, true).units).toBe(0);
  });

  it("the matching suit protects from the tier it belongs to on", () => {
    expect(suitAgainst("heat", "heatSuit", 4)).toBe("protects");
    expect(suitAgainst("heat", "heatSuit", 6)).toBe("protects");
    expect(suitAgainst("cold", "coldSuit", 5)).toBe("protects");
  });

  it("a suit of a locked tier does not protect (#141)", () => {
    expect(suitAgainst("heat", "heatSuit", 3)).toBe("locked");
    expect(suitAgainst("cold", "coldSuit", 4)).toBe("locked");
  });

  it("no suit, or the other one, does not protect", () => {
    expect(suitAgainst("heat", null, 6)).toBe("none");
    expect(suitAgainst("heat", "coldSuit", 6)).toBe("none");
    expect(suitAgainst("cold", "heatSuit", 6)).toBe("none");
  });
});

describe("regeneration (#144)", () => {
  it("starts 10 s after the last damage, with 0.5 HP a second", () => {
    const hurtNow = hurt(vitalsOf(100, T0), 50 * HP, T0);
    const waited = wait(hurtNow, T0, REGEN_DELAY_MS, false);
    expect(waited.units).toBe(50 * HP);
    const later = wait(waited, T0 + REGEN_DELAY_MS, 2000, false);
    expect(later.units).toBe(51 * HP);
  });

  it("is the same however the time is cut", () => {
    const state = vitalsOf(10, T0);
    const end = T0 + REGEN_DELAY_MS + 3333;
    expect(passTime(state, T0, end, false).units).toBe(10 * HP + 3333);
    const half = passTime(state, T0, T0 + 10_007, false);
    expect(passTime(half, T0 + 10_007, end, false).units).toBe(10 * HP + 3333);
  });

  it("damage starts the 10 s again", () => {
    const state = wait(vitalsOf(50, T0), T0, 9_000, false);
    const hit = hurt(state, HP, T0 + 9_000);
    expect(wait(hit, T0 + 9_000, 9_000, false).units).toBe(49 * HP);
    const zone = passTime(state, T0 + 9_000, T0 + 9_050, true);
    expect(wait(zone, T0 + 9_050, 9_000, false).units).toBe(zone.units);
  });

  it("stops at full health", () => {
    const state = wait(vitalsOf(99, T0), T0, 60_000, false);
    expect(state.units).toBe(FULL_HEALTH);
  });

  it("no damage does not start the 10 s again", () => {
    const state = vitalsOf(50, T0);
    expect(hurt(state, 0, T0 + 5000)).toEqual(state);
  });
});

describe("healing (#144)", () => {
  it("the salve heals 40 HP, up to full health", () => {
    expect(healingOf("salve")).toBe(40);
    expect(healed(vitalsOf(30, T0), "salve").units).toBe(70 * HP);
    expect(healed(vitalsOf(90, T0), "salve").units).toBe(FULL_HEALTH);
  });

  it("does not start the 10 s of regeneration again", () => {
    const state = vitalsOf(30, T0);
    expect(healed(state, "salve").hurtAt).toBe(state.hurtAt);
  });

  it.each<[ItemId | null, number, number, string | null]>([
    ["salve", 0, 50, null],
    ["salve", 0, 99, null],
    ["salve", 0, 100, "use.full"],
    ["stone", 6, 50, "use.nothing"],
    ["heatSuit", 6, 50, "use.nothing"],
    [null, 6, 50, "use.nothing"],
  ])("using %s in tier %d at %d HP: %s", (item, tier, hp, code) => {
    expect(useRefusal(item, tier, vitalsOf(hp, T0))).toBe(code);
  });

  it("an item of a locked tier does not heal (#141)", () => {
    expect(useRefusal("salve", -1, vitalsOf(50, T0))).toBe("use.locked");
  });
});
