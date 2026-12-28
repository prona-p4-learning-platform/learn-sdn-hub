import { BUILDING_SHAPES, type BuildingId } from "../../src/catalog/shapes";
import { ObjectKind } from "../../src/gen/objects";
import type { GridCell } from "../../src/grid/cells";
import {
  type DragContext,
  type DragPlan,
  MAX_DRAG,
  type PlannedPiece,
  clearLevel,
  planDrag,
} from "../../src/grid/drag";
import { type Entity, EntitySet, entityProblem } from "../../src/grid/entities";
import type { PlacementBody } from "../../src/grid/placement";
import { runEnds } from "../../src/grid/runs";
import { supportColumn } from "../../src/grid/supports";
import { UNIT } from "../../src/physics/world";
import { dragCost } from "../../src/rules/costs";
import type { Point } from "../../src/rules/reach";
import { Fixture } from "./worldFixture";

// Dragging a belt (Stage 3 Task 5; #52, #60, #61, #98, #216, #226, #236,
// #239): crafted terrain and buildings, one rule per case. The ground is
// at 10 m unless a case says otherwise.

let world: Fixture;
let entities: EntitySet;
let bodies: PlacementBody[];
let eye: Point;
let nextId: number;

const at = (x: number, y: number, z: number): GridCell => ({ x, y, z });

beforeEach(() => {
  world = new Fixture();
  entities = new EntitySet();
  bodies = [];
  nextId = 1;
  lookFrom(100, 100);
});

function lookFrom(x: number, z: number, ground = 10): void {
  eye = { x: x * UNIT, y: (ground + 1.6) * UNIT, z: z * UNIT };
}

function context(): DragContext {
  return { world, entities, eye, bodies, teamId: 1 };
}

function add(
  kind: BuildingId,
  cell: GridCell,
  options: Partial<Entity> = {},
): Entity {
  const entity: Entity = {
    entityId: nextId++,
    kind,
    cell,
    rotation: 0,
    height: BUILDING_SHAPES[kind].size[2],
    teamId: 1,
    config: {},
    ...options,
  };
  if (!entities.add(entity)) throw new Error(`taken: ${kind}`);
  return entity;
}

function drag(from: GridCell, to: GridCell, first: "x" | "z" = "x"): DragPlan {
  return planDrag({ kind: "beltT1", from, to, first }, context());
}

function code(from: GridCell, to: GridCell, first: "x" | "z" = "x"): string {
  const plan = drag(from, to, first);
  return plan.ok ? "ok" : plan.code;
}

function pieces(plan: DragPlan): PlannedPiece[] {
  if (!plan.ok) throw new Error(plan.code);
  return plan.pieces;
}

const supports = (plan: DragPlan) =>
  pieces(plan).filter((p) => p.kind === "woodenSupport");
const runs = (plan: DragPlan) =>
  pieces(plan).filter((p) => p.kind === "beltT1");

// places the plan as the server does
function build(plan: DragPlan): Entity[] {
  return pieces(plan).map((piece) => {
    const entity: Entity = { entityId: nextId++, teamId: 1, ...piece };
    expect(entityProblem(entity)).toBeNull();
    if (!entities.add(entity)) throw new Error("the plan let it overlap");
    return entity;
  });
}

describe("supports (#53, #55, #60, #216)", () => {
  const column = (x: number, y: number, z: number) =>
    supportColumn(context(), x, z, y);

  it("carry the belt through their top cell, from the ground up", () => {
    expect(column(100, 10, 100)).toEqual({
      ok: true,
      pieces: [{ cell: at(100, 10, 100), height: 1 }],
    });
    expect(column(100, 17, 100)).toEqual({
      ok: true,
      pieces: [{ cell: at(100, 10, 100), height: 8 }],
    });
  });

  it("stack above 8 m", () => {
    expect(column(100, 27, 100)).toEqual({
      ok: true,
      pieces: [
        { cell: at(100, 10, 100), height: 8 },
        { cell: at(100, 18, 100), height: 8 },
        { cell: at(100, 26, 100), height: 2 },
      ],
    });
  });

  it("stand on foundations, but not on belts", () => {
    add("foundation", at(100, 12, 100));
    expect(column(101, 15, 101)).toEqual({
      ok: true,
      pieces: [{ cell: at(101, 13, 101), height: 3 }],
    });
    add("beltT1", at(110, 11, 100), { config: { length: 3, rise: 0 } });
    expect(column(110, 15, 101)).toEqual({ ok: false, code: "build.occupied" });
  });

  it("refuse a level in the ground and ground varying by over 1 m", () => {
    expect(column(100, 9, 100)).toEqual({ ok: false, code: "build.buried" });
    world.height = (x) => 10 + (x - 100) * 1.5;
    expect(column(100, 15, 100)).toEqual({ ok: false, code: "build.slope" });
  });
});

