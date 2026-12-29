import { describe, expect, it, vi } from "vitest";
import {
  type Deposit,
  type Entity,
  EntitySet,
  type Inventory,
  ONE,
  ObjectKind,
  type PlacementWorld,
  type WorldObject,
  emptyInventory,
} from "@learn-sdn-hub/automata-core";

import { forward } from "../../render/math";
import { aimPoint } from "../aim";
import {
  type BuildInput,
  BuildMode,
  type BuildSend,
  ghostFor,
  lostItems,
} from "../BuildMode";

// the build mode (Stage 3 Task 4): the ghost goes where the crosshair meets
// the ground or a building, and core's verdict, the team's tier and the
// inventory say whether it may stand there

// a world of crafted heights: metres for each grid point
function world(height: (x: number, z: number) => number): PlacementWorld {
  return {
    radius: 10_000,
    surfaceHeightQ: (x, z) => Math.round(height(x, z) * ONE),
    depositsIn: (): Deposit[] => [],
    objectsIn: (): WorldObject[] => [],
  };
}

const flat = world(() => 0);
const steep = world((x) => 2 * x);

function holding(item: string, count: number): Inventory {
  const inventory = emptyInventory();
  inventory.slots[0] = { item, count } as Inventory["slots"][number];
  return inventory;
}

// standing at (0, 0, 0.5) and looking north at the ground `ahead` metres away
function input(ahead: number, overrides: Partial<BuildInput> = {}): BuildInput {
  return {
    eye: [0, 1.6, 0.5],
    dir: forward(0, -Math.atan2(1.6, ahead)),
    world: flat,
    entities: new EntitySet(),
    bodies: [{ x: 0, y: 0, z: 128, crouched: false }],
    inventory: holding("stoneBrick", 20),
    tier: 1,
    teamId: 1,
    ...overrides,
  };
}

describe("aimPoint", () => {
  it("meets the ground ahead, within reach only", () => {
    const { eye, dir } = input(6);
    const point = aimPoint(eye, dir, flat, new EntitySet());
    expect(point?.level).toBeNull();
    expect(point?.z).toBeCloseTo(-5.5, 0);
    // looking up meets nothing
    expect(aimPoint(eye, forward(0, 0.3), flat, new EntitySet())).toBeNull();
  });
});

describe("ghostFor", () => {
  it("centres a foundation on the point and accepts flat ground", () => {
    const { eye, dir } = input(6);
    const point = aimPoint(eye, dir, flat, new EntitySet());
    const ghost = ghostFor("foundation", 0, input(6));
    expect(ghost).toMatchObject({
      code: "ok",
      // 4 m by 4 m around the point
      cell: { x: -2, y: 0, z: Math.round((point?.z ?? 0) - 2) },
      cost: [{ item: "stoneBrick", count: 4 }],
      lost: 0,
    });
  });

  it("turns invalid with the verdict's reason, the tier or the cost", () => {
    const steepInput = input(6, { eye: [0, 10, 0.5], world: steep });
    steepInput.dir = forward(0, -Math.PI / 2 + 0.01);
    expect(ghostFor("wall", 0, steepInput)?.code).toBe("build.slope");
    expect(ghostFor("foundation", 0, input(6, { tier: 0 }))?.code).toBe(
      "build.locked",
    );
    expect(
      ghostFor("foundation", 0, input(6, { inventory: holding("wood", 50) }))
        ?.code,
    ).toBe("build.cost");
    // where the player stands
    expect(ghostFor("foundation", 0, input(1))?.code).toBe("build.player");
  });

  it("stands on top of a building it aims at", () => {
    const entities = new EntitySet();
    entities.add({
      entityId: 1,
      kind: "foundation",
      cell: { x: -2, y: 0, z: -8 },
      rotation: 0,
      height: 1,
      teamId: 1,
      config: {},
    });
    const ghost = ghostFor("wall", 0, {
      ...input(6),
      dir: forward(0, -Math.atan2(0.6, 6.5)),
      entities,
    });
    expect(ghost).toMatchObject({ code: "ok", cell: { y: 1 } });
  });

  it("raises a lantern to the ground, as the server will place it (#258)", () => {
    const uneven = world(() => -0.5);
    const lamp = { world: uneven, inventory: holding("copperSheet", 20) };
    const ghost = ghostFor("lantern", 0, input(6, lamp));
    expect(ghost?.cell.y).toBe(-1);
    expect(ghost?.pieces).toMatchObject([{ config: { rise: 128 } }]);
    expect(ghostFor("wall", 0, input(6, lamp))?.pieces).toMatchObject([
      { config: {} },
    ]);
  });

  it("counts the stones in the way that would not fit (#99)", () => {
    const full = emptyInventory();
    for (let slot = 0; slot < full.slots.length; slot++) {
      full.slots[slot] = { item: "resin", count: 100 };
    }
    full.slots[0] = { item: "stoneBrick", count: 4 };
    const stone = { kind: ObjectKind.stone } as WorldObject;
    const branch = { kind: ObjectKind.branch } as WorldObject;
    const cost = [{ item: "stoneBrick" as const, count: 4 }];
    // paying frees the first slot: the stone fits there, the branch not
    expect(lostItems(full, cost, [stone, branch])).toBe(1);
    expect(lostItems(holding("stoneBrick", 20), cost, [stone, branch])).toBe(0);
  });
});

