import { GRID_MAX_Y, type Rotation } from "../../src/grid/cells";
import {
  type Entity,
  EntitySet,
  entityCells,
  entityColliders,
  entityProblem,
} from "../../src/grid/entities";
import {
  MAX_RUN_CELLS,
  cutRun,
  runConfig,
  runEnds,
  runHeading,
  runMetreAt,
  runMetreCells,
  runShape,
} from "../../src/grid/runs";
import { ONE } from "../../src/math/fixed";
import { refundOf } from "../../src/rules/costs";

// Runs (Stage 3 Task 5; #60, #75, #167, #216, #226, #238): one entity per
// stretch between two anchors, its geometry in the configuration

function belt(
  length: number,
  rise = 0,
  rotation: Rotation = 0,
  cut: { from?: number; to?: number } = {},
): Entity {
  return {
    entityId: 1,
    kind: "beltT1",
    cell: { x: 100, y: 10, z: 100 },
    rotation,
    height: 1,
    teamId: 1,
    config: { length, rise, ...cut },
  };
}

describe("a run's configuration", () => {
  it("reads whole and cut runs, and writes them back", () => {
    expect(runShape({ length: 6, rise: 2 })).toEqual({
      length: 6,
      rise: 2,
      from: 0,
      to: 6,
    });
    const cut = { length: 6, rise: 2, from: 1, to: 4 };
    expect(runShape(cut)).toEqual(cut);
    expect(runConfig({ length: 6, rise: 2, from: 0, to: 6 })).toEqual({
      length: 6,
      rise: 2,
    });
    expect(runConfig(cut)).toEqual(cut);
  });

  it("is at most 16 m from anchor to anchor and rises at most 1:2 (#60)", () => {
    expect(MAX_RUN_CELLS).toBe(15);
    expect(entityProblem(belt(15))).toBeNull();
    expect(entityProblem(belt(16))).toBe("config");
    expect(entityProblem(belt(0))).toBe("config");
    expect(entityProblem(belt(6, 3))).toBeNull();
    expect(entityProblem(belt(6, -3))).toBeNull();
    expect(entityProblem(belt(6, 4))).toBe("config");
    expect(entityProblem(belt(1, 1))).toBe("config");
  });

  it.each([
    [{}],
    [{ length: "6", rise: 0 }],
    [{ length: 6 }],
    [{ length: 6, rise: 0.5 }],
    [{ length: 6, rise: 0, from: 3, to: 3 }],
    [{ length: 6, rise: 0, from: -1 }],
    [{ length: 6, rise: 0, to: 7 }],
  ])("refuses %j", (config) => {
    expect(runShape(config)).toBeNull();
    expect(entityProblem({ ...belt(6), config })).toBe("config");
  });

  it("stays below the build ceiling", () => {
    const at = (y: number, rise: number) => {
      const entity = belt(4, rise);
      return entityProblem({ ...entity, cell: { ...entity.cell, y } });
    };
    expect(at(GRID_MAX_Y - 1, 0)).toBeNull();
    expect(at(GRID_MAX_Y, 0)).toBe("cell");
    // the end stands 2 m higher
    expect(at(GRID_MAX_Y - 3, 2)).toBeNull();
    expect(at(GRID_MAX_Y - 2, 2)).toBe("cell");
  });
});

describe("a run's cells", () => {
  it("are the row between its anchors, in the direction of flow", () => {
    expect(runHeading(0)).toBe("+z");
    expect(runMetreCells(belt(3), 0)).toEqual([{ x: 100, y: 10, z: 100 }]);
    expect(runMetreCells(belt(3), 2)).toEqual([{ x: 100, y: 10, z: 102 }]);
    // turned twice it flows towards -z: its start is the far end
    expect(runMetreCells(belt(3, 0, 2), 0)).toEqual([
      { x: 100, y: 10, z: 102 },
    ]);
    expect(runHeading(1)).toBe("-x");
    expect(runMetreCells(belt(3, 0, 1), 0)).toEqual([
      { x: 102, y: 10, z: 100 },
    ]);
    expect(runHeading(3)).toBe("+x");
    expect(runMetreCells(belt(3, 0, 3), 0)).toEqual([
      { x: 100, y: 10, z: 100 },
    ]);
  });

  it("of a slope take every cell the belt and its items pass", () => {
    const rows = (entity: Entity) =>
      Array.from({ length: 4 }, (_, i) =>
        runMetreCells(entity, i).map(({ y }) => y),
      );
    // 10.5 to 12.5 over 4 m, items 0.4 m tall on it
    expect(rows(belt(4, 2))).toEqual([
      [10, 11],
      [10, 11],
      [11, 12],
      [11, 12],
    ]);
    // falling: the start is the high end
    expect(rows(belt(4, -2))).toEqual([
      [11, 12],
      [11, 12],
      [10, 11],
      [10, 11],
    ]);
  });

  it("of a cut run are only those left", () => {
    expect(entityCells(belt(6, 0, 0, { from: 2, to: 4 }))).toEqual([
      { x: 100, y: 10, z: 102 },
      { x: 100, y: 10, z: 103 },
    ]);
  });

  it("find their metre again", () => {
    for (const rotation of [0, 1, 2, 3] as const) {
      const run = belt(6, -3, rotation, { from: 1, to: 5 });
      for (let i = 1; i < 5; i++) {
        for (const cell of runMetreCells(run, i)) {
          expect(runMetreAt(run, cell)).toBe(i);
        }
      }
      expect(runMetreAt(run, runMetreCells(belt(6, -3, rotation), 0)[0])).toBe(
        null,
      );
    }
  });

  it("are found by the entity set across regions", () => {
    const set = new EntitySet();
    const run = { ...belt(15), cell: { x: 100, y: 10, z: 120 } };
    expect(set.add(run)).toBe(true); // z 120 to 134: over the border at 128
    expect(set.occupancy.at(100, 10, 134)).toBe(1);
    const box = {
      minX: 99,
      minY: 0,
      minZ: 132,
      maxX: 101,
      maxY: 20,
      maxZ: 133,
    };
    expect(set.collidersIn(box)).toHaveLength(1);
    set.remove(1);
    expect(set.occupancy.size).toBe(0);
  });
});