describe("a straight drag", () => {
  it("runs level from a furnace's output to a support 16 m away, not 17", () => {
    // the furnace's output: its front (+z), the cell at its lower x
    add("furnace", at(100, 10, 100));
    add("woodenSupport", at(100, 10, 117)); // 16 m from the port's cell
    add("woodenSupport", at(100, 10, 118));
    const plan = drag(at(100, 10, 101), at(100, 10, 117));
    expect(pieces(plan)).toEqual([
      {
        kind: "beltT1",
        cell: at(100, 10, 102),
        rotation: 0,
        height: 1,
        config: { length: 15, rise: 0 },
      },
    ]);
    // 17 m needs a support of its own in between
    entities.remove(2);
    const longer = drag(at(100, 10, 101), at(100, 10, 118));
    expect(supports(longer)).toHaveLength(1);
    expect(runs(longer).map((r) => r.config.length)).toEqual([8, 7]);
  });

  it("puts supports at free ends and at most 16 m apart", () => {
    lookFrom(140, 100);
    const plan = drag(at(100, 10, 100), at(140, 10, 100));
    const xs = supports(plan).map((p) => p.cell.x);
    expect(xs).toEqual([100, 113, 127, 140]);
    expect(runs(plan).map((r) => r.config.length)).toEqual([12, 13, 12]);
    expect(runs(plan).every((r) => r.rotation === 3)).toBe(true); // +x
  });

  it("costs its supports and a copper sheet per metre (#61)", () => {
    lookFrom(140, 100);
    const plan = drag(at(100, 10, 100), at(140, 10, 100));
    expect(dragCost(pieces(plan))).toEqual([
      { item: "wood", count: 8 },
      { item: "copperSheet", count: 37 },
    ]);
  });

  it("uses the supports that already stand on the line", () => {
    lookFrom(120, 100);
    add("woodenSupport", at(108, 10, 100));
    const plan = drag(at(100, 10, 100), at(120, 10, 100));
    expect(supports(plan).map((p) => p.cell.x)).toEqual([100, 120]);
    expect(runs(plan).map((r) => r.config.length)).toEqual([7, 11]);
  });

  it("needs a metre between its anchors, and at most 128 m in all", () => {
    expect(code(at(100, 10, 100), at(100, 10, 100))).toBe("build.short");
    expect(code(at(100, 10, 100), at(101, 10, 100))).toBe("build.short");
    expect(code(at(100, 10, 100), at(102, 10, 100))).toBe("ok");
    lookFrom(100 + MAX_DRAG, 100);
    expect(MAX_DRAG).toBe(128);
    expect(code(at(100, 10, 100), at(228, 10, 100))).toBe("ok");
    expect(code(at(99, 10, 100), at(228, 10, 100))).toBe("build.long");
  });

  it("needs only its end within reach (#236)", () => {
    lookFrom(160, 100);
    expect(code(at(100, 10, 100), at(160, 10, 100))).toBe("ok");
    expect(code(at(160, 10, 100), at(100, 10, 100))).toBe("build.reach");
  });
});