describe("BuildMode", () => {
  it("places a valid ghost, turns it with R and stops on request", async () => {
    const send = vi.fn<BuildSend>(() => Promise.resolve("limit.player"));
    const refused: string[] = [];
    const build = new BuildMode(send, (code) => refused.push(code));
    build.update(input(6));
    expect(build.ghost).toBeNull(); // nothing chosen
    build.select("foundation");
    build.update(input(6));
    expect(build.ghost?.code).toBe("ok");
    build.place();
    expect(send).toHaveBeenCalledWith({
      op: "place",
      kind: "foundation",
      ...build.ghost?.cell,
      rotation: 0,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(refused).toEqual(["limit.player"]);
    const version = build.version;
    build.rotate();
    expect(build.rotation).toBe(1);
    expect(build.version).toBeGreaterThan(version);
    build.cancel(); // the right button
    expect(build.kind).toBeNull();
    build.update(input(6));
    expect(build.ghost).toBeNull();
  });

  it("changes the height of supports and vertical belts only (#237)", () => {
    const send = vi.fn<BuildSend>(() => Promise.resolve("ok"));
    const build = new BuildMode(send, () => {});
    expect(build.raise(1)).toBe(false); // the wheel stays the hotbar's
    build.select("foundation");
    expect(build.raise(1)).toBe(false);
    build.select("woodenSupport");
    for (let i = 0; i < 9; i++) expect(build.raise(1)).toBe(true);
    build.update(input(6, { inventory: holding("wood", 9) }));
    expect(build.ghost).toMatchObject({ code: "ok", height: 8 });
    build.raise(-1);
    build.update(input(6, { inventory: holding("wood", 9) }));
    build.place();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ op: "place", height: 7 }),
    );
    build.select("verticalBelt");
    expect(build.height).toBe(1); // starts low again
  });

  it("does not send an invalid ghost; the hint shows why", () => {
    const send = vi.fn(() => Promise.resolve("ok" as const));
    const refused: string[] = [];
    const build = new BuildMode(send, (code) => refused.push(code));
    build.select("foundation");
    build.update(input(1));
    build.place();
    expect(build.ghost?.code).toBe("build.player");
    expect(send).not.toHaveBeenCalled();
    expect(refused).toEqual([]);
  });
});

