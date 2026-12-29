import type { Entity } from "@learn-sdn-hub/automata-core";
import { describe, expect, it } from "vitest";

import { EntityState } from "../../world/entities";
import {
  LANTERN_RADIUS,
  LanternLights,
  MAX_LANTERNS,
  nearestLights,
} from "../lights";
import frameSource from "../shaders/frame.wgsl?raw";
import { undergroundOf } from "../underground";

// the light of lanterns (#136, Stage 3 Task 10)

const row = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ x: i + 1, y: 0, z: 0 }));
const EYE = { x: 0, y: 0, z: 0 };

function lantern(entityId: number, x: number): Entity {
  return {
    entityId,
    kind: "lantern",
    cell: { x, y: 4, z: 0 },
    rotation: 0,
    height: 1,
    teamId: 1,
    config: {},
  };
}

describe("nearestLights", () => {
  it("takes every lantern within the distance, the nearest first", () => {
    const lights = nearestLights([...row(5)].reverse(), EYE, 4);
    expect(lights.map(({ x }) => x)).toEqual([1, 2, 3, 4]);
    expect(lights.every(({ strength }) => strength === 1)).toBe(true);
  });

  it("fades the farthest out before it leaves them out", () => {
    const lights = nearestLights(row(MAX_LANTERNS + 10), EYE, 1000);
    expect(lights).toHaveLength(MAX_LANTERNS);
    const strengths = lights.map(({ strength }) => strength);
    expect(strengths[0]).toBe(1);
    expect(strengths[strengths.length - 1]).toBeLessThan(0.2);
    expect([...strengths].sort((a, b) => b - a)).toEqual(strengths);
    // the first one left out would have none
    expect(Math.min(...strengths)).toBeGreaterThan(0);
  });
});

describe("LanternLights", () => {
  it("follows the lanterns as they come and go, and the eye", () => {
    const entities = new EntityState(() => {});
    const lanterns = new LanternLights(entities);
    lanterns.update(EYE, 100);
    expect(lanterns.lights).toEqual([]);

    entities.set.add(lantern(1, 3));
    entities.set.add({ ...lantern(2, 6), kind: "railing" });
    entities.version++;
    lanterns.update(EYE, 100);
    // in the middle of its cell, at the height of its glass
    expect(lanterns.lights).toEqual([{ x: 3.5, y: 4.75, z: 0.5, strength: 1 }]);

    // raised to the ground it stands on (#258)
    entities.set.replace({ ...lantern(1, 3), config: { rise: 64 } });
    entities.version++;
    lanterns.update(EYE, 100);
    expect(lanterns.lights).toMatchObject([{ y: 5 }]);

    lanterns.update({ x: 500, y: 0, z: 0 }, 100);
    expect(lanterns.lights).toEqual([]);
    lanterns.update(EYE, 100);
    entities.set.remove(1);
    entities.version++;
    lanterns.update(EYE, 100);
    expect(lanterns.lights).toEqual([]);
  });

  it("agrees with the shader", () => {
    expect(frameSource).toContain(`const MAX_LANTERNS = ${MAX_LANTERNS};`);
    expect(frameSource).toContain(
      `const LANTERN_RADIUS = ${LANTERN_RADIUS.toFixed(1)};`,
    );
  });
});

describe("undergroundOf", () => {
  it("grows from 8 to 24 m below the surface, as the terrain's shader has it", () => {
    const underground = undergroundOf(() => 30);
    expect(underground(0, 40, 0)).toBe(0);
    expect(underground(0, 22, 0)).toBe(0);
    expect(underground(0, 14, 0)).toBeCloseTo(0.5);
    expect(underground(0, 0, 0)).toBe(1);
  });
});
