import { describe, expect, it, vi } from "vitest";
import {
  type Deposit,
  EntitySet,
  ONE,
  type PlacementWorld,
  type WorldObject,
} from "@learn-sdn-hub/automata-core";

import { forward } from "../../render/math";
import { type PlantInput, Planting, plantAim } from "../planting";

// planting with a sapling in hand (Stage 3 Task 6, #41): where the
// crosshair meets the ground within reach, core's verdict decides

function world(height: (x: number, z: number) => number): PlacementWorld {
  return {
    radius: 10_000,
    surfaceHeightQ: (x, z) => Math.round(height(x, z) * ONE),
    depositsIn: (): Deposit[] => [],
    objectsIn: (): WorldObject[] => [],
  };
}

// standing on ground at 4 m, looking north at the ground `ahead` metres away
function input(ahead: number, overrides: Partial<PlantInput> = {}): PlantInput {
  return {
    eye: [0.5, 5.6, 0.5],
    dir: forward(0, -Math.atan2(1.6, ahead)),
    body: { x: 128, y: Math.round(5.6 * 256), z: 128 },
    world: world(() => 4),
    entities: new EntitySet(),
    ...overrides,
  };
}

describe("plantAim", () => {
  it("takes the ground within reach", () => {
    expect(plantAim(input(3))).toEqual({ x: 0, z: -3, code: "ok" });
    expect(plantAim(input(8))).toBeNull();
  });

  it("says why the ground does not take it", () => {
    expect(plantAim(input(3, { world: world((x) => 4 + 2 * x) }))?.code).toBe(
      "build.slope",
    );
  });

  it("leaves buildings alone", () => {
    const entities = new EntitySet();
    entities.add({
      entityId: 1,
      kind: "woodenChest",
      cell: { x: 0, y: 4, z: -3 },
      rotation: 0,
      height: 1,
      teamId: 1,
      config: {},
    });
    expect(plantAim(input(3, { entities }))).toBeNull();
  });
});

describe("Planting", () => {
  it("plants at the target, and says why it cannot", async () => {
    const send = vi.fn(() => Promise.resolve("build.cost" as const));
    const refused = vi.fn();
    const planting = new Planting(send, refused);
    planting.plant();
    expect(refused).toHaveBeenLastCalledWith("build.reach");
    planting.update(input(3));
    const { version } = planting;
    planting.update(input(3));
    expect(planting.version).toBe(version); // nothing new to show
    planting.plant();
    expect(send).toHaveBeenCalledWith({ op: "plant", x: 0, z: -3 });
    await vi.waitFor(() =>
      expect(refused).toHaveBeenLastCalledWith("build.cost"),
    );
    planting.update(null);
    expect(planting.target).toBeNull();
  });
});