describe("dragging a belt (#236)", () => {
  // looking down at the ground around (x, z) from 8 m above (0, 0)
  function at(
    x: number,
    z: number,
    overrides: Partial<BuildInput> = {},
  ): BuildInput {
    const eye: [number, number, number] = [0, 9.6, 0];
    const flatDistance = Math.hypot(x, z);
    const yaw = Math.atan2(x, -z);
    const inventory = holding("copperSheet", 100);
    inventory.slots[1] = { item: "wood", count: 100 };
    return {
      ...input(6),
      eye,
      dir: forward(yaw, -Math.atan2(9.6, flatDistance)),
      bodies: [],
      inventory,
      ...overrides,
    };
  }

  function mode() {
    const send = vi.fn<BuildSend>(() => Promise.resolve("ok"));
    const refused: string[] = [];
    const build = new BuildMode(send, (code) => refused.push(code));
    build.select("beltT1");
    return { build, send, refused };
  }

  it("starts with one click and builds with the next", () => {
    const { build, send } = mode();
    build.update(at(2.5, 2.5));
    expect(build.ghost).toMatchObject({
      stage: "start",
      code: "ok",
      pieces: [{ kind: "woodenSupport", cell: { x: 2, y: 0, z: 2 } }],
    });
    build.place();
    expect(send).not.toHaveBeenCalled();
    // walking and looking around in between is fine
    build.update(at(10.5, 2.5));
    expect(build.ghost).toMatchObject({
      stage: "end",
      code: "ok",
      metres: 7,
      cost: [
        { item: "wood", count: 4 },
        { item: "copperSheet", count: 7 },
      ],
    });
    expect(build.ghost?.pieces.map((p) => p.kind)).toEqual([
      "woodenSupport",
      "beltT1",
      "woodenSupport",
    ]);
    build.place();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      op: "drag",
      kind: "beltT1",
      from: { x: 2, y: 0, z: 2 },
      to: { x: 10, y: 0, z: 2 },
      first: "x",
    });
    // the next click starts another belt
    build.update(at(2.5, 6.5));
    expect(build.ghost?.stage).toBe("start");
  });

  it("flips its corner with R", () => {
    const { build } = mode();
    build.update(at(2.5, 2.5));
    build.place();
    const corner = () =>
      build.ghost?.pieces.filter((p) => p.kind === "woodenSupport")[1].cell;
    build.update(at(8.5, 9.5));
    expect(corner()).toEqual({ x: 8, y: 0, z: 2 });
    build.rotate();
    build.update(at(8.5, 9.5));
    expect(corner()).toEqual({ x: 2, y: 0, z: 9 });
    expect(build.rotation).toBe(0); // buildings keep their turn
  });

  it("raises its free ends with the wheel (#237)", () => {
    const { build } = mode();
    build.raise(1);
    build.raise(1);
    build.update(at(2.5, 2.5));
    expect(build.ghost?.pieces).toMatchObject([{ height: 3 }]);
    build.place();
    build.raise(-1);
    build.update(at(10.5, 2.5));
    expect(build.ghost?.pieces).toMatchObject([
      { kind: "woodenSupport", height: 3 },
      { kind: "beltT1", config: { length: 7, rise: -1 } },
      { kind: "woodenSupport", height: 2 },
    ]);
  });

  it("gives up the start with the right button, then the belt", () => {
    const { build } = mode();
    build.update(at(2.5, 2.5));
    build.place();
    build.cancel();
    expect(build.kind).toBe("beltT1");
    build.update(at(10.5, 2.5));
    expect(build.ghost?.stage).toBe("start");
    build.cancel();
    expect(build.kind).toBeNull();
  });

  it("says why it cannot start or be built, and sends nothing", () => {
    const { build, send } = mode();
    const entities = new EntitySet();
    const add = (entity: Partial<Entity> & Pick<Entity, "entityId">) =>
      entities.add({
        kind: "workbench",
        cell: { x: 4, y: 0, z: 2 },
        rotation: 0,
        height: 1,
        teamId: 1,
        config: {},
        ...entity,
      });
    add({ entityId: 1 });
    build.update(at(2.5, 2.5, { entities }));
    build.place();
    build.update(at(10.5, 2.5, { entities }));
    expect(build.ghost?.code).toBe("build.occupied");
    build.place();
    build.update(at(10.5, 2.5, { inventory: holding("wood", 9) }));
    expect(build.ghost?.code).toBe("build.cost");
    build.place();
    build.update(at(10.5, 2.5, { tier: 0 }));
    expect(build.ghost?.code).toBe("build.locked");
    expect(send).not.toHaveBeenCalled();
  });

  it("finds the ports, supports and belt ends it points at", () => {
    const { build } = mode();
    const entities = new EntitySet();
    const base = { rotation: 0, teamId: 1, config: {} } as const;
    entities.add({
      ...base,
      entityId: 1,
      kind: "furnace",
      cell: { x: 4, y: 0, z: 4 },
      height: 2,
    });
    entities.add({
      ...base,
      entityId: 2,
      kind: "woodenSupport",
      cell: { x: 4, y: 0, z: 12 },
      height: 1,
    });
    // the furnace's front half: its output port, at the lower x
    build.update(at(4.4, 5.6, { entities }));
    expect(build.ghost).toMatchObject({
      stage: "start",
      code: "ok",
      cell: { x: 4, y: 0, z: 5 },
      // a metre of belt shows the port
      pieces: [{ kind: "beltT1", cell: { x: 4, y: 0, z: 6 } }],
    });
    build.place();
    build.update(at(4.5, 12.5, { entities }));
    expect(build.ghost).toMatchObject({ stage: "end", code: "ok", metres: 6 });
    expect(build.ghost?.pieces).toHaveLength(1);
    // another team's furnace
    build.cancel();
    build.update(at(4.4, 5.6, { entities, teamId: 2 }));
    expect(build.ghost?.code).toBe("protected");
  });
});
