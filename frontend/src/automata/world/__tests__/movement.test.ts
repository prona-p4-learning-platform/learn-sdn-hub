import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  type Entity,
  EntitySet,
  MOVE_FLAGS,
  ONE,
  createTerrain,
} from "@learn-sdn-hub/automata-core";

import { PlayerMovement, type WantedMove, moveInput } from "../movement";

// the own player's prediction with core's physics (spec section 11)

const still: WantedMove = {
  ahead: 0,
  right: 0,
  yaw: 0,
  sprint: false,
  crouch: false,
  jump: false,
  fly: false,
  rise: false,
  sink: false,
};

describe("moveInput", () => {
  it("points ahead along the heading: north at 0, east at a quarter turn", () => {
    expect(moveInput({ ...still, ahead: 1 })).toEqual(
      expect.objectContaining({ wishX: 0, wishZ: -ONE }),
    );
    const east = moveInput({ ...still, ahead: 1, yaw: Math.PI / 2 });
    expect(east.wishX).toBe(ONE);
    expect(Math.abs(east.wishZ)).toBeLessThanOrEqual(1);
  });

  it("is no faster diagonally", () => {
    const { wishX, wishZ } = moveInput({ ...still, ahead: 1, right: 1 });
    expect(Math.hypot(wishX, wishZ)).toBeLessThanOrEqual(ONE + 1);
    expect(Math.hypot(wishX, wishZ)).toBeGreaterThan(ONE - 2);
  });
});

describe("PlayerMovement", () => {
  const terrain = createTerrain({ seed: 42, ...DEFAULT_SETTINGS }, 1);

  function at(frames: number, wanted: WantedMove, movement: PlayerMovement) {
    for (let i = 0; i < frames; i++)
      movement.step(moveInput(wanted), 1000 / 60);
  }

  it("stands on the ground at the spawn and walks about 5 m in a second", () => {
    const movement = new PlayerMovement(terrain, terrain.spawn);
    at(30, still, movement);
    expect(movement.state.grounded).toBe(true);
    const start = { x: movement.x, z: movement.z };
    // the spawn faces the clearing's centre (#203): open ground ahead
    const yaw = (terrain.spawn.yaw / 65_536) * 2 * Math.PI;
    at(60, { ...still, ahead: 1, yaw }, movement);
    const walked = Math.hypot(movement.x - start.x, movement.z - start.z);
    expect(walked).toBeGreaterThan(4.3);
    expect(walked).toBeLessThanOrEqual(5.05);
  });

  it("crouches lower and says so in its flags (#208)", () => {
    const movement = new PlayerMovement(terrain, terrain.spawn);
    at(30, still, movement);
    const standing = movement.eyeHeight;
    at(2, { ...still, crouch: true }, movement);
    expect(movement.flags).toBe(MOVE_FLAGS.crouched);
    // 1.8 m and 1.2 m in 1/256 m: 461 and 307 units
    expect(movement.eyeHeight).toBeCloseTo(standing - 0.6, 2);
  });

  it("takes a correction: back there, at rest, echoing its counter", () => {
    const movement = new PlayerMovement(terrain, terrain.spawn);
    at(30, { ...still, ahead: 1, sprint: true }, movement);
    movement.correct({
      type: "PositionCorrection",
      seq: 9,
      correction: 3,
      x: terrain.spawn.x,
      y: terrain.spawn.y,
      z: terrain.spawn.z,
    });
    expect(movement.correction).toBe(3);
    expect(movement.corrections).toBe(1);
    const { x, y, z } = terrain.spawn;
    expect(movement.state).toEqual(
      expect.objectContaining({ x, y, z, vx: 0, vy: 0, vz: 0 }),
    );
  });

  it("carries fractions of a millisecond to the next frame", () => {
    const movement = new PlayerMovement(terrain, terrain.spawn);
    at(30, still, movement);
    const y = movement.state.y;
    movement.step(moveInput({ ...still, ahead: 1 }), 0.4);
    expect(movement.state.y).toBe(y);
    expect(Number.isInteger(movement.state.x)).toBe(true);
  });

  it("collides with a placed building and walks where it was (Stage 3 Task 2)", () => {
    const entities = new EntitySet();
    const movement = new PlayerMovement(terrain, terrain.spawn, entities);
    at(30, still, movement);
    const yaw = (terrain.spawn.yaw / 65_536) * 2 * Math.PI;
    const [dx, dz] = [Math.sin(yaw), -Math.cos(yaw)];
    // a 4 m wall 3 m ahead, across the way
    const cx = Math.floor(movement.x + dx * 3);
    const cz = Math.floor(movement.z + dz * 3);
    const across = Math.abs(dx) > Math.abs(dz);
    const wall: Entity = {
      entityId: 1,
      kind: "wall",
      cell: {
        x: across ? cx : cx - 2,
        y: Math.floor(movement.y) - 1,
        z: across ? cz - 2 : cz,
      },
      rotation: across ? 1 : 0,
      height: 4,
      teamId: 1,
      config: {},
    };
    expect(entities.add(wall)).toBe(true);
    const start = { x: movement.x, z: movement.z };
    at(90, { ...still, ahead: 1, yaw }, movement);
    const walked = Math.hypot(movement.x - start.x, movement.z - start.z);
    expect(walked).toBeLessThan(3.2);

    entities.remove(1);
    at(60, { ...still, ahead: 1, yaw }, movement);
    const further = Math.hypot(movement.x - start.x, movement.z - start.z);
    expect(further).toBeGreaterThan(5);
  });
});
