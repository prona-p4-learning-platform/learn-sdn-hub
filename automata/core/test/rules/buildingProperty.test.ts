import type { ItemAmount, ItemId } from "../../src/catalog/items";
import { BUILDING_SHAPES, type BuildingId } from "../../src/catalog/shapes";
import { ObjectKind, type WorldObject, objectId } from "../../src/gen/objects";
import { type Rotation } from "../../src/grid/cells";
import { planDrag } from "../../src/grid/drag";
import { type Entity, EntitySet, entityProblem } from "../../src/grid/entities";
import {
  type PlacementWorld,
  placementVerdict,
} from "../../src/grid/placement";
import {
  cutRun,
  isRunKind,
  runConfig,
  runMetreCells,
  runShape,
} from "../../src/grid/runs";
import {
  type Inventory,
  addItems,
  countOf,
  emptyInventory,
} from "../../src/items/inventory";
import { ONE } from "../../src/math/fixed";
import { UNIT } from "../../src/physics/world";
import { pickUpYield } from "../../src/rules/gathering";
import {
  addAll,
  dragCost,
  pay,
  placeCost,
  refundOf,
  runCost,
} from "../../src/rules/costs";
import {
  CRATE_KIND,
  crateConfig,
  crateItems,
  isCrate,
  takeFromCrate,
} from "../../src/rules/crates";

// Property test (Stage 3 Tasks 4 and 5): random place, drag, remove, cut
// and take sequences, seeded so a failure can be run again. After every step the occupancy is
// the one rebuilt from the entities, and no item appears or vanishes:
// what is held, in crates and built equals what the player started with
// and collected, less what a full inventory voided (#99).

const SEQUENCES = 300;
const STEPS = 40;
const KINDS: BuildingId[] = [
  "foundation",
  "workbench",
  "wall",
  "lantern",
  "woodenSupport",
  "furnace",
];
// what the sequences did, so the test knows it covered each case
const seen = {
  placed: 0,
  dragged: 0,
  corners: 0,
  slopes: 0,
  removed: 0,
  cut: 0,
  split: 0,
  crates: 0,
  emptied: 0,
  voided: 0,
};

const ITEMS: ItemId[] = [
  "stoneBrick",
  "wood",
  "stone",
  "woodenBeam",
  "copperSheet",
];

// mulberry32: a small seeded generator for the test only
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// flat ground at 10 m with loose stones and branches on a 16 x 16 m field
function fixture(): PlacementWorld & { objects: WorldObject[] } {
  const objects: WorldObject[] = [];
  for (let i = 0; i < 24; i++) {
    const kind = i % 2 === 0 ? ObjectKind.stone : ObjectKind.branch;
    objects.push({
      id: objectId(kind, 1, 1, i),
      kind,
      x: 64 + ((i * 7) % 16),
      z: 64 + ((i * 11) % 16),
      groundQ: 10 * ONE,
      yaw: 0,
      scale: ONE,
      biome: 0,
      ore: null,
    });
  }
  return {
    radius: 4096,
    objects,
    surfaceHeightQ: () => 10 * ONE,
    depositsIn: () => [],
    objectsIn: (rx, rz) => (rx === 1 && rz === 1 ? objects : []),
  };
}

function tally(
  into: Map<ItemId, number>,
  items: readonly ItemAmount[],
  sign = 1,
) {
  for (const { item, count } of items) {
    into.set(item, (into.get(item) ?? 0) + sign * count);
  }
}

function held(inventory: Inventory): Map<ItemId, number> {
  const counts = new Map<ItemId, number>();
  for (const stack of inventory.slots) {
    if (stack) tally(counts, [stack]);
  }
  return counts;
}

function sameCounts(a: Map<ItemId, number>, b: Map<ItemId, number>): boolean {
  const keys = new Set([...a.keys(), ...b.keys()]);
  return [...keys].every((key) => (a.get(key) ?? 0) === (b.get(key) ?? 0));
}

