import { Rng } from "../../src/math/hash";
import type { CaveSystem } from "../../src/terrain/caves";
import { type GoldenRow, expectGolden } from "../golden/golden";
import { terrainFor } from "./fixtures";

// golden vectors of generator version 1 (review B5): the plan, heights,
// biomes, density and cave systems of five worlds

const SEEDS = [1, 42, 7, 0xdead_beef, 2_024];

// an FNV-1a style checksum over a system's integers
function checksum(system: CaveSystem): number {
  let hash = 0x811c9dc5;
  const add = (value: number) => {
    hash = Math.imul(hash ^ (value | 0), 0x01000193);
  };
  for (const t of system.tunnels) {
    for (const v of [t.ax, t.ay, t.az, t.bx, t.by, t.bz, t.radiusQ]) add(v);
  }
  for (const c of system.chambers) {
    for (const v of [c.x, c.y, c.z, c.radius, c.floorY, c.biome]) add(v);
  }
  return hash >>> 0;
}

describe("terrain golden vectors", () => {
  it("matches generator version 1", () => {
    const plan: GoldenRow[] = [];
    const heights: GoldenRow[] = [];
    const biomes: GoldenRow[] = [];
    const density: GoldenRow[] = [];
    const caves: GoldenRow[] = [];

    SEEDS.forEach((seed, index) => {
      const settings = {
        worldSize: index % 3,
        biomeSize: (index + 1) % 3,
        relief: (index + 2) % 3,
      };
      const terrain = terrainFor(seed, settings);
      const rng = new Rng(seed);
      const { spawn } = terrain;
      plan.push([seed, "spawn", spawn.x, spawn.y, spawn.z, spawn.yaw]);
      plan.push([seed, "pond", terrain.plan.pondX, terrain.plan.pondZ]);
      plan.push([seed, "clearing", terrain.heights.clearingHeightQ]);
      for (const site of terrain.plan.sites) {
        plan.push([seed, "site", site.i, site.k, site.x, site.z, site.biome]);
      }

      const extent = Math.floor(terrain.radius * 1.1);
      for (let n = 0; n < 40; n++) {
        const x = rng.int(-extent, extent);
        const z = rng.int(-extent, extent);
        heights.push([seed, x, z, terrain.surfaceHeightQ(x, z)]);
        const weights = terrain.biomeWeights(x, z);
        biomes.push([
          seed,
          x,
          z,
          terrain.biomeAt(x, z),
          ...weights.flatMap((w) => [w.biome, w.weight]),
        ]);
      }

      // density at the surface, in the open and in caves
      for (let n = 0; n < 20; n++) {
        const x = rng.int(-2000, 2000);
        const z = rng.int(-2000, 2000);
        const y = rng.int(-40, 60);
        density.push([seed, x, y, z, terrain.densityQ(x, y, z)]);
      }
      for (const system of terrain.caves.planned) {
        const c = system.chambers[0];
        const t = system.tunnels[system.tunnels.length >> 1];
        density.push([
          seed,
          c.x,
          c.floorY + 1,
          c.z,
          terrain.densityQ(c.x, c.floorY + 1, c.z),
        ]);
        density.push([
          seed,
          t.ax,
          t.ay - 2,
          t.az,
          terrain.densityQ(t.ax, t.ay - 2, t.az),
        ]);
        caves.push([
          seed,
          "planned",
          system.mouthX,
          system.mouthY,
          system.mouthZ,
          system.tunnels.length,
          system.chambers.length,
          system.entranceTunnels,
          checksum(system),
        ]);
      }
      for (const [crx, crz] of [
        [1, 1],
        [-2, 3],
        [4, -1],
      ]) {
        const system = terrain.caves.regionSystem(crx, crz);
        caves.push(
          system === null
            ? [seed, "region", crx, crz, "none"]
            : [
                seed,
                "region",
                crx,
                crz,
                system.mouthX,
                system.mouthY,
                system.mouthZ,
                system.tunnels.length,
                system.chambers.length,
                checksum(system),
              ],
        );
      }
    });

    expectGolden(1, "terrain", { plan, heights, biomes, density, caves });
  });
});
