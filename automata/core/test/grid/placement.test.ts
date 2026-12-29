import { BUILDING_SHAPES, type BuildingId } from "../../src/catalog/shapes";
import { DepositKind } from "../../src/gen/deposits";
import { ObjectKind } from "../../src/gen/objects";
import { type GridCell, type Rotation } from "../../src/grid/cells";
import { type Entity, EntitySet } from "../../src/grid/entities";
import {
  BUILD_REACH,
  type PlacementBody,
  type PlacementContext,
  placementVerdict,
} from "../../src/grid/placement";
import { UNIT } from "../../src/physics/world";
import type { Point } from "../../src/rules/reach";
import { Fixture } from "./worldFixture";

// placement (Stage 3 Task 4): crafted terrain, objects and deposits, one
// rule per case

// eyes standing at (x, z) on ground at 10 m
function eyeAt(x: number, z: number, ground = 10): Point {
  return { x: x * UNIT, y: (ground + 1.6) * UNIT, z: z * UNIT };
}

let world: Fixture;
let entities: EntitySet;
let bodies: PlacementBody[];
let eye: Point;

beforeEach(() => {
  world = new Fixture();
  entities = new EntitySet();
  bodies = [];
  eye = eyeAt(95, 95);
});

function context(): PlacementContext {
  return { world, entities, eye, bodies };
}

function verdict(
  kind: BuildingId,
  cell: GridCell,
  rotation: Rotation = 0,
  height?: number,
) {
  return placementVerdict({ kind, cell, rotation, height }, context());
}

function code(
  kind: BuildingId,
  cell: GridCell,
  rotation: Rotation = 0,
  height?: number,
): string {
  const v = verdict(kind, cell, rotation, height);
  return v.ok ? "ok" : v.code;
}

let nextId = 1;
function place(kind: BuildingId, cell: GridCell, config = {}): Entity {
  const entity: Entity = {
    entityId: nextId++,
    kind,
    cell,
    rotation: 0,
    height: BUILDING_SHAPES[kind].size[2],
    teamId: 1,
    config,
  };
  if (!entities.add(entity)) throw new Error("taken");
  return entity;
}

describe("placement: what players place", () => {
  it.each(["engineLink", "beltT1", "dismantleCrate", "constructor"])(
    "refuses %s",
    (kind) => {
      expect(code(kind as BuildingId, { x: 100, y: 10, z: 100 })).toBe(
        "build.notPlaceable",
      );
    },
  );

  it("accepts vertical belts of 1 to 16 m, stacked on each other (#60)", () => {
    expect(code("verticalBelt", { x: 100, y: 10, z: 100 }, 0, 16)).toBe("ok");
    entities.add({
      entityId: 900,
      kind: "verticalBelt",
      cell: { x: 100, y: 10, z: 100 },
      rotation: 0,
      height: 4,
      teamId: 1,
      config: {},
    });
    expect(
      verdict("verticalBelt", { x: 100, y: 14, z: 100 }, 0, 3),
    ).toMatchObject({ ok: true, cell: { y: 14 } });
  });

  it("lets nothing stand on a belt", () => {
    entities.add({
      entityId: 901,
      kind: "beltT1",
      cell: { x: 100, y: 10, z: 100 },
      rotation: 0,
      height: 1,
      teamId: 1,
      config: { length: 4, rise: 0 },
    });
    // snapped to the ground, where the belt is
    expect(verdict("lantern", { x: 100, y: 11, z: 101 })).toMatchObject({
      ok: false,
      code: "build.occupied",
      cell: { y: 10 },
    });
  });

  it("accepts a workbench on flat ground and snaps it to the ground", () => {
    const v = verdict("workbench", { x: 100, y: 40, z: 100 });
    expect(v).toMatchObject({ ok: true, cell: { x: 100, y: 10, z: 100 } });
  });
});

