import { regionKey } from "../../src/gen/regions";
import type { Rotation } from "../../src/grid/cells";
import { type Entity, EntitySet, entityCells } from "../../src/grid/entities";
import { Occupancy } from "../../src/grid/occupancy";
import { BUILDING_SHAPES, type BuildingId } from "../../src/catalog/shapes";

// the occupancy map (spec section 12): add, remove and lookup, also across
// region borders, and that it always equals a rebuild from the entities

function entity(
  entityId: number,
  kind: BuildingId,
  x: number,
  y: number,
  z: number,
  rotation: Rotation = 0,
  height?: number,
): Entity {
  return {
    entityId,
    kind,
    cell: { x, y, z },
    rotation,
    height: height ?? BUILDING_SHAPES[kind].size[2],
    teamId: 1,
    config: {},
  };
}

// a small deterministic generator for the property test
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function sorted(entries: [number, number, number, number][]): string[] {
  return entries.map((e) => e.join(",")).sort();
}

describe("occupancy", () => {
  it("finds an entity in every cell, also across region borders", () => {
    const occupancy = new Occupancy();
    // a 4 x 4 foundation over the corner of four regions
    const foundation = entity(7, "foundation", 62, 0, -2);
    expect(occupancy.add(7, entityCells(foundation))).toBe(true);

    expect(occupancy.size).toBe(16);
    for (const [x, z] of [
      [62, -2],
      [65, -2],
      [62, 1],
      [65, 1],
    ]) {
      expect(occupancy.at(x, 0, z)).toBe(7);
    }
    expect(occupancy.at(66, 0, 0)).toBeNull();
    expect(occupancy.at(63, 1, 0)).toBeNull();
    expect(occupancy.at(63, -1, 0)).toBeNull();

    occupancy.remove(7, entityCells(foundation));
    expect(occupancy.size).toBe(0);
    expect(occupancy.at(65, 0, 1)).toBeNull();
  });

  it("refuses overlapping cells and takes nothing then", () => {
    const occupancy = new Occupancy();
    expect(occupancy.add(1, entityCells(entity(1, "wall", 0, 0, 0)))).toBe(
      true,
    );
    const crossing = entityCells(entity(2, "wall", 3, 3, 0, 1));
    expect(occupancy.blocking(crossing)).toBe(1);
    expect(occupancy.add(2, crossing)).toBe(false);
    expect(occupancy.size).toBe(16);
    // removing frees only the cells the entity holds
    occupancy.remove(2, crossing);
    expect(occupancy.size).toBe(16);
  });

  it("refuses cells below bedrock or above the build ceiling", () => {
    const occupancy = new Occupancy();
    expect(occupancy.add(1, [{ x: 0, y: -161, z: 0 }])).toBe(false);
    expect(occupancy.add(1, [{ x: 0, y: 192, z: 0 }])).toBe(false);
    expect(occupancy.add(1, [{ x: 0, y: 191, z: 0 }])).toBe(true);
  });
});

describe("entity set", () => {
  it("keeps entities by region and refuses overlaps", () => {
    const set = new EntitySet();
    expect(set.add(entity(1, "furnace", 63, 0, 0))).toBe(true);
    expect(set.add(entity(2, "furnace", 64, 0, 0))).toBe(false); // overlaps
    expect(set.add(entity(1, "lantern", 100, 0, 0))).toBe(false); // the id
    expect(set.add(entity(3, "lantern", 64, 2, 0))).toBe(true);

    // an entity belongs to the region of its cell
    expect(set.inRegion(regionKey(0, 0)).map((e) => e.entityId)).toEqual([1]);
    expect(set.inRegion(regionKey(1, 0)).map((e) => e.entityId)).toEqual([3]);
    expect(set.blocking(entity(4, "lantern", 64, 1, 1))).toBe(1);

    expect(set.remove(1)?.entityId).toBe(1);
    expect(set.remove(1)).toBeNull();
    expect(set.inRegion(regionKey(0, 0))).toEqual([]);
    expect(set.add(entity(2, "furnace", 64, 0, 0))).toBe(true);
  });

  it("replaces an entity in place or refuses a taken place", () => {
    const set = new EntitySet();
    set.add(entity(1, "woodenSupport", 0, 0, 0, 0, 3));
    set.add(entity(2, "lantern", 0, 5, 0));
    // taller, still free
    expect(set.replace(entity(1, "woodenSupport", 0, 0, 0, 0, 5))).toBe(true);
    expect(set.occupancy.at(0, 4, 0)).toBe(1);
    // into the lantern: refused, nothing changed
    expect(set.replace(entity(1, "woodenSupport", 0, 0, 0, 0, 8))).toBe(false);
    expect(set.get(1)?.height).toBe(5);
    expect(set.replace(entity(9, "lantern", 9, 0, 9))).toBe(false);
  });

  it("forgets a region's entities and harvested objects", () => {
    const set = new EntitySet();
    set.add(entity(1, "lantern", 1, 0, 1));
    set.add(entity(2, "lantern", 70, 0, 1));
    expect(set.harvest("tree:0:0:3")).toBe(true);
    expect(set.harvest("tree:0:0:3")).toBe(false);
    expect(set.harvest("stone:1:0:0")).toBe(true);
    expect(set.harvest("dep:0:0:1")).toBe(false); // no generated object

    set.clearRegion(regionKey(0, 0));
    expect(set.size).toBe(1);
    expect(set.isHarvested("tree:0:0:3")).toBe(false);
    expect(set.harvestedIn(regionKey(1, 0))).toEqual(["stone:1:0:0"]);
    expect(set.occupancy.at(1, 0, 1)).toBeNull();
  });

  it("always holds the occupancy a rebuild from its entities gives", () => {
    const next = random(17);
    const kinds: BuildingId[] = [
      "foundation",
      "wall",
      "furnace",
      "lantern",
      "woodenSupport",
      "assembler",
    ];
    const set = new EntitySet();
    let nextId = 1;
    for (let step = 0; step < 600; step++) {
      const ids = [...set.values()].map((e) => e.entityId);
      const roll = next();
      if (roll < 0.55 || ids.length === 0) {
        const kind = kinds[Math.floor(next() * kinds.length)];
        const height =
          kind === "woodenSupport" ? 1 + Math.floor(next() * 8) : undefined;
        set.add(
          entity(
            nextId++,
            kind,
            Math.floor(next() * 40) + 44, // across x = 64
            Math.floor(next() * 6) - 3,
            Math.floor(next() * 40) - 20, // across z = 0
            Math.floor(next() * 4) as Rotation,
            height,
          ),
        );
      } else if (roll < 0.85) {
        set.remove(ids[Math.floor(next() * ids.length)]);
      } else {
        const old = set.get(ids[Math.floor(next() * ids.length)]) as Entity;
        set.replace({
          ...old,
          cell: { ...old.cell, x: old.cell.x + Math.floor(next() * 3) - 1 },
          rotation: Math.floor(next() * 4) as Rotation,
        });
      }

      const rebuilt = new Occupancy();
      for (const e of set.values()) {
        expect(rebuilt.add(e.entityId, entityCells(e))).toBe(true);
      }
      expect(sorted(set.occupancy.entries())).toEqual(
        sorted(rebuilt.entries()),
      );
    }
    expect(set.size).toBeGreaterThan(10);
  });
});
