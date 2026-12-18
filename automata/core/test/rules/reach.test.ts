import type { Deposit } from "../../src/gen/deposits";
import { ObjectKind, type WorldObject } from "../../src/gen/objects";
import { type Entity, entityColliders } from "../../src/grid/entities";
import { ONE } from "../../src/math/fixed";
import { CROUCH_HEIGHT, HEIGHT } from "../../src/physics/movement";
import {
  EYE_BELOW_TOP,
  INTERACT_REACH,
  boxWithinReach,
  depositTarget,
  entityBox,
  eyeOf,
  objectTarget,
  withinReach,
} from "../../src/rules/reach";

// reach (Stage 3 Task 3): 5 m from the eyes to the nearest point of a
// target, an upright cylinder around an object or deposit, or the box of
// an entity; positions in 1/256 m

const M = 256;

function object(kind: number, scale = ONE): WorldObject {
  return {
    id: "x",
    kind,
    x: 10,
    z: -20,
    groundQ: 3 * ONE,
    yaw: 0,
    scale,
    biome: 0,
    ore: null,
  };
}

describe("eyes", () => {
  it("sit 0.2 m below the top of the body, lower while crouched", () => {
    expect(INTERACT_REACH).toBe(5 * M);
    expect(EYE_BELOW_TOP).toBe(51);
    expect(eyeOf(1, 2, 3, false)).toEqual({ x: 1, y: 2 + HEIGHT - 51, z: 3 });
    expect(eyeOf(1, 2, 3, true)).toEqual({
      x: 1,
      y: 2 + CROUCH_HEIGHT - 51,
      z: 3,
    });
  });
});

describe("reach to a cylinder", () => {
  const post = { x: 0, z: 0, minY: 0, maxY: M, radius: 0 };

  it("ends exactly at 5 m, sideways, upwards and on a diagonal", () => {
    expect(withinReach({ x: 5 * M, y: 128, z: 0 }, post)).toBe(true);
    expect(withinReach({ x: 5 * M + 1, y: 128, z: 0 }, post)).toBe(false);
    expect(withinReach({ x: 0, y: 6 * M, z: 0 }, post)).toBe(true);
    expect(withinReach({ x: 0, y: 6 * M + 1, z: 0 }, post)).toBe(false);
    expect(withinReach({ x: 0, y: -5 * M, z: 0 }, post)).toBe(true);
    expect(withinReach({ x: 0, y: -5 * M - 1, z: 0 }, post)).toBe(false);
    expect(withinReach({ x: 3 * M, y: 128, z: -4 * M }, post)).toBe(true);
    expect(withinReach({ x: 3 * M, y: 128, z: -4 * M - 2 }, post)).toBe(false);
  });

  it("measures to the surface of a wide target", () => {
    const rock = { ...post, radius: 2 * M };
    expect(withinReach({ x: 7 * M, y: 128, z: 0 }, rock)).toBe(true);
    expect(withinReach({ x: 7 * M + 2, y: 128, z: 0 }, rock)).toBe(false);
    // standing inside reaches it too
    expect(withinReach({ x: M, y: 128, z: 0 }, rock)).toBe(true);
  });

  it("takes a longer reach where the caller gives one", () => {
    expect(withinReach({ x: 6 * M, y: 128, z: 0 }, post, 6 * M)).toBe(true);
    expect(withinReach({ x: 6 * M, y: 128, z: 0 }, post)).toBe(false);
  });

  it("refuses far points without overflowing", () => {
    expect(withinReach({ x: 2 ** 30, y: 0, z: -(2 ** 30) }, post)).toBe(false);
  });
});

describe("targets", () => {
  it("are upright cylinders around objects, scaled with them", () => {
    const tree = objectTarget(object(ObjectKind.tree));
    expect(tree).toEqual({
      x: 10 * M,
      z: -20 * M,
      minY: 3 * M,
      maxY: 7 * M,
      radius: Math.round(0.4 * M),
    });
    const big = objectTarget(object(ObjectKind.rock, (ONE * 5) / 4));
    const rock = objectTarget(object(ObjectKind.rock));
    expect(big.radius).toBeGreaterThan(rock.radius);
    expect(big.maxY).toBeGreaterThan(rock.maxY);
    for (const kind of [ObjectKind.stone, ObjectKind.branch]) {
      const small = objectTarget(object(kind));
      // lying objects reach a little below the ground they sink into
      expect(small.minY).toBeLessThan(3 * M);
      expect(small.maxY).toBeLessThanOrEqual(3 * M + M / 2);
    }
    // a wall formation sits on its height in the cave wall
    const wall = objectTarget(object(ObjectKind.wall));
    expect([wall.minY, wall.maxY, wall.radius]).toEqual([2 * M, 4 * M, M]);
  });

  it("are flat cylinders over deposits", () => {
    const deposit: Deposit = {
      id: "dep:0:0:0",
      kind: 2,
      purity: 1,
      x: -4,
      z: 7,
      groundQ: -ONE / 2,
      cave: true,
      biome: 0,
    };
    const target = depositTarget(deposit);
    expect([target.x, target.z]).toEqual([-4 * M, 7 * M]);
    expect(target.radius).toBe(Math.round(1.5 * M));
    expect(target.minY).toBeLessThan(-M / 2);
    expect(target.maxY).toBeGreaterThan(0);
  });
});

describe("reach to a box", () => {
  const box = { minX: 0, minY: 0, minZ: 0, maxX: M, maxY: M, maxZ: M };

  it("ends exactly at 5 m from the nearest face", () => {
    expect(boxWithinReach({ x: 6 * M, y: 128, z: 128 }, box)).toBe(true);
    expect(boxWithinReach({ x: 6 * M + 1, y: 128, z: 128 }, box)).toBe(false);
    expect(boxWithinReach({ x: 4 * M, y: 4 * M, z: 128 }, box)).toBe(true);
    expect(boxWithinReach({ x: -3 * M, y: 128, z: -4 * M - 1 }, box)).toBe(
      false,
    );
    expect(boxWithinReach({ x: 128, y: 128, z: 128 }, box)).toBe(true);
  });

  it("covers every collider of an entity", () => {
    const stairs: Entity = {
      entityId: 1,
      kind: "stairs",
      cell: { x: 4, y: -2, z: 8 },
      rotation: 1,
      height: 4,
      teamId: 1,
      config: {},
    };
    const box = entityBox(stairs);
    for (const c of entityColliders(stairs)) {
      expect(c.minX / M).toBeGreaterThanOrEqual(box.minX);
      expect(c.maxY / M).toBeLessThanOrEqual(box.maxY);
    }
    expect(box).toEqual({
      minX: 4 * M,
      minY: -2 * M,
      minZ: 8 * M,
      maxX: 8 * M,
      maxY: 2 * M,
      maxZ: 12 * M,
    });
  });
});