describe("placement: the ground (#58, #59)", () => {
  it("accepts ground varying by exactly 1 m and refuses more", () => {
    // 0.25 m per metre along x: a wall 4 m wide spans 1 m
    world.height = (x) => 10 + (x - 100) / 4;
    expect(verdict("wall", { x: 100, y: 0, z: 100 })).toMatchObject({
      ok: true,
      cell: { x: 100, y: 10, z: 100 },
    });
    world.height = (x) => 10 + (x - 100) * 0.3;
    expect(code("wall", { x: 100, y: 0, z: 100 })).toBe("build.slope");
  });

  it("snaps to the grid level of the lowest point", () => {
    world.height = (x) => 10.4 + (x - 100) / 4;
    expect(verdict("wall", { x: 100, y: 99, z: 100 })).toMatchObject({
      ok: true,
      cell: { y: 10 },
    });
  });

  it("turns the footprint with the rotation", () => {
    // steep along x: a wall across it is too wide, turned it is 1 m deep
    world.height = (x) => 10 + (x - 100) * 0.6;
    expect(code("wall", { x: 100, y: 0, z: 100 }, 0)).toBe("build.slope");
    expect(code("wall", { x: 100, y: 0, z: 100 }, 1)).toBe("ok");
  });

  it("lets foundations sink partly but not completely", () => {
    world.height = (x) => 10 + (x - 100); // 4 m over a foundation
    // asked at 12: its top at 13 is above the lowest corner (10)
    expect(verdict("foundation", { x: 100, y: 12, z: 100 })).toMatchObject({
      ok: true,
      cell: { y: 12 },
    });
    // the top at 10: inside the terrain everywhere
    expect(code("foundation", { x: 100, y: 9, z: 100 })).toBe("build.buried");
    expect(code("ramp", { x: 100, y: 9, z: 100 })).toBe("build.buried");
  });

  it("lets foundations float and others stand on them", () => {
    place("foundation", { x: 100, y: 15, z: 100 });
    eye = eyeAt(98, 98, 16);
    expect(verdict("foundation", { x: 104, y: 15, z: 100 })).toMatchObject({
      ok: true,
      cell: { y: 15 },
    });
    // on top of the foundation: stays where asked
    expect(verdict("workbench", { x: 101, y: 16, z: 101 })).toMatchObject({
      ok: true,
      cell: { y: 16 },
    });
    // hanging over its edge: on the ground instead
    expect(verdict("workbench", { x: 103, y: 16, z: 101 })).toMatchObject({
      ok: true,
      cell: { y: 10 },
    });
  });
});

describe("placement: objects (#39, #99)", () => {
  it("refuses a standing tree or rock in the footprint", () => {
    world.object(ObjectKind.tree, 101, 101);
    expect(code("foundation", { x: 100, y: 10, z: 100 })).toBe("build.blocked");
    world.objects = [];
    world.object(ObjectKind.rock, 105, 102); // 2 m around: reaches x 103
    expect(code("foundation", { x: 100, y: 10, z: 100 })).toBe("build.blocked");
  });

  it("ignores harvested objects and those beside the footprint", () => {
    const tree = world.object(ObjectKind.tree, 101, 101);
    world.object(ObjectKind.tree, 105, 101); // trunk 0.4 m: clear of x 104
    entities.harvest(tree.id);
    expect(code("foundation", { x: 100, y: 10, z: 100 })).toBe("ok");
  });

  it("collects loose stones and branches", () => {
    const stone = world.object(ObjectKind.stone, 101, 101);
    const branch = world.object(ObjectKind.branch, 103, 103);
    const v = verdict("foundation", { x: 100, y: 10, z: 100 });
    expect(v.ok && v.collected.map((o) => o.id)).toEqual([stone.id, branch.id]);
  });

  it("refuses a tree under a foundation floating above it", () => {
    world.object(ObjectKind.tree, 101, 101); // 4 m trunk
    expect(code("foundation", { x: 100, y: 12, z: 100 })).toBe("build.blocked");
    eye = eyeAt(98, 98, 20);
    expect(code("foundation", { x: 100, y: 20, z: 100 })).toBe("ok");
  });
});

describe("placement: entities and players (#104)", () => {
  it("refuses another entity's cells", () => {
    place("foundation", { x: 100, y: 10, z: 100 });
    expect(code("workbench", { x: 101, y: 11, z: 103 })).toBe("ok"); // on top
    expect(code("foundation", { x: 102, y: 10, z: 102 })).toBe(
      "build.occupied",
    );
  });

  it("refuses where a player's body stands, also the builder's", () => {
    bodies = [{ x: 101 * UNIT, y: 10 * UNIT, z: 101 * UNIT, crouched: false }];
    expect(code("foundation", { x: 100, y: 10, z: 100 })).toBe("build.player");
    // standing 0.3 m beside the edge: clear
    bodies = [
      { x: 104 * UNIT + 77, y: 10 * UNIT, z: 101 * UNIT, crouched: false },
    ];
    expect(code("foundation", { x: 100, y: 10, z: 100 })).toBe("ok");
    // standing on top of where it goes: clear
    bodies = [{ x: 101 * UNIT, y: 11 * UNIT, z: 101 * UNIT, crouched: false }];
    expect(code("foundation", { x: 100, y: 10, z: 100 })).toBe("ok");
  });
});

