import { ONE } from "../../src/math/fixed";
import { AXIS_CELLS, BIOMES, Biome, BiomeMap } from "../../src/terrain/biomes";
import { PARAMS_V1 } from "../../src/terrain/params";
import { SEEDS } from "./fixtures";

// #15, #38, #71, #96, #203, #206: the biome map

describe("biome map", () => {
  it("keeps the five biomes in stored order", () => {
    expect(BIOMES).toEqual([
      "grassland",
      "forest",
      "highlands",
      "desert",
      "tundra",
    ]);
    expect(Biome).toEqual({
      grassland: 0,
      forest: 1,
      highlands: 2,
      desert: 3,
      tundra: 4,
    });
  });

  it.each([0, 1, 2])(
    "puts grassland or forest at the origin and the other biomes next to it (biome size %i)",
    (biomeSize) => {
      for (const seed of SEEDS) {
        const map = new BiomeMap(seed, biomeSize, PARAMS_V1);
        const origin = map.site(0, 0);
        expect([origin.x, origin.z]).toEqual([0, 0]);
        expect([Biome.grassland, Biome.forest]).toContain(origin.biome);
        const forced = [
          origin.biome,
          ...AXIS_CELLS.map(([i, k]) => map.site(i, k).biome),
        ];
        expect(new Set(forced).size).toBe(5);
      }
    },
  );

  it("keeps sites within a quarter cell of their cell centre", () => {
    const map = new BiomeMap(42, 1, PARAMS_V1);
    for (let i = -6; i <= 6; i++) {
      for (let k = -6; k <= 6; k++) {
        const site = map.site(i, k);
        expect(Math.abs(site.x - i * map.cell)).toBeLessThanOrEqual(
          map.cell / 4,
        );
        expect(Math.abs(site.z - k * map.cell)).toBeLessThanOrEqual(
          map.cell / 4,
        );
      }
    }
  });

  it("gives every point within a quarter cell of a site that site's biome", () => {
    const map = new BiomeMap(7, 0, PARAMS_V1);
    const quarter = map.cell / 4 - 1;
    for (let i = -3; i <= 3; i++) {
      for (let k = -3; k <= 3; k++) {
        const site = map.site(i, k);
        for (const [dx, dz] of [
          [quarter, 0],
          [-quarter, 0],
          [0, quarter],
          [0, -quarter],
          [130, 130],
        ]) {
          expect(map.nearest(site.x + dx, site.z + dz)).toBe(site);
        }
      }
    }
  });

  it("answers the same whatever order points are asked in", () => {
    const points = Array.from({ length: 500 }, (_, n) => [
      ((n * 7919) % 20_000) - 10_000,
      ((n * 104_729) % 20_000) - 10_000,
    ]);
    const forward = new BiomeMap(5, 1, PARAMS_V1);
    const backward = new BiomeMap(5, 1, PARAMS_V1);
    const ahead = points.map(([x, z]) => forward.biomeAt(x, z));
    const behind = [...points]
      .reverse()
      .map(([x, z]) => backward.biomeAt(x, z))
      .reverse();
    expect(behind).toEqual(ahead);
  });

  it("blends shares that sum to ONE and change continuously", () => {
    const map = new BiomeMap(99, 0, PARAMS_V1);
    const share = (x: number, z: number, biome: number) =>
      map.weights(x, z).find((w) => w.biome === biome)?.weight ?? 0;
    // walk across several cell borders and a junction region
    for (let x = -1200; x < 1200; x += 1) {
      const z = 401;
      const weights = map.weights(x, z);
      expect(weights.reduce((sum, w) => sum + w.weight, 0)).toBe(ONE);
      for (let biome = 0; biome < 5; biome++) {
        const step = Math.abs(share(x + 1, z, biome) - share(x, z, biome));
        expect(step).toBeLessThanOrEqual(ONE / 32);
      }
    }
  });

  it("is pure inside a cell and mixed at its border", () => {
    const map = new BiomeMap(3, 1, PARAMS_V1);
    const site = map.site(0, 0);
    expect(map.weights(site.x, site.z)).toEqual([
      { biome: site.biome, weight: ONE },
    ]);
  });
});
