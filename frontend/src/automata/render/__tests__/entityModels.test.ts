import { describe, expect, it } from "vitest";
import { BUILDING_IDS, type Entity } from "@learn-sdn-hub/automata-core";

import {
  ENTITY_INSTANCE_FLOATS,
  entityColour,
  entityInstances,
  entityModel,
  entityModelKey,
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

  it("has a model for every building, of whole triangles", () => {
    for (const kind of BUILDING_IDS) {
      const model = entityModel(kind, kind === "woodenSupport" ? 4 : 2);
      expect(model.length % (PLACEHOLDER_FLOATS * 3)).toBe(0);
      expect(model.length).toBeGreaterThan(0);
      expect(entityColour(kind)).toHaveLength(3);
    }
    expect(entityModelKey("furnace", 2)).toBe("furnace");
    expect(entityModelKey("verticalBelt", 7)).toBe("verticalBelt:7");
  });
});
