import { describe, expect, it } from "vitest";

import type { RemotePlayer } from "../../world/presence";
import { heldAt } from "../avatar";
import { ENTITY_INSTANCE_FLOATS } from "../entityModels";
import { PLACE, heldMatrix, swingAt } from "../held";
import { playerInstances } from "../layers/PresenceLayer";
import { forward, transform } from "../math";

// the avatars with what they hold (#225, #256), and the own hand

function player(extra: Partial<RemotePlayer> = {}): RemotePlayer {
  return {
    playerId: 2,
    displayName: "Ada",
    x: 10,
    y: 5,
    z: 20,
    yaw: 0,
    flags: 0,
    held: null,
    ...extra,
  };
}

// where an instance puts a point of its model, as objects.wgsl does
function placed(data: number[], [x, y, z]: number[]): number[] {
  const [px, py, pz, yaw] = data;
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  return [px + x * c - z * s, py + y, pz + x * s + z * c];
}

describe("playerInstances", () => {
  it("draws one avatar per player, by pose, relative to the anchor", () => {
    const groups = playerInstances(
      [player(), player({ playerId: 3 }), player({ playerId: 4, flags: 1 })],
      8,
      16,
    );
    expect([...groups.keys()].sort()).toEqual(["avatar", "avatar_crouched"]);
    const data = groups.get("avatar")?.data ?? [];
    expect(data).toHaveLength(2 * ENTITY_INSTANCE_FLOATS);
    expect(data.slice(0, 3)).toEqual([2, 5, 4]);
    // each player in a colour of their own
    expect(data.slice(4, 7)).not.toEqual(data.slice(16, 19));
  });

  it("turns the avatar's front to its heading", () => {
    for (const yaw of [0, 1, 2.5, 4]) {
      const data = playerInstances([player({ yaw })], 0, 0).get("avatar")?.data;
      const [x, , z] = placed(data ?? [], [0, 0, 1]);
      const [fx, , fz] = forward(yaw, 0);
      expect(x - 10).toBeCloseTo(fx);
      expect(z - 20).toBeCloseTo(fz);
    }
  });

  it("puts the item into the avatar's stretched hand (#256)", () => {
    for (const flags of [0, 1]) {
      const groups = playerInstances(
        [player({ yaw: 0.7, flags, held: "stoneAxe" })],
        0,
        0,
      );
      const body =
        groups.get(flags === 0 ? "avatar_holding" : "avatar_crouched_holding")
          ?.data ?? [];
      const axe = groups.get("held:stoneAxe")?.data ?? [];
      const hand = placed(body, heldAt(flags === 1));
      hand.forEach((v, i) => expect(axe[i]).toBeCloseTo(v));
      expect(axe[3]).toBe(body[3]);
      // on the right: east of a player heading north
      const north = playerInstances([player({ flags, held: "wood" })], 0, 0);
      expect(north.get("held:wood")?.data[0]).toBeGreaterThan(10);
    }
  });
});

describe("the item in the own hand", () => {
  it("stays at the lower right, ahead, wherever one looks", () => {
    for (const [yaw, pitch] of [
      [0, 0],
      [2, 0.6],
      [5, -1.2],
    ]) {
      const [x, y, z] = transform(heldMatrix(yaw, pitch, 0), 0, 0, 0);
      const [fx, fy, fz] = forward(yaw, pitch);
      expect(x * fx + y * fy + z * fz).toBeCloseTo(PLACE[2]);
      // to the right of the heading
      expect(x * Math.cos(yaw) + z * Math.sin(yaw)).toBeCloseTo(PLACE[0]);
    }
  });

  it("is turned but neither scaled nor mirrored", () => {
    const m = heldMatrix(1, 0.3, 0.5);
    const [a, b, c] = [0, 4, 8].map((i) => [...m.subarray(i, i + 3)]);
    const cross = [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    cross.forEach((v, i) => expect(v).toBeCloseTo(c[i], 5));
    expect(Math.hypot(...a)).toBeCloseTo(1, 5);
  });

  it("points the front ahead, the handle up, and swings forwards", () => {
    const axis = (swing: number, i: number) => {
      const m = heldMatrix(0, 0, swing);
      return [m[i * 4], m[i * 4 + 1], m[i * 4 + 2]]; // ahead is -z
    };
    expect(axis(0, 2)[2]).toBeLessThan(-0.8);
    expect(axis(0, 1)[1]).toBeGreaterThan(0.8);
    expect(axis(1, 1)[2]).toBeLessThan(axis(0, 1)[2]);
    for (let t = 0; t < 2; t += 0.05) {
      expect(swingAt(t)).toBeGreaterThanOrEqual(0);
      expect(swingAt(t)).toBeLessThanOrEqual(1);
    }
    expect(swingAt(0)).toBe(0);
  });
});
