import { describe, expect, it } from "vitest";
import { DAY_CYCLE_MS, DAY_MS } from "@learn-sdn-hub/automata-core";

import { NIGHT_AMBIENT_SHARE, lightingAt } from "../lighting";

// #100, #102: purely visual day and night; nights stay readable

describe("lighting", () => {
  const noon = lightingAt(DAY_MS / 2);
  const midnight = lightingAt(DAY_MS + (DAY_CYCLE_MS - DAY_MS) / 2);

  it("puts the sun high at noon and below the horizon at midnight", () => {
    expect(noon.sunDirection[1]).toBeGreaterThan(0.8);
    expect(noon.daylight).toBe(1);
    expect(midnight.sunDirection[1]).toBeLessThan(0);
    expect(midnight.daylight).toBe(0);
    expect(midnight.sun).toEqual([0, 0, 0]);
  });

  it("keeps most of the day's ambient light at night (#100)", () => {
    for (let i = 0; i < 3; i++) {
      expect(midnight.ambient[i] / noon.ambient[i]).toBeGreaterThanOrEqual(
        NIGHT_AMBIENT_SHARE * 0.85 - 1e-9, // moonlight tints red down
      );
    }
  });

  it("pins noon when it is always day", () => {
    expect(lightingAt(DAY_MS + 1000, true)).toEqual(noon);
  });

  it("repeats every cycle", () => {
    expect(lightingAt(123_456 + DAY_CYCLE_MS)).toEqual(lightingAt(123_456));
  });
});