describe("placement: extractors (#72, #230)", () => {
  it("needs a solid surface deposit under it and snaps onto it", () => {
    expect(code("burnerExtractor", { x: 100, y: 10, z: 100 })).toBe(
      "build.deposit",
    );
    const d = world.deposit(DepositKind.copperOre, 102, 101);
    const v = verdict("burnerExtractor", { x: 101, y: 10, z: 100 });
    expect(v).toMatchObject({
      ok: true,
      cell: { x: 101, y: 10, z: 100 },
      deposit: { id: d.id },
    });
    // asked a cell off: snapped onto the deposit's centre
    expect(verdict("burnerExtractor", { x: 102, y: 10, z: 101 })).toMatchObject(
      { ok: true, cell: { x: 101, z: 100 } },
    );
  });

  it("refuses wells and vents", () => {
    world.deposit(DepositKind.waterWell, 102, 101);
    expect(code("burnerExtractor", { x: 101, y: 10, z: 100 })).toBe(
      "build.deposit",
    );
  });

  it("allows one extractor per deposit", () => {
    const d = world.deposit(DepositKind.stone, 102, 102);
    place("burnerExtractor", { x: 101, y: 10, z: 101 }, { deposit: d.id });
    expect(code("burnerExtractor", { x: 101, y: 10, z: 101 })).toBe(
      "build.depositTaken",
    );
  });
});

describe("placement: bounds and reach (#52, #132)", () => {
  it("refuses beyond the world's radius", () => {
    world.radius = 104;
    eye = eyeAt(70, 0);
    expect(code("foundation", { x: 70, y: 10, z: 0 })).toBe("ok");
    expect(code("foundation", { x: 101, y: 10, z: 0 })).toBe("build.bounds");
  });

  it("refuses above the build ceiling", () => {
    eye = eyeAt(98, 98, 186);
    expect(code("foundation", { x: 100, y: 191, z: 100 })).toBe("ok");
    place("foundation", { x: 100, y: 185, z: 100 });
    expect(code("woodenSupport", { x: 101, y: 186, z: 101 }, 0, 6)).toBe("ok");
    expect(code("woodenSupport", { x: 101, y: 186, z: 101 }, 0, 7)).toBe(
      "build.bounds",
    );
  });

  it("reaches 24 m from the eyes to the footprint", () => {
    const eyeY = 10 * UNIT + 256; // level with the top of a foundation
    eye = { x: 76 * UNIT, y: eyeY, z: 101 * UNIT };
    expect(code("foundation", { x: 100, y: 10, z: 100 })).toBe("ok");
    eye = { x: 76 * UNIT - 1, y: eyeY, z: 101 * UNIT };
    expect(code("foundation", { x: 100, y: 10, z: 100 })).toBe("build.reach");
    expect(BUILD_REACH).toBe(24 * UNIT);
  });
});

describe("placement: lanterns and railings on natural ground (#258)", () => {
  const LANTERN = { x: 100, y: 10, z: 100 };

  it("raises them from their cells to the ground", () => {
    world.height = () => 10.5;
    for (const kind of ["lantern", "railing"] as const) {
      expect(verdict(kind, LANTERN)).toMatchObject({
        ok: true,
        cell: { y: 10 },
        rise: 128,
      });
    }
    expect(verdict("wall", LANTERN)).toMatchObject({ ok: true, rise: 0 });
    world.height = () => 10;
    expect(verdict("lantern", LANTERN)).toMatchObject({ ok: true, rise: 0 });
  });

  it("takes the middle where the ground varies", () => {
    world.height = (x) => 10.25 + (x - 100) / 8; // 0.5 m along a railing
    expect(verdict("railing", LANTERN)).toMatchObject({ rise: 128 });
  });

  it("tells a refused one's height too, for the ghost", () => {
    world.height = () => 10.5;
    eye = eyeAt(60, 95);
    expect(verdict("lantern", LANTERN)).toMatchObject({
      ok: false,
      code: "build.reach",
      rise: 128,
    });
  });

  it("leaves them on the grid on top of a building", () => {
    world.height = () => 10.5;
    place("foundation", LANTERN);
    expect(verdict("lantern", { x: 101, y: 11, z: 101 })).toMatchObject({
      ok: true,
      cell: { y: 11 },
      rise: 0,
    });
  });

  it("keeps them in their cells under something they would reach into", () => {
    world.height = () => 10.5;
    place("foundation", { ...LANTERN, y: 11 });
    expect(verdict("lantern", LANTERN)).toMatchObject({ ok: true, rise: 0 });
  });

  it("refuses where a player stands on the ground above the cell", () => {
    world.height = (x) => 10.75 + (x - 100); // the middle at 11.25
    bodies = [
      { x: 100.5 * UNIT, y: 11.25 * UNIT, z: 100.5 * UNIT, crouched: false },
    ];
    expect(code("lantern", LANTERN)).toBe("build.player");
  });

  it("lets nothing stand on a raised one", () => {
    const above = { ...LANTERN, y: 11 };
    const lantern = place("lantern", LANTERN);
    expect(code("lantern", above)).toBe("ok");
    entities.replace({ ...lantern, config: { rise: 128 } });
    expect(code("lantern", above)).toBe("build.occupied");
  });
});
