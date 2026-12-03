import { ONE } from "../../src/math/fixed";
import { Biome } from "../../src/terrain/biomes";
import { POSITION_SCALE } from "../../src/terrain/density";
import { createTerrain } from "../../src/terrain/terrain";
import { DEFAULT_SETTINGS } from "../../src/world/settings";
import { SEEDS, terrainFor } from "./fixtures";

// spec section 9, #132, #143: density, water, zones and the ground

describe("density", () => {
  it("is the surface minus the height where no cave reaches", () => {
    const terrain = terrainFor(42);
    for (const [x, z] of [
      [10, 10],
      [-300, 900],
      [2000, -50],
    ]) {
      const surface = terrain.surfaceHeightQ(x, z);
      for (const y of [-5, 0, 3, 20, 100]) {
        if (terrain.caveFieldQ(x, y, z) !== null) continue;
        expect(terrain.densityQ(x, y, z)).toBe(surface - y * ONE);
      }
    }
  });

  it("is air inside a chamber and rock below its floor", () => {
    const terrain = terrainFor(7);
    for (const system of terrain.caves.planned) {
      for (const c of system.chambers) {
        expect(terrain.densityQ(c.x, c.floorY + 2, c.z)).toBeLessThan(0);
        expect(terrain.densityQ(c.x, c.floorY - 2, c.z)).toBeGreaterThan(0);
      }
    }
  });

  it("gives the same values per block as per point", () => {
    const terrain = terrainFor(1);
    const vault = terrain.caves.planned[1].chambers[0];
    const corners = [
      [-1, 0, -1], // the surface around the origin
      [vault.x - 17, vault.y - 17, vault.z - 17], // a vault and its tunnels
      [
        terrain.caves.planned[0].mouthX - 16,
        0,
        terrain.caves.planned[0].mouthZ - 16,
      ],
    ];
    for (const [x0, y0, z0] of corners) {
      const [nx, ny, nz] = [34, 34, 34];
      const block = terrain.densityBlock(x0, y0, z0, nx, ny, nz);
      let air = 0;
      for (let z = 0; z < nz; z++) {
        for (let y = 0; y < ny; y++) {
          for (let x = 0; x < nx; x++) {
            const value = block[x + nx * (y + ny * z)];
            if (value <= 0) air++;
            if (value !== terrain.densityQ(x0 + x, y0 + y, z0 + z)) {
              throw new Error(`block differs at ${x0 + x},${y0 + y},${z0 + z}`);
            }
          }
        }
      }
      expect(air).toBeGreaterThan(0);
    }
  });

  it("samples the lattice exactly and interpolates between", () => {
    const terrain = terrainFor(42);
    const s = POSITION_SCALE;
    for (const [x, y, z] of [
      [5, 8, 5],
      [-120, 3, 77],
      [400, -30, 400],
    ]) {
      const a = terrain.densityQ(x, y, z);
      const b = terrain.densityQ(x + 1, y, z);
      expect(terrain.sampleDensityQ(x * s, y * s, z * s)).toBe(a);
      expect(terrain.sampleDensityQ(x * s + s / 2, y * s, z * s)).toBe(
        a + Math.floor((b - a) / 2),
      );
    }
  });

  it("finds the ground on the surface and on a chamber floor", () => {
    const terrain = terrainFor(1234);
    const s = POSITION_SCALE;
    const surface = terrain.surfaceHeightQ(30, -20);
    const ground = terrain.findGround(30 * s, 40 * s, -20 * s);
    expect(ground).not.toBeNull();
    expect(Math.abs((ground as number) * (ONE / s) - surface)).toBeLessThan(
      ONE / 64,
    );

    // the middle of a chamber's floor is flat: tunnels join off the centre
    for (const system of terrain.caves.planned) {
      for (const c of system.chambers) {
        expect(terrain.findGround(c.x * s, (c.floorY + 3) * s, c.z * s)).toBe(
          c.floorY * s,
        );
      }
    }
  });

  it("refuses an unknown generator version", () => {
    expect(() => createTerrain({ seed: 1, ...DEFAULT_SETTINGS }, 2)).toThrow(
      RangeError,
    );
  });
});

describe("water and hazard zones", () => {
  it("keeps caves dry under lakes and below sea level", () => {
    const terrain = terrainFor(42);
    for (const system of terrain.caves.planned) {
      for (const c of system.chambers) {
        expect(terrain.isWater(c.x, c.floorY + 1, c.z)).toBe(false);
      }
    }
  });

  it("puts heat in the deep desert and cold in the deep tundra (#143)", () => {
    for (const seed of SEEDS.slice(0, 4)) {
      const terrain = terrainFor(seed);
      for (const site of terrain.plan.sites) {
        const deep = terrain.hazardZone(site.x, -61, site.z);
        const shallow = terrain.hazardZone(site.x, -60, site.z);
        expect(shallow).toBeNull();
        if (site.biome === Biome.desert) expect(deep).toBe("heat");
        else if (site.biome === Biome.tundra) expect(deep).toBe("cold");
        else expect(deep).toBeNull();
      }
    }
  });
});
