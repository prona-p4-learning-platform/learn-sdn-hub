import type { BuildingId } from "../../src/catalog/shapes";
import { ObjectKind } from "../../src/gen/objects";
import {
  type Entity,
  EntitySet,
  entityBounds,
  entityColliders,
} from "../../src/grid/entities";
import { placementVerdict } from "../../src/grid/placement";
import { ONE } from "../../src/math/fixed";
import { eyeOf } from "../../src/rules/reach";
import {
  gatherPlan,
  gatherTargetId,
  parseTargetId,
  plantedYields,
} from "../../src/rules/gathering";
import { refundOf } from "../../src/rules/costs";
import { type PlantVerdict, plantVerdict } from "../../src/rules/planting";
import {
  GROW_MS,
  PLANT_KIND,
  hasGrown,
  isGrownTree,
  parsePlantedId,
  plantedId,
  treeBiome,
} from "../../src/rules/saplings";
import { Fixture } from "../grid/worldFixture";

// planting, growing and felling (Stage 3 Task 6; #41, #72, #83)

const M = 256;

function entity(
  kind: BuildingId,
  x: number,
  y: number,
  z: number,
  config = {},
  height = 1,
): Entity {
  return {
    entityId: 7,
    kind,
    cell: { x, y, z },
    rotation: 0,
    height,
    teamId: 1,
    config,
  };
}

const tree = (config = {}) => entity(PLANT_KIND, 2, 10, 0, config, 4);

let world: Fixture;
let entities: EntitySet;

beforeEach(() => {
  world = new Fixture();
  entities = new EntitySet();
});

// from someone standing at the origin's cell
function plant(x: number, z: number): PlantVerdict {
  const eye = eyeOf(M / 2, 10 * M, M / 2, false);
  return plantVerdict(x, z, { world, entities, eye });
}

describe("growing (#41)", () => {
  it("takes exactly 10 minutes", () => {
    expect(GROW_MS).toBe(600_000);
    expect(hasGrown(1000, 600_999)).toBe(false);
    expect(hasGrown(1000, 601_000)).toBe(true);
  });

  it("is a passable sapling first, then a trunk that blocks", () => {
    const sapling = tree({ rise: 128 });
    expect(isGrownTree(sapling)).toBe(false);
    expect(entityColliders(sapling)).toEqual([]);
    expect(entityBounds(sapling)).toHaveLength(1);
    expect(entityBounds(sapling)[0].minY).toBe(10.5 * ONE);
    const grown = tree({ rise: 128, grown: true });
    expect(isGrownTree(grown)).toBe(true);
    const [trunk] = entityColliders(grown);
    expect(trunk.minY).toBe(10.5 * ONE);
    expect(trunk.maxY).toBe(14 * ONE);
  });

  it("keeps the biome it was planted in", () => {
    expect(treeBiome({ biome: 2 })).toBe(2);
    expect(treeBiome({})).toBe(0);
    expect(treeBiome({ biome: 99 })).toBe(0);
  });
});

describe("planting on natural ground", () => {
  it("stands on the ground's level, as high as the ground lies there", () => {
    world.height = () => 10.25;
    expect(plant(2, 0)).toEqual({
      ok: true,
      cell: { x: 2, y: 10, z: 0 },
      rise: 64,
      collected: [],
    });
  });

  it("is refused on foundations and ramps, and where something stands", () => {
    entities.add(entity("foundation", 1, 10, 0));
    expect(plant(2, 0)).toEqual({ ok: false, code: "plant.ground" });
    entities = new EntitySet();
    entities.add(entity("workbench", 1, 10, 0));
    expect(plant(2, 0)).toEqual({ ok: false, code: "build.occupied" });
    // a belt 3 m up is where the trunk will be
    entities = new EntitySet();
    entities.add(entity("beltT1", 2, 13, -1, { length: 3, rise: 0 }));
    expect(plant(2, 0)).toEqual({ ok: false, code: "build.occupied" });
    expect(plant(3, 0).ok).toBe(true);
  });

  it("is refused under water, on steep ground, out of reach and out of bounds", () => {
    expect(plant(9, 0)).toEqual({ ok: false, code: "build.reach" });
    world.height = (x) => 10 + 2 * x;
    expect(plant(1, 0)).toEqual({ ok: false, code: "build.slope" });
    world.height = () => -0.5;
    expect(plant(1, 0)).toEqual({ ok: false, code: "plant.ground" });
    world.height = () => 10;
    world.radius = 1;
    expect(plant(2, 0)).toEqual({ ok: false, code: "build.bounds" });
  });

  it("needs room from trees and collects loose stones", () => {
    world.object(ObjectKind.tree, 2.2, 0.5);
    expect(plant(2, 0)).toEqual({ ok: false, code: "build.blocked" });
    const stone = world.object(ObjectKind.stone, 2.5, 2.5);
    expect(plant(2, 2)).toMatchObject({ ok: true, collected: [stone] });
  });

  it("carries no building, sapling or tree", () => {
    entities.add(tree({ grown: true }));
    const verdict = placementVerdict(
      { kind: "lantern", cell: { x: 2, y: 14, z: 0 }, rotation: 0 },
      { world, entities, eye: { x: 0, y: 11 * M, z: 0 }, bodies: [] },
    );
    // not on its top: down to the ground, where it stands
    expect(verdict).toMatchObject({ ok: false, code: "build.occupied" });
  });
});

describe("felling a planted tree (#72, #83)", () => {
  it("has a target id of its own", () => {
    expect(plantedId(7)).toBe("planted:7");
    expect(parsePlantedId("planted:7")).toBe(7);
    expect(parsePlantedId("planted:4294967295")).toBe(0xffff_ffff);
    for (const id of [
      "planted:0",
      "planted:07",
      "planted:4294967296",
      "planted:-1",
      "tree:0:0:7",
      "planted:7 ",
    ]) {
      expect([id, parsePlantedId(id)]).toEqual([id, null]);
    }
    expect(parseTargetId("planted:7")).toBeNull();
    expect(gatherTargetId({ kind: "planted", entity: tree() })).toBe(
      "planted:7",
    );
  });

  it("takes the axe and 6 s, and yields as a generated tree", () => {
    const target = { kind: "planted", entity: tree({ grown: true }) } as const;
    expect(gatherPlan(target, null, 1)).toBe("gather.tool");
    expect(gatherPlan(target, "stonePickaxe", 1)).toBe("gather.tool");
    expect(gatherPlan(target, "stoneAxe", 1)).toEqual({
      action: "fell",
      stepMs: 6000,
      yields: plantedYields(7),
      total: 1,
    });
    const saplings = Array.from(
      { length: 400 },
      (_, i) => plantedYields(i + 1)[1].count,
    );
    expect(plantedYields(7)[0]).toEqual({ item: "wood", count: 6 });
    expect(Math.min(...saplings)).toBe(1);
    // a second one for about half of them, so planting pays off
    const second = saplings.filter((n) => n === 2).length;
    expect(second).toBeGreaterThan(150);
    expect(second).toBeLessThan(250);
  });

  it("gives a sapling back when it is dug up, a tree nothing", () => {
    expect(refundOf(tree())).toEqual([{ item: "sapling", count: 1 }]);
    expect(refundOf(tree({ grown: true }))).toEqual([]);
  });
});
