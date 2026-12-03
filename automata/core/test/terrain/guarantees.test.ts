import { type Deposit, DepositKind } from "../../src/gen/deposits";
import { RuinKind, type Ruin } from "../../src/gen/ruins";
import { ONE } from "../../src/math/fixed";
import { Biome } from "../../src/terrain/biomes";
import { type CaveSystem, maxRise } from "../../src/terrain/caves";
import { PARAMS_V1 } from "../../src/terrain/params";
import type { Terrain } from "../../src/terrain/terrain";
import { SEEDS, SIZE_COMBINATIONS, terrainFor } from "./fixtures";

// The generator's guarantees (Stage 2 plan, review focus) over sampled
// seeds and every combination of world size and biome size: every biome
// within its bound on land (#71, #96, #206), the spawn on land in
// grassland or forest at the clearing (#38, #132, #203), open water near
// the spawn (#158), deep caves under desert and tundra (#71), and every
// cave system walkable from an entrance on land, with room for a belt or
// pipe (#69, #132).

const P = PARAMS_V1;
const TIMEOUT = 120_000;

// relief normal, plus one rugged and one gentle seed
function reliefOf(seed: number): number {
  return seed === SEEDS[0] ? 2 : seed === SEEDS[1] ? 0 : 1;
}

function key(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

// the density below the surface without the flat discs of deposits and
// wrecks, which only level single footprints far from cave mouths; much
// cheaper where no region around has been generated yet
function rockQ(terrain: Terrain, x: number, y: number, z: number): number {
  const ground = terrain.heights.heightQ(x, z) - y * ONE;
  const cave = terrain.caveFieldQ(x, y, z);
  return cave !== null && cave < ground ? cave : ground;
}

// what is wrong with a cave system, or an empty list
function problems(terrain: Terrain, system: CaveSystem): string[] {
  // random chambers may have ramps in their floors; Task 4 places floor
  // deposits on flat spots only
  const found: string[] = [];
  const { tunnels, chambers } = system;

  // the mouth on land, the first tunnel's floor at the ground
  const ground = terrain.surfaceHeightQ(system.mouthX, system.mouthZ);
  if (ground < ONE) found.push("mouth not on land");
  const first = tunnels[0];
  if (Math.abs(first.ay * ONE - first.radiusQ - ground) > ONE) {
    found.push("first tunnel's floor away from the ground");
  }
  if (terrain.densityQ(first.ax, first.ay, first.az) > 0) {
    found.push("mouth closed");
  }

  // entrance tunnels stay under land until they are below the ceiling
  tunnels.slice(0, system.entranceTunnels).forEach((t, index) => {
    if (terrain.surfaceHeightQ(t.bx, t.bz) < ONE) {
      found.push(`entrance tunnel ${index} under water`);
    }
  });

  for (const [index, t] of tunnels.entries()) {
    if (Math.abs(t.by - t.ay) > maxRise(t.bx - t.ax, t.bz - t.az)) {
      found.push(`tunnel ${index} steeper than 1:2`);
    }
    if (t.radiusQ < P.tunnelRadiusMin) found.push(`tunnel ${index} narrow`);
    // air along the walking line: the centre, and 1 m below and above
    for (let k = 0; k <= 4; k++) {
      const x = t.ax + Math.round(((t.bx - t.ax) * k) / 4);
      const y = t.ay + Math.round(((t.by - t.ay) * k) / 4);
      const z = t.az + Math.round(((t.bz - t.az) * k) / 4);
      for (const dy of [-1, 0, 1]) {
        if (rockQ(terrain, x, y + dy, z) > 0) {
          found.push(`tunnel ${index} blocked at ${key(x, y + dy, z)}`);
        }
      }
    }
  }

  for (const [index, c] of chambers.entries()) {
    if (c.y - c.radius < P.caveFloor) found.push("chamber below the floor");
    if (c.y + c.radius > P.caveCeiling) found.push("chamber above the ceiling");
    // the middle of a planned chamber's floor is flat ground, for vaults
    // and the seal
    if (
      system.planned &&
      (rockQ(terrain, c.x, c.floorY - 1, c.z) <= 0 ||
        rockQ(terrain, c.x, c.floorY + 1, c.z) > 0 ||
        rockQ(terrain, c.x, c.floorY + 3, c.z) > 0)
    ) {
      found.push(`chamber ${index} has no floor in the middle`);
    }
  }

  // every chamber reachable from the mouth through joined tunnels
  const neighbours = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
    neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
  };
  for (const t of tunnels) link(key(t.ax, t.ay, t.az), key(t.bx, t.by, t.bz));
  chambers.forEach((c, index) => {
    for (const t of tunnels) {
      for (const [x, y, z] of [
        [t.ax, t.ay, t.az],
        [t.bx, t.by, t.bz],
      ]) {
        if ((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 < c.radius ** 2) {
          link(`chamber ${index}`, key(x, y, z));
        }
      }
    }
  });
  const reached = new Set([key(first.ax, first.ay, first.az)]);
  const queue = [...reached];
  while (queue.length > 0) {
    for (const next of neighbours.get(queue.pop() as string) ?? []) {
      if (!reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
    }
  }
  chambers.forEach((_, index) => {
    if (!reached.has(`chamber ${index}`))
      found.push(`chamber ${index} unreachable`);
  });
  return found;
}

describe.each(SIZE_COMBINATIONS)(
  "guarantees, world size $worldSize, biome size $biomeSize",
  ({ worldSize, biomeSize }) => {
    const terrains = () =>
      SEEDS.map((seed) =>
        terrainFor(seed, { worldSize, biomeSize, relief: reliefOf(seed) }),
      );

    it("has every biome within its bound, on land", () => {
      for (const terrain of terrains()) {
        const { plan, spawn } = terrain;
        for (let biome = 0; biome < 5; biome++) {
          const site = plan.sites.find((s) => s.biome === biome);
          expect(site).toBeDefined();
          const { x, z } = site as { x: number; z: number };
          expect(terrain.biomeAt(x, z)).toBe(biome);
          expect(terrain.surfaceHeightQ(x, z)).toBeGreaterThan(0);
          expect(
            Math.hypot(x - spawn.x / 256, z - spawn.z / 256),
          ).toBeLessThanOrEqual(plan.bound);
        }
      }
    });

    it("spawns on land in grassland or forest, with water near", () => {
      for (const terrain of terrains()) {
        const { spawn, plan } = terrain;
        const [x, z] = [spawn.x / 256, spawn.z / 256];
        expect([Biome.grassland, Biome.forest]).toContain(
          terrain.biomeAt(x, z),
        );
        expect(spawn.y).toBeGreaterThan(0);
        expect(terrain.waterDepthQ(x, z)).toBe(0);
        expect(Math.hypot(x, z)).toBeGreaterThan(P.clearingRadius);
        expect(Math.hypot(plan.pondX - x, plan.pondZ - z)).toBeLessThanOrEqual(
          500,
        );
        expect(terrain.waterDepthQ(plan.pondX, plan.pondZ)).toBeGreaterThan(0);
      }
    });

    it(
      "makes every planned cave system walkable, deep under desert and tundra",
      () => {
        for (const terrain of terrains()) {
          for (const system of terrain.caves.planned) {
            expect(problems(terrain, system)).toEqual([]);
          }
          for (const biome of [Biome.desert, Biome.tundra]) {
            const deep = terrain.caves.planned.some((system) =>
              system.chambers.some(
                (c) => c.biome === biome && c.y + c.radius < P.hazardDepth,
              ),
            );
            expect(deep).toBe(true);
          }
        }
      },
      TIMEOUT,
    );

    it("guarantees the spawn's deposits (#158)", () => {
      // by construction: the planned deposits, each within its distance and
      // kept in its region's deposits
      for (const terrain of terrains()) {
        const [x, z] = [terrain.spawn.x / 256, terrain.spawn.z / 256];
        const planned = terrain.generation.spawnDeposits();
        for (const [kind, within] of [
          [DepositKind.stone, 100],
          [DepositKind.copperOre, 200],
          [DepositKind.coal, 200],
          [DepositKind.limestone, 500],
          [DepositKind.ironOre, 1000],
        ]) {
          const deposit = planned.find((d) => d.kind === kind);
          expect(deposit).toBeDefined();
          const d = deposit as Deposit;
          expect(Math.hypot(d.x - x, d.z - z)).toBeLessThanOrEqual(within);
          const region = terrain.depositsIn(
            terrain.regionOf(d.x),
            terrain.regionOf(d.z),
          );
          expect(region.some((r) => r.id === d.id)).toBe(true);
          expect(terrain.waterDepthQ(d.x, d.z)).toBe(0);
        }
      }
    });

    it("has three vaults per biome within its bound and a seal (#157)", () => {
      for (const terrain of terrains()) {
        const [x, z] = [terrain.spawn.x / 256, terrain.spawn.z / 256];
        const vaults = [0, 0, 0, 0, 0];
        let seals = 0;
        for (const system of terrain.caves.planned) {
          for (const c of system.chambers) {
            const ruins = terrain.ruinsIn(
              terrain.regionOf(c.x),
              terrain.regionOf(c.z),
            );
            const ruin = ruins.find((r) => r.x === c.x && r.z === c.z);
            expect(ruin).toBeDefined();
            const { kind, biome, groundQ } = ruin as Ruin;
            const distance = Math.hypot(c.x - x, c.z - z);
            if (kind === RuinKind.seal) {
              expect(groundQ).toBeLessThan(-100 * ONE);
              expect(distance).toBeLessThan(3000);
              seals++;
              continue;
            }
            expect(distance).toBeLessThanOrEqual(terrain.plan.bound);
            vaults[biome]++;
            const zone = terrain.hazardZone(c.x, c.y + c.radius, c.z);
            if (biome === Biome.desert) expect(zone).toBe("heat");
            if (biome === Biome.tundra) expect(zone).toBe("cold");
          }
        }
        expect(vaults.every((count) => count >= 3)).toBe(true);
        expect(seals).toBe(1);
      }
    });

    it(
      "makes every random cave system within 3 km walkable",
      () => {
        const terrain = terrainFor(
          SEEDS[(worldSize * 3 + biomeSize) % SEEDS.length],
          {
            worldSize,
            biomeSize,
          },
        );
        const { spawn } = terrain;
        const reach = Math.ceil(3000 / P.caveRegion);
        const [crx0, crz0] = [
          terrain.caves.regionOf(spawn.x / 256),
          terrain.caves.regionOf(spawn.z / 256),
        ];
        let systems = 0;
        for (let crx = crx0 - reach; crx <= crx0 + reach; crx++) {
          for (let crz = crz0 - reach; crz <= crz0 + reach; crz++) {
            const system = terrain.caves.regionSystem(crx, crz);
            if (!system) continue;
            systems++;
            expect(problems(terrain, system)).toEqual([]);
          }
        }
        expect(systems).toBeGreaterThan(10);
      },
      TIMEOUT,
    );
  },
);
