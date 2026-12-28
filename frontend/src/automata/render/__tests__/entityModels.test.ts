import { describe, expect, it } from "vitest";
import {
  BUILDING_IDS,
  BUILDING_SHAPES,
  type Entity,
  entityBoxes,
  portAnchor,
} from "@learn-sdn-hub/automata-core";

import {
  ENTITY_INSTANCE_FLOATS,
  entityColour,
  entityInstances,
  entityModel,
  entityModelKey,
  ghostModel,
  portColour,
} from "../entityModels";
import { PLACEHOLDER_FLOATS } from "../placeholders";

// placeholder models of buildings and their instances (Stage 3 Task 2)

function entity(
  entityId: number,
  kind: Entity["kind"],
  x: number,
  rotation: Entity["rotation"] = 0,
  height = 2,
): Entity {
  return {
    entityId,
    kind,
    cell: { x, y: 4, z: -10 },
    rotation,
    height,
    teamId: 1,
    config: {},
  };
}

describe("entity instances", () => {
  it("draws one instance per entity, grouped by model", () => {
    const entities = [
      entity(1, "furnace", 0),
      entity(2, "furnace", 10, 1),
      entity(3, "woodenSupport", 20, 0, 3),
      entity(4, "woodenSupport", 22, 0, 5),
      entity(5, "lantern", 30, 0, 1),
    ];
    const groups = entityInstances(entities, 100, -100);
    const count = [...groups.values()].reduce(
      (sum, g) => sum + g.data.length / ENTITY_INSTANCE_FLOATS,
      0,
    );
    expect(count).toBe(entities.length);
    expect([...groups.keys()].sort()).toEqual([
      "furnace",
      "lantern",
      "woodenSupport:3",
      "woodenSupport:5",
    ]);
  });

  it("places each at its model's origin, turned by its rotation", () => {
    const [furnace] = entityInstances([entity(1, "furnace", 0, 1)], 100, -100)
      .get("furnace")
      ?.data.reduce<number[][]>((rows, value, i) => {
        if (i % ENTITY_INSTANCE_FLOATS === 0) rows.push([]);
        rows[rows.length - 1].push(value);
        return rows;
      }, []) ?? [[]];
    // the 2 x 2 footprint's bottom centre, from the anchor; a quarter turn
    expect(furnace.slice(0, 4)).toEqual([1 - 100, 4, -9 + 100, Math.PI / 2]);
    // untinted, full size, upright
    expect(furnace.slice(4)).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
  });

  it("draws a cube per kind of item in a pile, on the ground (Task 6)", () => {
    const pile = (items: string[]): Entity => ({
      ...entity(1, "groundPile", 0, 0, 1),
      config: { rise: 128, items },
    });
    const data = (items: string[]) =>
      entityInstances([pile(items)], 0, 0).get("groundPile")?.data ?? [];
    const cubes = data(["wood", "coal", "stoneAxe"]);
    expect(cubes).toHaveLength(3 * ENTITY_INSTANCE_FLOATS);
    const colours = new Set<string>();
    for (let i = 0; i < cubes.length; i += ENTITY_INSTANCE_FLOATS) {
      const [x, y, z] = cubes.slice(i, i + 3);
      expect(y).toBe(4.5); // half a metre above the cell's bottom
      expect(Math.max(Math.abs(x - 0.5), Math.abs(z + 9.5))).toBeLessThan(0.4);
      colours.add(cubes.slice(i + 4, i + 7).join());
    }
    expect(colours.size).toBe(3);
    expect(data([])).toHaveLength(ENTITY_INSTANCE_FLOATS); // never nothing
  });

  it("draws death crates on the ground, wherever each lies (Task 8)", () => {
    const crate = (entityId: number, x: number, rise: number): Entity => ({
      ...entity(entityId, "deathCrate", x, 0, 1),
      config: { rise },
    });
    const groups = entityInstances([crate(1, 0, 64), crate(2, 4, 192)], 0, 0);
    expect(groups.size).toBe(1); // one model
    const { data, config } = groups.get("deathCrate") ?? { data: [] };
    expect([data[1], data[1 + ENTITY_INSTANCE_FLOATS]]).toEqual([4.25, 4.75]);
    const model = entityModel("deathCrate", 1, config);
    const heights = model.filter((_, i) => i % PLACEHOLDER_FLOATS === 1);
    expect(Math.min(...heights)).toBe(0);
  });

  it("draws a planted sapling small and its tree full size (Task 6)", () => {
    const scale = (config: Entity["config"]) =>
      entityInstances(
        [{ ...entity(1, "plantedTree", 0, 0, 4), config }],
        0,
        0,
      ).get("plantedTree")?.data[7];
    expect(scale({ biome: 1, rise: 0 })).toBeLessThan(0.3);
    expect(scale({ biome: 1, rise: 0, grown: true })).toBe(1);
  });

  it("has a model for every building, of whole triangles", () => {
    for (const kind of BUILDING_IDS) {
      const model = entityModel(kind, kind === "woodenSupport" ? 4 : 2, {
        length: 3, // a belt's; buildings have no use for it
        rise: 0,
      });
      expect(model.length % (PLACEHOLDER_FLOATS * 3)).toBe(0);
      expect(model.length).toBeGreaterThan(0);
      expect(entityColour(kind)).toHaveLength(3);
    }
    expect(entityModelKey("furnace", 2)).toBe("furnace");
    expect(entityModelKey("verticalBelt", 7)).toBe("verticalBelt:7");
  });

  it("has a model per shape of belt, at the middle of the whole run", () => {
    const belt = (entityId: number, config: Entity["config"]): Entity => ({
      ...entity(entityId, "beltT1", 0, 3, 1),
      config,
    });
    const groups = entityInstances(
      [
        belt(1, { length: 6, rise: 0 }),
        belt(2, { length: 6, rise: 2 }),
        belt(3, { length: 6, rise: 2, from: 0, to: 4 }),
        belt(4, { length: 6, rise: 2 }),
      ],
      0,
      0,
    );
    expect(groups.size).toBe(3);
    // towards +x: 6 m along x from the cell, 1 m along z
    for (const { data } of groups.values()) {
      expect(data.slice(0, 4)).toEqual([3, 4, -9.5, (3 * Math.PI) / 2]);
    }
    const sizes = [...groups.values()].map(
      ({ kind, height, config }) => entityModel(kind, height, config).length,
    );
    expect(sizes[2]).toBeLessThan(sizes[1]); // cut off
  });

  it("marks every port at its anchor, inputs unlike outputs (#218)", () => {
    const colours = (model: Float32Array, spot: readonly number[]) => {
      const found = new Set<string>();
      for (let i = 0; i < model.length; i += PLACEHOLDER_FLOATS) {
        const [x, y, z] = model.subarray(i, i + 3);
        // a collar stays on its cell's face, close to the wall
        const off = [x - spot[0], y - spot[1], z - spot[2]].map(Math.abs);
        if (Math.max(...off) > 0.5) continue;
        found.add([...model.subarray(i + 6, i + 9)].join());
      }
      return found;
    };
    for (const kind of BUILDING_IDS) {
      const shape = BUILDING_SHAPES[kind];
      const height = shape.heights === null ? shape.size[2] : 4;
      for (const model of [
        entityModel(kind, height),
        ghostModel(kind, height),
      ]) {
        for (const port of shape.ports) {
          const colour = [...Float32Array.from(portColour(port))].join();
          expect(colours(model, portAnchor(shape, port, height))).toContain(
            colour,
          );
        }
      }
    }
    const [fromBehind, fuel, out] = BUILDING_SHAPES.furnace.ports;
    expect(
      new Set([fromBehind, fuel, out].map((port) => portColour(port).join()))
        .size,
    ).toBe(3);
  });

  it("lays every arrow of a sloped belt on its steps", () => {
    for (const rise of [-1, 1, 3]) {
      const config = { length: 11, rise };
      const steps = entityBoxes({ kind: "beltT1", height: 1, config });
      const model = entityModel("beltT1", 1, config);
      const perBox = PLACEHOLDER_FLOATS * 36; // 12 triangles
      const boxes = Array.from({ length: model.length / perBox }, (_, b) => {
        const at = (axis: number) =>
          Array.from(
            { length: 36 },
            (_v, v) => model[b * perBox + v * PLACEHOLDER_FLOATS + axis],
          );
        const [y, z] = [at(1), at(2)];
        return { y: Math.min(...y), z0: Math.min(...z), z1: Math.max(...z) };
      });
      const arrows = boxes.slice(steps.length); // two boxes a metre
      expect(arrows).toHaveLength(2 * 11);
      for (const { y, z0, z1 } of arrows) {
        const under = steps.filter(
          ({ min, max }) => max[2] > z0 + 0.001 && min[2] < z1 - 0.001,
        );
        // neither above the belt nor in it
        expect(y).toBeCloseTo(Math.max(...under.map(({ max }) => max[1])), 4);
      }
    }
  });
});