describe("slopes (#60, #226)", () => {
  it("rise at most 1 m per 2 m of belt", () => {
    // 6 m of belt between supports 7 m apart
    expect(code(at(100, 10, 100), at(107, 13, 100))).toBe("ok");
    expect(code(at(100, 10, 100), at(107, 14, 100))).toBe("build.steep");
    const plan = drag(at(107, 13, 100), at(100, 10, 100));
    expect(runs(plan)[0]).toMatchObject({
      cell: at(101, 10, 100),
      rotation: 1, // towards -x
      config: { length: 6, rise: -3 },
    });
  });

  it("spread over a long drag, whose supports grow with it", () => {
    lookFrom(130, 100);
    const plan = drag(at(100, 10, 100), at(130, 16, 100));
    expect(supports(plan).map((p) => p.height)).toEqual([1, 4, 7]);
    expect(runs(plan).map((r) => r.config.rise)).toEqual([3, 3]);
  });

  it("lift automatic supports over a rise in the ground", () => {
    lookFrom(130, 100);
    // a 2 m high bank from x 112 to 118
    world.height = (x) => (x >= 112 && x <= 118 ? 12 : 10);
    const plan = drag(at(100, 10, 100), at(130, 10, 100));
    const middle = supports(plan)[1];
    expect(middle.cell.x).toBe(115);
    expect(middle.cell.y + middle.height).toBeGreaterThanOrEqual(13);
    for (const run of runs(plan)) {
      expect(Math.abs(Number(run.config.rise)) * 2).toBeLessThanOrEqual(
        Number(run.config.length),
      );
    }
  });

  // buildings sink to the grid level below the ground (#58), so on ground
  // at 8.8 m a port's belt starts at 8.5 m
  describe("on ground between two grid levels", () => {
    it("come out of the ground from a sunken port, and stay out", () => {
      world.height = () => 8.8;
      lookFrom(100, 138, 9);
      add("furnace", at(100, 8, 100)); // output at z 101
      add("woodenChest", at(100, 8, 139));
      const plan = drag(at(100, 8, 101), at(100, 8, 139));
      expect(supports(plan).map((p) => [p.cell.y, p.height])).toEqual([
        [8, 2],
        [8, 2],
      ]);
      expect(runs(plan).map((r) => r.config.rise)).toEqual([1, 0, -1]);
    });

    it("follow it down to a lower building", () => {
      // as the first deposit of the browser check: 8.8 m, falling to 6.6
      world.height = (_, z) =>
        Math.max(6.6, Math.min(8.8, 8.8 - (z - 110) / 4));
      lookFrom(100, 130, 7);
      add("furnace", at(100, 8, 100));
      add("furnace", at(100, 6, 135)); // input at z 135
      const plan = drag(at(100, 8, 101), at(100, 6, 135));
      expect(supports(plan)).toHaveLength(2);
      // out of the ground at each support, at most a grid level above it
      for (const { cell, height } of supports(plan)) {
        const surface = cell.y + height - 0.5;
        const ground = world.height(cell.x, cell.z);
        expect(surface).toBeGreaterThanOrEqual(ground);
        expect(surface).toBeLessThan(ground + 1.5);
      }
    });

    it("go over a flat place that ends in a fall", () => {
      // level for 3 m past the port, then down 2.2 m within 7 m: ground
      // below the port, but above a belt that falls to the first support
      world.height = (_, z) =>
        z <= 105 ? 8.8 : Math.max(6.6, 8.8 - (z - 105) * 0.35);
      lookFrom(100, 130, 7);
      add("furnace", at(100, 8, 100));
      add("furnace", at(100, 6, 135));
      const plan = drag(at(100, 8, 101), at(100, 6, 135));
      expect(plan.ok ? "ok" : plan.code).toBe("ok");
      expect(supports(plan)).toHaveLength(2);
      expect(supports(plan).every((p) => p.height <= 3)).toBe(true);
    });

    it("start on free ground at the level that shows them", () => {
      world.height = () => 8.8;
      expect(clearLevel(world, 100, 100)).toBe(9);
      world.height = () => 8.5;
      expect(clearLevel(world, 100, 100)).toBe(8);
      world.height = () => 8;
      expect(clearLevel(world, 100, 100)).toBe(8);
    });
  });

  it("lift the support next to a fixed anchor just enough", () => {
    // a bank right after the start, which only the far end can clear
    lookFrom(120, 100);
    world.height = (x) => (x >= 104 && x <= 116 ? 12 : 10);
    const plan = drag(at(100, 11, 100), at(130, 11, 100));
    const [, middle] = supports(plan);
    expect(middle.cell.y + middle.height - 1).toBeLessThanOrEqual(14);
  });

  it("refuse a belt through the ground between two anchors", () => {
    world.height = (x) => (x >= 104 && x <= 106 ? 12 : 10);
    expect(code(at(100, 10, 100), at(110, 10, 100))).toBe("build.buried");
  });
});