function occupancyOf(set: EntitySet): string {
  return JSON.stringify(
    set.occupancy
      .entries()
      .sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]),
  );
}

function run(seed: number): void {
  const next = random(seed);
  const pick = <T>(list: readonly T[]): T =>
    list[Math.floor(next() * list.length)];
  const world = fixture();
  const set = new EntitySet();
  const inventory = emptyInventory();
  // what the player started with, plus what was collected, less what was
  // voided: what must be held, in crates or built
  const expected = new Map<ItemId, number>();
  for (const item of ITEMS) {
    const count = 20 + Math.floor(next() * 300);
    const rest = addItems(inventory, item, count);
    tally(expected, [{ item, count: count - rest }]);
  }
  let nextId = 1;
  const eye = { x: 72 * UNIT, y: 12 * UNIT, z: 72 * UNIT };

  const add = (entity: Entity, step: number): void => {
    const problem = entityProblem(entity);
    if (problem !== null || !set.add(entity)) {
      throw new Error(
        `seed ${seed}, step ${step}: ${problem ?? "the verdict let it overlap"}`,
      );
    }
  };
  const collect = (objects: readonly WorldObject[]): void => {
    for (const o of objects) {
      set.harvest(o.id);
      const item = pickUpYield(o);
      if (item === null) continue;
      const voided = addItems(inventory, item.item, item.count);
      seen.voided += voided;
      tally(expected, [{ item: item.item, count: item.count - voided }]);
    }
  };
  // what does not fit goes into a crate at the cell
  const giveBack = (
    items: readonly ItemAmount[],
    cell: Entity["cell"],
    step: number,
  ): void => {
    const rest = addAll(inventory, items);
    if (rest.length === 0) return;
    seen.crates++;
    add(
      {
        entityId: nextId++,
        kind: CRATE_KIND,
        cell,
        rotation: 0,
        height: 1,
        teamId: 1,
        config: crateConfig(rest),
      },
      step,
    );
  };

  for (let step = 0; step < STEPS; step++) {
    const roll = next();
    const standing = [...set.values()];
    const runs = standing.filter((e) => isRunKind(e.kind));
    if (roll < 0.2) {
      // drag a belt, sometimes from a support that stands
      const cell = () => ({
        x: 60 + Math.floor(next() * 24),
        y: 10 + Math.floor(next() * 4),
        z: 60 + Math.floor(next() * 24),
      });
      const supports = standing.filter((e) => e.kind === "woodenSupport");
      const from = cell();
      if (supports.length > 0 && next() < 0.5) {
        const support = pick(supports);
        from.x = support.cell.x;
        from.y = support.cell.y + support.height - 1;
        from.z = support.cell.z;
      }
      const to = cell();
      if (next() < 0.5) to.x = from.x;
      const plan = planDrag(
        { kind: "beltT1", from, to, first: next() < 0.5 ? "x" : "z" },
        { world, entities: set, eye, bodies: [], teamId: 1 },
      );
      if (!plan.ok || !pay(inventory, dragCost(plan.pieces))) continue;
      for (const piece of plan.pieces) {
        add({ ...piece, entityId: nextId++, teamId: 1 }, step);
      }
      collect(plan.collected);
      seen.dragged++;
      if (from.x !== to.x && from.z !== to.z) seen.corners++;
      if (from.y !== to.y) seen.slopes++;
    } else if (roll < 0.3 && runs.length > 0) {
      // cut a metre out of a run
      const run = pick(runs);
      const shape = runShape(run.config);
      if (shape === null) throw new Error("no run");
      const metre = shape.from + Math.floor(next() * (shape.to - shape.from));
      const cell = runMetreCells(run, metre)[0];
      const parts = cutRun(run, metre);
      if (parts === null || !isRunKind(run.kind)) throw new Error("no metre");
      set.remove(run.entityId);
      for (const part of parts) {
        add({ ...run, entityId: nextId++, config: runConfig(part) }, step);
      }
      seen.cut++;
      if (parts.length === 2) seen.split++;
      giveBack(runCost(run.kind, 1), cell, step);
    } else if (roll < 0.55 || standing.length === 0) {
      // place
      const kind = pick(KINDS);
      const height =
        kind === "woodenSupport" ? 1 + Math.floor(next() * 8) : undefined;
      const rotation = Math.floor(next() * 4) as Rotation;
      const verdict = placementVerdict(
        {
          kind,
          cell: {
            x: 60 + Math.floor(next() * 24),
            y: 10,
            z: 60 + Math.floor(next() * 24),
          },
          rotation,
          height,
        },
        { world, entities: set, eye, bodies: [] },
      );
      if (!verdict.ok || !pay(inventory, placeCost(kind, height))) continue;
      const entity: Entity = {
        entityId: nextId++,
        kind,
        cell: verdict.cell,
        rotation,
        height: height ?? BUILDING_SHAPES[kind].size[2],
        teamId: 1,
        config: {},
      };
      seen.placed++;
      add(entity, step);
      collect(verdict.collected);
    } else if (roll < 0.85) {
      // remove a building: its cost back, the rest into a crate
      const buildings = standing.filter((e) => !isCrate(e));
      if (buildings.length === 0) continue;
      const entity = pick(buildings);
      set.remove(entity.entityId);
      seen.removed++;
      const metre = runShape(entity.config)?.from;
      const cell =
        metre === undefined ? entity.cell : runMetreCells(entity, metre)[0];
      giveBack(refundOf(entity), cell, step);
    } else {
      // empty a crate as far as there is room
      const crate = standing.find(isCrate);
      if (crate === undefined) continue;
      const rest = takeFromCrate(inventory, crate);
      set.remove(crate.entityId);
      if (rest.length === 0) seen.emptied++;
      if (rest.length > 0) set.add({ ...crate, config: crateConfig(rest) });
    }

    // the occupancy is the one rebuilt from the entities
    const rebuilt = new EntitySet();
    for (const entity of set.values()) rebuilt.add(entity);
    if (occupancyOf(rebuilt) !== occupancyOf(set)) {
      throw new Error(`seed ${seed}, step ${step}: occupancy differs`);
    }
    // no item appears or vanishes
    const actual = held(inventory);
    for (const entity of set.values()) {
      tally(actual, isCrate(entity) ? crateItems(entity) : refundOf(entity));
    }
    if (!sameCounts(actual, expected)) {
      throw new Error(
        `seed ${seed}, step ${step}: items ${JSON.stringify([...actual])} ` +
          `instead of ${JSON.stringify([...expected])}`,
      );
    }
    // sometimes fill the inventory, so refunds overflow into crates
    if (next() < 0.1) {
      const before = countOf(inventory, "resin");
      addItems(inventory, "resin", 4000);
      tally(expected, [
        { item: "resin", count: countOf(inventory, "resin") - before },
      ]);
    }
  }
}

describe("building: random sequences keep items and occupancy", () => {
  it(`holds for ${SEQUENCES} seeded sequences`, () => {
    for (let seed = 1; seed <= SEQUENCES; seed++) run(seed);
    expect(seen.placed).toBeGreaterThan(1000);
    expect(seen.dragged).toBeGreaterThan(300);
    expect(seen.corners).toBeGreaterThan(50);
    expect(seen.slopes).toBeGreaterThan(50);
    expect(seen.cut).toBeGreaterThan(100);
    expect(seen.split).toBeGreaterThan(50);
    expect(seen.removed).toBeGreaterThan(500);
    expect(seen.crates).toBeGreaterThan(50);
    expect(seen.emptied).toBeGreaterThan(10);
    expect(seen.voided).toBeGreaterThan(0);
  });
});
