import {
  DAY_CYCLE_MS,
  DAY_MS,
  NEW_WORLD_DAY_TIME_MS,
  dayTimeAt,
} from "../../src/world/dayCycle";

// #100, #102: one 30-minute cycle per world, 20 minutes of day, from the
// world's creation

describe("day cycle", () => {
  const created = Date.UTC(2026, 11, 1, 9);

  it("has 30 minutes with 20 of day", () => {
    expect(DAY_CYCLE_MS).toBe(30 * 60_000);
    expect(DAY_MS).toBe(20 * 60_000);
  });

  it("starts a new world in the morning", () => {
    expect(dayTimeAt(created, created)).toBe(NEW_WORLD_DAY_TIME_MS);
    expect(NEW_WORLD_DAY_TIME_MS).toBeLessThan(DAY_MS / 2);
  });

  it("repeats every cycle, also while nobody plays", () => {
    const later = created + 7 * 24 * 3_600_000 + 12_345;
    expect(dayTimeAt(created, later)).toBe(
      dayTimeAt(created, later + DAY_CYCLE_MS),
    );
    expect(dayTimeAt(created, later)).toBeLessThan(DAY_CYCLE_MS);
  });

  it("clamps times before the creation", () => {
    expect(dayTimeAt(created, created - 5000)).toBe(NEW_WORLD_DAY_TIME_MS);
  });
});