describe("corners (#226, #236)", () => {
  it("turn once, at a support, x or z first", () => {
    const x = drag(at(100, 10, 100), at(106, 10, 108), "x");
    expect(supports(x).map((p) => p.cell)).toEqual([
      at(100, 10, 100),
      at(106, 10, 100),
      at(106, 10, 108),
    ]);
    expect(runs(x).map((r) => r.rotation)).toEqual([3, 0]);
    const z = drag(at(100, 10, 100), at(106, 10, 108), "z");
    expect(supports(z)[1].cell).toEqual(at(100, 10, 108));
    expect(runs(z).map((r) => r.rotation)).toEqual([0, 3]);
  });

  it("use a support that already stands at the corner", () => {
    add("woodenSupport", at(106, 10, 100));
    const plan = drag(at(100, 10, 100), at(106, 10, 108), "x");
    expect(supports(plan)).toHaveLength(2);
  });

  it("need a metre of belt on both sides", () => {
    expect(code(at(100, 10, 100), at(101, 10, 108), "x")).toBe("build.short");
  });
});

describe("ports (#98, #217)", () => {
  it("are left through their own face only", () => {
    add("furnace", at(100, 10, 100)); // output at x 100, front +z
    expect(code(at(100, 10, 101), at(100, 10, 106))).toBe("ok");
    // sideways, and from a cell without a port
    expect(code(at(100, 10, 101), at(94, 10, 101))).toBe("build.anchor");
    expect(code(at(101, 10, 101), at(101, 10, 106))).toBe("build.anchor");
  });

  it("decide the direction of flow, whichever end is clicked first", () => {
    add("furnace", at(100, 10, 100));
    add("woodenChest", at(100, 10, 107)); // input on its back (-z)
    const plan = drag(at(100, 10, 101), at(100, 10, 107));
    expect(runs(plan)[0].rotation).toBe(0);
    const back = drag(at(100, 10, 107), at(100, 10, 101));
    expect(runs(back)).toEqual(runs(plan));
  });

  it("refuse two outputs or two inputs", () => {
    add("furnace", at(100, 10, 100));
    add("furnace", at(99, 10, 107), { rotation: 2 }); // its output faces -z
    expect(code(at(100, 10, 101), at(100, 10, 107))).toBe("build.anchor");
  });

  it("of another team are refused", () => {
    add("furnace", at(100, 10, 100));
    add("woodenChest", at(100, 10, 107), { teamId: 2 });
    expect(code(at(100, 10, 101), at(100, 10, 107))).toBe("protected");
    add("woodenSupport", at(110, 10, 100), { teamId: 2 });
    expect(code(at(110, 10, 100), at(116, 10, 100))).toBe("protected");
  });

  it("take vertical belts at the bottom and give at the top", () => {
    add("verticalBelt", at(100, 10, 106), { height: 5 });
    expect(code(at(100, 10, 100), at(100, 10, 106))).toBe("ok");
    expect(code(at(100, 14, 106), at(100, 14, 112))).toBe("ok");
    expect(code(at(100, 14, 100), at(100, 14, 106))).toBe("build.anchor");
  });
});

