import { ONE } from "../../src/math/fixed";
import { distanceQ8 } from "../../src/terrain/biomes";
import { PARAMS_V1 } from "../../src/terrain/params";
import { SEEDS, terrainFor } from "./fixtures";

// spec section 9, #132, #168, #203: the heightfield

const P = PARAMS_V1;

describe("heights", () => {
  it("stays between the sea floor and the highest ground, in integers", () => {
    for (const seed of SEEDS.slice(0, 3)) {
      const terrain = terrainFor(seed, { relief: 2 });
      for (let x = -6000; x <= 6000; x += 97) {
        for (let z = -6000; z <= 6000; z += 89) {
          // the height field: flat discs only level ground between these
          const height = terrain.heights.heightQ(x, z);
          expect(Number.isInteger(height)).toBe(true);
          expect(height).toBeGreaterThanOrEqual(P.seaFloor * ONE);
          expect(height).toBeLessThanOrEqual(P.maxHeight * ONE);
        }
      }
    }
  });

  it("interpolates between lattice nodes", () => {
    const terrain = terrainFor(42);
    for (let x = -50; x < 50; x += 2) {
      const z = 1000;
      const left = terrain.heights.nodeQ(x / 2, z / 2);
      const right = terrain.heights.nodeQ(x / 2 + 1, z / 2);
      expect(terrain.heights.heightQ(x, z)).toBe(left);
      expect(terrain.heights.heightQ(x + 1, z)).toBe(
        Math.floor((left + right) / 2),
      );
    }
  });

  it("keeps a flat clearing at the origin, at least 4 m high (#203)", () => {
    for (const seed of SEEDS) {
      const terrain = terrainFor(seed);
      const flat = terrain.heights.clearingHeightQ;
      expect(flat).toBeGreaterThanOrEqual(P.clearingMinHeight * ONE);
      for (let x = -P.clearingRadius; x <= P.clearingRadius; x++) {
        for (let z = -P.clearingRadius; z <= P.clearingRadius; z += 3) {
          if (distanceQ8(x, z) > P.clearingRadius * 256) continue;
          expect(terrain.surfaceHeightQ(x, z)).toBe(flat);
        }
      }
    }
  });

  it("sinks to the sea floor at the radius (#132)", () => {
    for (const worldSize of [0, 1, 2]) {
      const terrain = terrainFor(42, { worldSize });
      const radius = terrain.radius;
      for (const [x, z] of [
        [radius, 0],
        [0, -radius - 100],
        [radius, radius],
      ]) {
        expect(terrain.surfaceHeightQ(x, z)).toBe(P.seaFloor * ONE);
        expect(terrain.isWater(x, -1, z)).toBe(true);
      }
    }
  });

  it("lifts the forced biome sites to land", () => {
    for (const seed of SEEDS) {
      const terrain = terrainFor(seed, { biomeSize: 0 });
      for (const lift of terrain.plan.lifts) {
        for (const [dx, dz] of [
          [0, 0],
          [lift.radius - 1, 0],
          [0, -(lift.radius - 1)],
        ]) {
          expect(
            terrain.surfaceHeightQ(lift.x + dx, lift.z + dz),
          ).toBeGreaterThanOrEqual(P.liftHeight * ONE);
        }
      }
    }
  });

  it("digs the pond near the spawn (#158)", () => {
    for (const seed of SEEDS) {
      const terrain = terrainFor(seed);
      const { pondX, pondZ } = terrain.plan;
      // the pond only lowers: inside a lake it keeps the lake's floor
      expect(terrain.surfaceHeightQ(pondX, pondZ)).toBeLessThanOrEqual(
        P.pondFloor * ONE,
      );
      expect(terrain.waterDepthQ(pondX, pondZ)).toBeGreaterThanOrEqual(
        -P.pondFloor * ONE,
      );
      expect(terrain.isWater(pondX, -1, pondZ)).toBe(true);
      expect(terrain.isWater(pondX, 1, pondZ)).toBe(false);
    }
  });

  it("makes rugged worlds rougher than gentle ones", () => {
    const spread = (relief: number) => {
      const terrain = terrainFor(42, { relief });
      let sum = 0;
      for (let x = 2000; x < 4000; x += 50) {
        sum += Math.abs(
          terrain.surfaceHeightQ(x, -3000) -
            terrain.surfaceHeightQ(x + 25, -3000),
        );
      }
      return sum;
    };
    expect(spread(2)).toBeGreaterThan(spread(1));
    expect(spread(1)).toBeGreaterThan(spread(0));
  });
});
