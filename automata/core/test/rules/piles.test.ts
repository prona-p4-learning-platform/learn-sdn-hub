import type { ItemAmount } from "../../src/catalog/items";
import type { BuildingId } from "../../src/catalog/shapes";
import type { GridCell } from "../../src/grid/cells";
import { type Entity, EntitySet } from "../../src/grid/entities";
import {
  PILE_KIND,
  type Slots,
  emptySlots,
  slotItems,
} from "../../src/rules/containers";
import { type DropPlan, planDrop } from "../../src/rules/piles";
import { type FieldShape, M, field } from "../physics/field";

// where dropped items go (Stage 3 Task 6; #140, #148, #240)

class Ground {
  readonly entities = new EntitySet();
  readonly slots = new Map<number, Slots>();
  readonly physics;
  private nextId = 1;

  constructor(shape: FieldShape = {}) {
    this.physics = field(shape);
    this.entities.attach(this.physics);
  }

  add(kind: BuildingId, cell: GridCell, config = {}, height = 1): Entity {
    const entity: Entity = {
      entityId: this.nextId++,
      kind,
      cell,
      rotation: 0,
      height,
      teamId: 1,
      config,
    };
    if (!this.entities.add(entity)) throw new Error("occupied");
    return entity;
  }

  pile(cell: GridCell, fill: (slot: number) => Slots[number]): Entity {
    const pile = this.add(PILE_KIND, cell);
    this.slots.set(
      pile.entityId,
      emptySlots(PILE_KIND).map((_, slot) => fill(slot)),
    );
    return pile;
  }

  // drops at the feet (metres)
  drop(x: number, y: number, z: number, ...items: ItemAmount[]): DropPlan {
    return planDrop(items, {
      physics: this.physics,
      entities: this.entities,
      feet: { x: x * M, y: y * M, z: z * M },
      slotsOf: (id) => this.slots.get(id) ?? null,
    });
  }
}

const wood = (count: number): ItemAmount => ({ item: "wood", count });
const stone = (count: number): ItemAmount => ({ item: "stone", count });

function ok(plan: DropPlan): Extract<DropPlan, { ok: true }> {
  if (!plan.ok) throw new Error(plan.code);
  return plan;
}

describe("dropping (#140)", () => {
  it("starts a pile in the player's own cell", () => {
    const plan = ok(new Ground().drop(5.9, 0, -3.2, wood(30)));
    expect(plan.into).toEqual([]);
    expect(plan.start).toMatchObject([
      { cell: { x: 5, y: 0, z: -4 }, rise: 0 },
    ]);
    expect(plan.start[0].slots).toHaveLength(40);
    expect(slotItems(plan.start[0].slots)).toEqual([wood(30)]);
  });

  it("lies on the ground, not on the grid", () => {
    const plan = ok(
      new Ground({ height: () => 7.25 }).drop(0.5, 7.25, 0.5, wood(1)),
    );
    expect(plan.start).toMatchObject([
      { cell: { x: 0, y: 7, z: 0 }, rise: 64 },
    ]);
  });

  it("falls to the ground from a jump, but not from high up", () => {
    const ground = new Ground();
    expect(ok(ground.drop(0.5, 1.2, 0.5, wood(1))).start[0].cell.y).toBe(0);
    expect(ground.drop(0.5, 8, 0.5, wood(1))).toEqual({
      ok: false,
      code: "container.noRoom",
    });
  });

  it("adds to the pile that lies there, on stacks of the item first", () => {
    const ground = new Ground();
    const pile = ground.pile({ x: 0, y: 0, z: 0 }, (slot) =>
      slot === 2 ? { item: "wood", count: 90 } : null,
    );
    const plan = ok(ground.drop(0.5, 0, 0.5, wood(30)));
    expect(plan.start).toEqual([]);
    expect(plan.into.map((p) => p.entityId)).toEqual([pile.entityId]);
    expect(plan.into[0].slots[2]).toEqual({ item: "wood", count: 100 });
    expect(plan.into[0].slots[0]).toEqual({ item: "wood", count: 20 });
    // the plan changes nothing itself
    expect(ground.slots.get(pile.entityId)?.[0]).toBeNull();
  });

  it("starts a new pile in the next free cell once one holds 40 stacks (#148)", () => {
    const ground = new Ground();
    ground.pile({ x: 0, y: 0, z: 0 }, () => ({ item: "stone", count: 100 }));
    const plan = ok(ground.drop(0.5, 0, 0.5, wood(5)));
    expect(plan.into).toEqual([]);
    expect(plan.start).toHaveLength(1);
    const { cell, slots } = plan.start[0];
    expect(Math.abs(cell.x) + Math.abs(cell.z)).toBe(1);
    expect(slotItems(slots)).toEqual([wood(5)]);
  });

  it("splits a stack between a nearly full pile and a new one", () => {
    const ground = new Ground();
    const pile = ground.pile({ x: 0, y: 0, z: 0 }, (slot) => ({
      item: "stone",
      count: slot === 0 ? 70 : 100,
    }));
    const plan = ok(ground.drop(0.5, 0, 0.5, stone(50), wood(5)));
    expect(plan.into).toMatchObject([{ entityId: pile.entityId }]);
    expect(plan.into[0].slots[0]).toEqual({ item: "stone", count: 100 });
    expect(slotItems(plan.start[0].slots)).toEqual([stone(20), wood(5)]);
  });

  it("passes over cells a building takes, and stands on foundations", () => {
    const ground = new Ground();
    ground.add("foundation", { x: -2, y: 0, z: -2 });
    expect(ok(ground.drop(0.5, 1, 0.5, wood(1))).start).toMatchObject([
      { cell: { x: 0, y: 1, z: 0 }, rise: 0 },
    ]);
    // on a belt the player's cell is the belt's
    const belt = ground.add(
      "beltT1",
      { x: 10, y: 0, z: 0 },
      { length: 5, rise: 0 },
    );
    const { cell } = ok(ground.drop(10.5, 0.49, 2.5, wood(1))).start[0];
    expect(ground.entities.occupancy.at(cell.x, cell.y, cell.z)).toBeNull();
    expect(cell.x).not.toBe(belt.cell.x);
  });

  it("finds no room where no one could stand to pick it up", () => {
    // a shaft of one cell in solid rock, its floor taken by a lantern
    const ground = new Ground({
      solid: (x, _y, z) => x < 0 || x > 1 || z < 0 || z > 1,
    });
    ground.add("lantern", { x: 0, y: 0, z: 0 });
    expect(ground.drop(0.5, 1, 0.5, wood(1)).ok).toBe(true); // on the lantern
    ground.pile({ x: 0, y: 1, z: 0 }, () => ({ item: "stone", count: 100 }));
    expect(ground.drop(0.5, 1, 0.5, wood(1))).toEqual({
      ok: false,
      code: "container.noRoom",
    });
  });

  it("drops nothing for no items", () => {
    expect(new Ground().drop(0.5, 0, 0.5)).toEqual({
      ok: true,
      into: [],
      start: [],
    });
  });
});
