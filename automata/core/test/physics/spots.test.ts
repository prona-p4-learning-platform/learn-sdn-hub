import {
  HEIGHT,
  type PhysicsWorld,
  bodyBlocked,
  spotBeside,
} from "../../src/physics";
import { M, field } from "./field";

// where a platform admin lands who goes to a player (Stage 3 Task 9, #228)

const AT = { x: M / 2, y: 0, z: M / 2 };

function distance(a: typeof AT, b: typeof AT): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / M;
}

function expectBeside(world: PhysicsWorld, at = AT) {
  const spot = spotBeside(world, at);
  if (spot === null) throw new Error("no spot");
  expect(distance(spot, at)).toBeGreaterThanOrEqual(1);
  expect(distance(spot, at)).toBeLessThanOrEqual(3);
  expect(bodyBlocked(world, spot.x, spot.y, spot.z, HEIGHT)).toBe(false);
  return spot;
}

// a box of 5 m height, its sides in metres
function box(minX: number, maxX: number, minZ: number, maxZ: number) {
  const q = (metres: number) => Math.round(metres * 65_536);
  return {
    kind: "box" as const,
    minX: q(minX),
    maxX: q(maxX),
    minY: 0,
    maxY: q(5),
    minZ: q(minZ),
    maxZ: q(maxZ),
  };
}

describe("the spot beside a player", () => {
  it("is on the ground, a metre away", () => {
    const spot = expectBeside(field({}));
    expect(spot.y).toBe(0);
    expect(distance(spot, AT)).toBeCloseTo(1);
  });

  it("follows the ground on a slope", () => {
    const world = field({ height: (x) => x * 0.4 });
    const spot = expectBeside(world, { ...AT, y: Math.round(0.2 * M) });
    expect(world.groundBelow(spot.x, spot.y, spot.z, 26, 26)).not.toBeNull();
  });

  it("is in the same tunnel", () => {
    // along x, about 3 m wide and high
    const spot = expectBeside(
      field({ solid: (_x, y, z) => y >= 4 || z <= -1 || z >= 3 }),
    );
    expect(spot.z).toBeGreaterThan(-1 * M);
    expect(spot.z).toBeLessThan(3 * M);
  });

  it("is never behind a wall, even if there is room", () => {
    // the player stands in a closed room 1.2 m wide and 4 m long
    const world = field({
      colliders: [
        box(-0.5, -0.1, -9, 9),
        box(1.1, 1.5, -9, 9),
        box(-9, 9, -0.5, -0.1),
        box(-9, 9, 4, 4.4),
      ],
    });
    const spot = expectBeside(world);
    expect(spot.x).toBeGreaterThan(-0.1 * M);
    expect(spot.x).toBeLessThan(1.1 * M);
    expect(spot.z).toBeLessThan(4 * M);
  });

  it("is where the player stands if nothing beside them is free", () => {
    // a shaft just wide enough for one, with open ground around it
    const world = field({
      colliders: [
        box(-0.4, 0, -9, 9),
        box(1, 1.4, -9, 9),
        box(-9, 9, -0.4, 0),
        box(-9, 9, 1, 1.4),
      ],
    });
    expect(spotBeside(world, AT)).toEqual(AT);
  });

  it("keeps a swimmer's height over deep water", () => {
    const world = field({ height: () => -20 });
    const at = { ...AT, y: Math.round(-1.3 * M) };
    expect(expectBeside(world, at).y).toBe(at.y);
  });

  it("does not exist for a player high in the air", () => {
    expect(spotBeside(field({}), { ...AT, y: 30 * M })).toBeNull();
  });
});
