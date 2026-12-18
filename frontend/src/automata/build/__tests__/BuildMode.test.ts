import { describe, expect, it, vi } from "vitest";
import {
  type Deposit,
  EntitySet,
  type Inventory,
  ONE,
  ObjectKind,
  type PlacementWorld,
  type WorldObject,
  emptyInventory,
} from "@learn-sdn-hub/automata-core";

import { forward } from "../../render/math";
import {
  type BuildInput,
  BuildMode,
  aimPoint,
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
function input(
  ahead: number,
  overrides: Partial<BuildInput> = {},
): BuildInput {
  return {
    eye: [0, 1.6, 0.5],
    dir: forward(0, -Math.atan2(1.6, ahead)),
    world: flat,
    entities: new EntitySet(),
    bodies: [{ x: 0, y: 0, z: 128, crouched: false }],
    inventory: holding("stoneBrick", 20),
    tier: 1,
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
    expect(lostItems(holding("stoneBrick", 20), cost, [stone, branch])).toBe(
      0,
    );
  });
});

describe("BuildMode", () => {
  it("places a valid ghost, turns it with R and stops on request", async () => {
    const send = vi.fn(() => Promise.resolve("limit.player" as const));
    const refused: string[] = [];
    const build = new BuildMode(send, (code) => refused.push(code));
    build.update(input(6));
    expect(build.ghost).toBeNull(); // nothing chosen
    build.select("foundation");
    build.update(input(6));
    expect(build.ghost?.code).toBe("ok");
    build.place();
    expect(send).toHaveBeenCalledWith({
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
    build.select(null);
    build.update(input(6));
    expect(build.ghost).toBeNull();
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
