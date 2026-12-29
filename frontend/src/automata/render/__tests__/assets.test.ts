import {
  BUILDING_IDS,
  BUILDING_SHAPES,
  type BuildingId,
  ITEM_IDS,
  ITEM_SIZE,
  buildingCost,
  entityBoxes,
  isRunKind,
} from "@learn-sdn-hub/automata-core";
import { describe, expect, it } from "vitest";

import { AVATAR_NAMES, avatarPlaceholder, poseOf } from "../avatar";
import { buildingPlaceholder } from "../buildingPlaceholders";
import { COLLAR_NAMES } from "../collars";
import { heldModel, itemModel } from "../entityModels";
import { ICON_PIXELS, drawIcon, iconModel } from "../icons";
import { HELD_IDS, itemPlaceholder } from "../itemPlaceholders";
import { MODEL_FILES } from "../models";
import { PLACEHOLDER_FLOATS } from "../placeholders";

// the asset test of #51 for tiers 0 and 1: every catalogue id has a model or
// a placeholder within its measures, and an icon that shows something of
// its own

const TIER_1_BUILDINGS: BuildingId[] = [
  ...BUILDING_IDS.filter((id) => (buildingCost(id)?.tier ?? 9) <= 1),
  "dismantleCrate",
  "deathCrate",
];

function bounds(model: ArrayLike<number>): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < model.length; i += PLACEHOLDER_FLOATS) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], model[i + axis]);
      max[axis] = Math.max(max[axis], model[i + axis]);
    }
  }
  return { min, max };
}

const triangles = (model: ArrayLike<number>) =>
  model.length / PLACEHOLDER_FLOATS / 3;
const HAIR = 1e-6;

describe("models (#51, #111)", () => {
  it.each(ITEM_IDS)("%s fits a belt, with few triangles (#219, #223)", (id) => {
    const model = itemPlaceholder(id).build();
    expect(Number.isInteger(triangles(model))).toBe(true);
    expect(triangles(model)).toBeGreaterThan(0);
    expect(triangles(model)).toBeLessThanOrEqual(200);
    const { min, max } = bounds(model);
    expect(min[1]).toBeGreaterThanOrEqual(-HAIR); // rests on the belt
    expect(min[1]).toBeLessThan(0.02);
    expect(max[1]).toBeLessThanOrEqual(ITEM_SIZE + HAIR);
    for (const axis of [0, 2]) {
      expect(min[axis]).toBeGreaterThanOrEqual(-ITEM_SIZE / 2 - HAIR);
      expect(max[axis]).toBeLessThanOrEqual(ITEM_SIZE / 2 + HAIR);
    }
  });

  it.each(TIER_1_BUILDINGS)("%s stays within what players bump into", (id) => {
    const { heights, size } = BUILDING_SHAPES[id];
    for (const height of heights === null ? [size[2]] : [1, 2, heights[1]]) {
      const model = buildingPlaceholder(id, height)?.data ?? [];
      expect(triangles(model)).toBeGreaterThan(0);
      expect(triangles(model)).toBeLessThanOrEqual(2000);
      const { min, max } = bounds(model);
      const boxes = entityBoxes({ kind: id, height, config: {} });
      for (let axis = 0; axis < 3; axis++) {
        const low = Math.min(...boxes.map((box) => box.min[axis]));
        const high = Math.max(...boxes.map((box) => box.max[axis]));
        // a support's foot reaches into the ground
        const foot = id === "woodenSupport" && axis === 1 ? 0.5 : 0;
        expect(min[axis]).toBeGreaterThanOrEqual(low - foot - HAIR);
        expect(max[axis]).toBeLessThanOrEqual(high + HAIR);
      }
    }
  });

  it("holds tools at their grip (#225)", () => {
    for (const id of ITEM_IDS) {
      const { min, max } = bounds(heldModel(id));
      // around the hand
      expect(min[1]).toBeLessThanOrEqual(0);
      expect(max[1]).toBeGreaterThan(0);
      expect(Math.max(...max.map((v, i) => v - min[i]))).toBeLessThan(0.8);
    }
    expect([...HELD_IDS].sort()).toEqual([
      "salve",
      "scanner",
      "stoneAxe",
      "stonePickaxe",
    ]);
  });

  it("sizes the avatar to the player's body (#225, #208)", () => {
    for (const name of AVATAR_NAMES) {
      const { crouched, holding } = poseOf(name);
      const { min, max } = bounds(avatarPlaceholder(name).data);
      expect(min[1]).toBe(0);
      expect(max[1]).toBeCloseTo(crouched ? 1.2 : 1.8, 5);
      expect(min[0]).toBeGreaterThanOrEqual(-0.3 - HAIR);
      expect(max[0]).toBeLessThanOrEqual(0.3 + HAIR);
      // only a stretched arm reaches further ahead
      if (!holding) expect(max[2]).toBeLessThanOrEqual(0.3 + HAIR);
    }
  });

  it("knows the name of every file in assets/models", () => {
    const names = new Set<string>([
      ...ITEM_IDS,
      ...ITEM_IDS.map((id) => `${id}_held`),
      ...BUILDING_IDS.filter(
        (id) => BUILDING_SHAPES[id].heights === null && !isRunKind(id),
      ),
      ...COLLAR_NAMES,
      ...AVATAR_NAMES,
    ]);
    // an item and a building of one name would share a file
    expect(
      ITEM_IDS.filter((id) => (BUILDING_IDS as readonly string[]).includes(id)),
    ).toEqual([]);
    expect([...MODEL_FILES.keys()].filter((name) => !names.has(name))).toEqual(
      [],
    );
  });
});

describe("icons (#224)", () => {
  const ids = [
    ...ITEM_IDS,
    ...TIER_1_BUILDINGS.filter((id) => !id.endsWith("Crate")),
    "beltT1" as const,
  ];

  it("draw something of its own for every item and building", () => {
    const seen = new Map<string, string>();
    for (const id of ids) {
      const image = drawIcon(iconModel(id), 32);
      const alpha = image.filter((_, i) => i % 4 === 3);
      const covered = alpha.filter((a) => a > 128).length / alpha.length;
      expect(covered, id).toBeGreaterThan(0.08);
      expect(alpha[0], id).toBe(0); // a transparent corner
      const key = image.join();
      expect(
        seen.get(key),
        `${id} looks like ${seen.get(key)}`,
      ).toBeUndefined();
      seen.set(key, id);
    }
  });

  it("are 128 pixels a side, the model in the middle, seen from its front", () => {
    const image = drawIcon(itemModel("salve"));
    expect(image).toHaveLength(ICON_PIXELS * ICON_PIXELS * 4);
    // the red cross is on the front
    let red = 0;
    for (let i = 0; i < image.length; i += 4) {
      if (image[i] > 120 && image[i + 1] < 90 && image[i + 3] === 255) red++;
    }
    expect(red).toBeGreaterThan(50);
  });
});