describe("a run's ends", () => {
  it("are the first and last cells at their anchors' levels", () => {
    expect(runEnds(belt(4, 2))).toEqual({
      start: { x: 100, y: 10, z: 100 },
      end: { x: 100, y: 12, z: 103 },
    });
    expect(runEnds(belt(4, -2))).toEqual({
      start: { x: 100, y: 12, z: 100 },
      end: { x: 100, y: 10, z: 103 },
    });
  });

  it("of a cut run: anywhere on a level one, only the old ones on a slope", () => {
    expect(runEnds(belt(6, 0, 0, { from: 2, to: 4 }))).toEqual({
      start: { x: 100, y: 10, z: 102 },
      end: { x: 100, y: 10, z: 103 },
    });
    expect(runEnds(belt(6, 2, 0, { from: 0, to: 4 }))).toEqual({
      start: { x: 100, y: 10, z: 100 },
      end: null,
    });
  });
});

describe("what a run collides with (#216)", () => {
  const SINK = 1 / 256; // walked on a hair under the surface (RUN_TOP)
  const top = (entity: Entity) =>
    entityColliders(entity).map((c) => c.maxY / ONE + SINK);

  it("is a flat belt at half a metre, 0.25 m thick", () => {
    expect(entityColliders(belt(4))).toEqual([
      {
        kind: "box",
        minX: 100.125 * ONE,
        minY: (10.25 - SINK) * ONE,
        minZ: 100 * ONE,
        maxX: 100.875 * ONE,
        maxY: (10.5 - SINK) * ONE,
        maxZ: 104 * ONE,
      },
    ]);
  });

  it("rises in steps a body walks up, between its anchors' surfaces", () => {
    const steps = top(belt(4, 2));
    expect(steps).toHaveLength(16);
    expect(steps[0]).toBe(10.625);
    expect(steps.at(-1)).toBe(12.5);
    expect(Math.max(...top(belt(4, -2)))).toBe(12.5);
  });

  it("has whole numbers whatever the slope, and only what is left", () => {
    for (const [length, rise] of [
      [15, 7],
      [7, -3],
      [11, 1],
    ]) {
      const whole = belt(length, rise, 3);
      const part = belt(length, rise, 3, { from: 2, to: 5 });
      for (const c of [...entityColliders(whole), ...entityColliders(part)]) {
        for (const v of [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ]) {
          expect(Number.isInteger(v)).toBe(true);
        }
      }
      const xs = entityColliders(part).flatMap((c) => [c.minX, c.maxX]);
      expect(Math.min(...xs)).toBe(102 * ONE);
      expect(Math.max(...xs)).toBe(105 * ONE);
    }
  });
});

describe("cutting a metre out (#75, #238)", () => {
  it("leaves two runs, one, or none", () => {
    const parts = (entity: Entity, metre: number) => cutRun(entity, metre);
    expect(parts(belt(6, 2), 2)).toEqual([
      { length: 6, rise: 2, from: 0, to: 2 },
      { length: 6, rise: 2, from: 3, to: 6 },
    ]);
    expect(parts(belt(6), 0)).toEqual([{ length: 6, rise: 0, from: 1, to: 6 }]);
    expect(parts(belt(6), 5)).toEqual([{ length: 6, rise: 0, from: 0, to: 5 }]);
    expect(parts(belt(1), 0)).toEqual([]);
    // a metre that is not there
    expect(parts(belt(6, 0, 0, { from: 2, to: 4 }), 1)).toBeNull();
    expect(parts(belt(6), 6)).toBeNull();
  });

  it("refunds a copper sheet per metre left (#4)", () => {
    expect(refundOf(belt(6))).toEqual([{ item: "copperSheet", count: 6 }]);
    expect(refundOf(belt(6, 0, 0, { from: 2, to: 4 }))).toEqual([
      { item: "copperSheet", count: 2 },
    ]);
  });
});
