// The world plan: what generation places on purpose before anything is
// random, so the guarantees hold by construction (Stage 2 plan, Task 2).
// It is computed once per world from the settings and seed:
// - the forced biome sites (the origin and its four axis neighbours, #71,
//   #96, #206), each lifted to land;
// - the clearing at the origin and the spawn at its edge (#203);
// - the guaranteed pond near the spawn (#158);
// - one planned cave system per forced site, holding that biome's vault
//   chambers (3 per biome, desert and tundra vaults in their hazard zones,
//   #157) and, under the origin, the ancient seal (catalogue section 10).

import { floorDiv } from "../math/fixed";
import { HEADINGS, headingOffset, headingYaw } from "../math/directions";
import { Rng, deriveSeed } from "../math/hash";
import { AXIS_CELLS, Biome, type BiomeMap, type BiomeSite } from "./biomes";
import type { GeneratorParams } from "./params";

export interface Lift {
  x: number;
  z: number;
  radius: number;
}

export type PlannedChamberKind = "vault" | "seal";

export interface PlannedChamber {
  kind: PlannedChamberKind;
  biome: Biome; // the biome it lies in (its vault's relic, #67)
  x: number;
  y: number; // centre
  z: number;
  radius: number;
}

export interface PlannedSystem {
  biome: Biome;
  mouthX: number;
  mouthZ: number;
  chambers: PlannedChamber[];
  seed: number;
}

export interface WorldPlan {
  radius: number;
  bound: number; // every biome within this distance of the spawn (#206)
  sites: BiomeSite[]; // the origin's first, then the axis cells
  lifts: Lift[];
  spawnX: number;
  spawnZ: number;
  spawnYaw: number; // wire units, facing the origin
  pondX: number;
  pondZ: number;
  systems: PlannedSystem[];
}

const SALT_SPAWN = 0x59a1;
const SALT_POND = 0x90de;
const SALT_SYSTEMS = 0x5c57;

const VAULT_RADIUS = 12;
const SEAL_RADIUS = 16;
const HEADING_SPREAD = 5; // between a system's chambers, of 16

export function planWorld(
  seed: number,
  radius: number,
  biomeSize: number,
  biomes: BiomeMap,
  params: Readonly<GeneratorParams>,
): WorldPlan {
  const cell = biomes.cell;
  const sites = [
    biomes.site(0, 0),
    ...AXIS_CELLS.map(([i, k]) => biomes.site(i, k)),
  ];
  const lifts: Lift[] = sites.map((site, index) => ({
    x: site.x,
    z: site.z,
    radius: index === 0 ? params.originLiftRadius : params.siteLiftRadius,
  }));

  // the spawn on a ring around the clearing, facing the origin (#203)
  const spawnRng = new Rng(deriveSeed(seed, SALT_SPAWN));
  const spawnHeading = spawnRng.int(0, HEADINGS - 1);
  const [spawnX, spawnZ] = headingOffset(spawnHeading, params.spawnDistance);
  const spawnYaw = headingYaw(spawnHeading + HEADINGS / 2);

  // the pond, beyond the origin's lift and short of the axis sites' lifts
  const pondRng = new Rng(deriveSeed(seed, SALT_POND));
  const [pondDx, pondDz] = headingOffset(
    pondRng.int(0, HEADINGS - 1),
    pondRng.int(params.pondDistanceMin, params.pondDistanceMax),
  );

  const systemsRng = new Rng(deriveSeed(seed, SALT_SYSTEMS));
  const systems = sites.map((site, index) => {
    const isOrigin = index === 0;
    const hazard = site.biome === Biome.desert || site.biome === Biome.tundra;
    const [deepest, shallowest] = hazard
      ? params.vaultDepthHazard
      : params.vaultDepthShallow;
    const firstHeading = systemsRng.int(0, HEADINGS - 1);

    // vaults within a quarter cell of the site, where the biome is the
    // site's for sure
    const chambers: PlannedChamber[] = [];
    const near = floorDiv(cell, 8);
    const far = floorDiv(cell, 4) - VAULT_RADIUS - 16;
    for (let v = 0; v < params.vaultsPerBiome; v++) {
      const [dx, dz] = headingOffset(
        firstHeading + v * HEADING_SPREAD,
        systemsRng.int(near, far),
      );
      chambers.push({
        kind: "vault",
        biome: site.biome,
        x: site.x + dx,
        y: systemsRng.int(deepest, shallowest),
        z: site.z + dz,
        radius: VAULT_RADIUS,
      });
    }

    let mouthX = site.x;
    let mouthZ = site.z;
    if (isOrigin) {
      // the seal, under the origin's system (within 3 km of the spawn)
      const [dx, dz] = headingOffset(
        firstHeading + params.vaultsPerBiome * HEADING_SPREAD - 2,
        systemsRng.int(params.sealDistance[0], params.sealDistance[1]),
      );
      chambers.push({
        kind: "seal",
        biome: biomes.biomeAt(dx, dz),
        x: dx,
        y: systemsRng.int(params.sealDepth[0], params.sealDepth[1]),
        z: dz,
        radius: SEAL_RADIUS,
      });
      // the mouth outside the clearing, opposite the spawn
      [mouthX, mouthZ] = headingOffset(
        spawnHeading + HEADINGS / 2,
        params.originEntranceDistance,
      );
    }
    return {
      biome: site.biome,
      mouthX,
      mouthZ,
      chambers,
      seed: systemsRng.next(),
    };
  });

  return {
    radius,
    bound: params.biomeBound[biomeSize],
    sites,
    lifts,
    spawnX,
    spawnZ,
    spawnYaw,
    pondX: spawnX + pondDx,
    pondZ: spawnZ + pondDz,
    systems,
  };
}
