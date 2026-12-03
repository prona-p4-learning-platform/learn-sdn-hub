import { HEADINGS, headingYaw } from "../../src/math/directions";
import { Biome } from "../../src/terrain/biomes";
import { PARAMS_V1 } from "../../src/terrain/params";
import { SEEDS, terrainFor } from "./fixtures";

// the world plan: forced sites, clearing and spawn (#203), pond (#158),
// planned vaults and seal (#157, catalogue section 10)

const P = PARAMS_V1;

describe("world plan", () => {
  it.each([0, 1, 2])(
    "places the spawn at the clearing's edge, facing the origin (biome size %i)",
    (biomeSize) => {
      for (const seed of SEEDS) {
        const { plan } = terrainFor(seed, { biomeSize });
        const distance = Math.hypot(plan.spawnX, plan.spawnZ);
        expect(Math.abs(distance - P.spawnDistance)).toBeLessThan(1);
        // the yaw points back at the origin: one of 16 headings
        const heading = plan.spawnYaw / headingYaw(1);
        expect(Number.isInteger(heading)).toBe(true);
        const facing = (heading * 2 * Math.PI) / HEADINGS;
        const [fx, fz] = [Math.sin(facing), -Math.cos(facing)];
        expect(fx * -plan.spawnX + fz * -plan.spawnZ).toBeGreaterThan(
          distance * 0.99,
        );
      }
    },
  );

  it("puts the pond 260-340 m from the spawn, outside the origin's lift", () => {
    for (const seed of SEEDS) {
      const { plan } = terrainFor(seed);
      const fromSpawn = Math.hypot(
        plan.pondX - plan.spawnX,
        plan.pondZ - plan.spawnZ,
      );
      expect(fromSpawn).toBeGreaterThanOrEqual(P.pondDistanceMin - 1);
      expect(fromSpawn).toBeLessThanOrEqual(P.pondDistanceMax + 1);
      const fromOrigin = Math.hypot(plan.pondX, plan.pondZ);
      expect(fromOrigin - P.pondRadius - P.pondBlend).toBeGreaterThan(
        P.originLiftRadius,
      );
    }
  });

  it.each([0, 1, 2])(
    "plans three vaults per biome in that biome (biome size %i)",
    (biomeSize) => {
      for (const seed of SEEDS) {
        const terrain = terrainFor(seed, { biomeSize });
        const vaults = terrain.plan.systems.flatMap((s) =>
          s.chambers.filter((c) => c.kind === "vault"),
        );
        for (let biome = 0; biome < 5; biome++) {
          const own = vaults.filter((v) => v.biome === biome);
          expect(own).toHaveLength(P.vaultsPerBiome);
          for (const vault of own) {
            expect(terrain.biomeAt(vault.x, vault.z)).toBe(biome);
            const hazard = biome === Biome.desert || biome === Biome.tundra;
            if (hazard) {
              // the whole chamber lies in its hazard zone (#157)
              expect(vault.y + vault.radius).toBeLessThan(P.hazardDepth);
              expect(
                terrain.hazardZone(vault.x, vault.y + vault.radius, vault.z),
              ).toBe(biome === Biome.desert ? "heat" : "cold");
            }
          }
        }
      }
    },
  );

  it("plans the seal below -100 m within 3 km of the spawn", () => {
    for (const seed of SEEDS) {
      const { plan } = terrainFor(seed);
      const seals = plan.systems.flatMap((s) =>
        s.chambers.filter((c) => c.kind === "seal"),
      );
      expect(seals).toHaveLength(1);
      const [seal] = seals;
      expect(seal.y - Math.floor(seal.radius / 2)).toBeLessThan(-100);
      expect(
        Math.hypot(seal.x - plan.spawnX, seal.z - plan.spawnZ),
      ).toBeLessThan(3000);
    }
  });
});