describe("supports that carry a belt", () => {
  it("take one belt in and one out", () => {
    build(drag(at(100, 10, 100), at(106, 10, 100)));
    // out of its end, and into its start, but no second of either
    expect(code(at(106, 10, 100), at(106, 10, 106))).toBe("ok");
    expect(code(at(100, 10, 94), at(100, 10, 100))).toBe("ok");
    expect(code(at(106, 10, 94), at(106, 10, 100))).toBe("build.taken");
    expect(code(at(100, 10, 100), at(100, 10, 106))).toBe("build.taken");
    build(drag(at(106, 10, 100), at(106, 10, 106)));
    expect(code(at(106, 10, 100), at(112, 10, 100))).toBe("build.taken");
  });

  it("connect again when put back (#239)", () => {
    const [first] = build(drag(at(100, 10, 100), at(106, 10, 100)));
    build(drag(at(100, 10, 94), at(100, 10, 100)));
    entities.remove(first.entityId);
    expect(entities.size).toBe(4); // both belts stay
    entities.add(first);
    expect(code(at(100, 10, 100), at(100, 10, 106))).toBe("build.taken");
  });
});

describe("loose ends (#238, #239)", () => {
  // a belt from x 101 to 111 with a metre missing at 106
  function gap(): void {
    add("beltT1", at(101, 10, 100), {
      rotation: 3,
      config: { length: 11, rise: 0, from: 0, to: 5 },
    });
    add("beltT1", at(101, 10, 100), {
      rotation: 3,
      config: { length: 11, rise: 0, from: 6, to: 11 },
    });
  }

  it("close again with a metre of belt, from either side", () => {
    gap();
    const plan = drag(at(105, 10, 100), at(107, 10, 100));
    expect(pieces(plan)).toMatchObject([
      { cell: at(106, 10, 100), rotation: 3, config: { length: 1, rise: 0 } },
    ]);
    expect(pieces(drag(at(107, 10, 100), at(105, 10, 100)))).toEqual(
      pieces(plan),
    );
  });

  it("go on only in their own direction", () => {
    gap();
    expect(code(at(105, 10, 100), at(105, 10, 106))).toBe("build.anchor");
    expect(code(at(103, 10, 100), at(103, 10, 106))).toBe("build.anchor");
  });

  it("line up with what was built", () => {
    build(drag(at(100, 10, 100), at(107, 13, 100)));
    const belt = [...entities.values()].find((e) => e.kind === "beltT1");
    expect(belt && runEnds(belt)).toEqual({
      start: at(101, 10, 100),
      end: at(106, 13, 100),
    });
  });
});

describe("what is in the way", () => {
  it("trees refuse, stones are collected once", () => {
    const stone = world.object(ObjectKind.stone, 104, 100);
    const plan = drag(at(100, 10, 100), at(110, 10, 100));
    expect(plan.ok && plan.collected.map((o) => o.id)).toEqual([stone.id]);
    world.object(ObjectKind.tree, 106.5, 100.5);
    expect(code(at(100, 10, 100), at(110, 10, 100))).toBe("build.blocked");
  });

  it("other buildings refuse, a belt above them does not", () => {
    add("workbench", at(104, 10, 100));
    expect(code(at(100, 10, 100), at(110, 10, 100))).toBe("build.occupied");
    expect(code(at(100, 11, 100), at(110, 11, 100))).toBe("ok");
  });

  it("players refuse, unless the belt passes above them (#104)", () => {
    bodies = [
      { x: 104.5 * UNIT, y: 10 * UNIT, z: 100.5 * UNIT, crouched: false },
    ];
    expect(code(at(100, 10, 100), at(110, 10, 100))).toBe("build.player");
    expect(code(at(100, 12, 100), at(110, 12, 100))).toBe("ok");
  });

  it("the world's edge refuses", () => {
    world.radius = 146; // about the distance of (105, 101)
    expect(code(at(100, 10, 100), at(110, 10, 100))).toBe("build.bounds");
  });

  it("shows the pieces of a refused drag, for the ghost", () => {
    add("workbench", at(104, 10, 100));
    const plan = drag(at(100, 10, 100), at(110, 10, 100));
    expect(plan.ok).toBe(false);
    expect(plan.pieces.map((p) => p.kind)).toEqual([
      "woodenSupport",
      "beltT1",
      "woodenSupport",
    ]);
  });
});
