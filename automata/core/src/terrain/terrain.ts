// A world's terrain (spec section 9): every function of generation for one
// world, from its stored settings and generatorVersion (review B5). The
// world server, the client's terrain workers and the tests create one per
// world; it computes the world plan once and caches what it generates.
// Nothing here is stored or sent.

import { ONE, floorDiv } from "../math/fixed";
import { type WorldSettings, worldRadius } from "../world/settings";
import { type Biome, BiomeMap, type BiomeWeight } from "./biomes";
import { type Box, type CavePiece, Caves } from "./caves";
import {
  type DensitySource,
  POSITION_SCALE,
  densityAtQ,
  densityBlockQ,
  findGroundIn,
  sampleDensityQ,
} from "./density";
import { HeightField } from "./height";
import { type GeneratorParams, generatorParams } from "./params";
import { type WorldPlan, planWorld } from "./plan";
import { isWaterAbove, waterDepthOverQ } from "./water";
import { type HazardZone, hazardZoneIn } from "./zones";

// a player's position in 1/256 m and yaw in wire units (spec section 7)
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export class Terrain implements DensitySource {
  readonly params: Readonly<GeneratorParams>;
  readonly radius: number;
  readonly biomes: BiomeMap;
  readonly plan: WorldPlan;
  readonly heights: HeightField;
  readonly caves: Caves;
  readonly spawn: Pose;

  constructor(
    readonly settings: Readonly<WorldSettings>,
    readonly generatorVersion: number,
  ) {
    this.params = generatorParams(generatorVersion);
    const { seed, biomeSize, relief } = settings;
    this.radius = worldRadius(settings);
    this.biomes = new BiomeMap(seed, biomeSize, this.params);
    this.plan = planWorld(
      seed,
      this.radius,
      biomeSize,
      this.biomes,
      this.params,
    );
    this.heights = new HeightField(
      seed,
      relief,
      this.biomes,
      this.plan,
      this.params,
    );
    this.caves = new Caves(
      seed,
      this.biomes,
      this.heights,
      this.plan,
      this.params,
    );
    this.spawn = this.findSpawn();
  }

  // --- surface ------------------------------------------------------------

  // the ground's height at integer metres, Q16.16
  surfaceHeightQ(x: number, z: number): number {
    return this.heights.heightQ(x, z);
  }

  biomeAt(x: number, z: number): Biome {
    return this.biomes.biomeAt(x, z);
  }

  biomeWeights(x: number, z: number): BiomeWeight[] {
    return this.biomes.weights(x, z);
  }

  // open water at a lattice point (#132)
  isWater(x: number, y: number, z: number): boolean {
    return isWaterAbove(this.surfaceHeightQ(x, z), y);
  }

  waterDepthQ(x: number, z: number): number {
    return waterDepthOverQ(this.surfaceHeightQ(x, z));
  }

  hazardZone(x: number, y: number, z: number): HazardZone | null {
    return hazardZoneIn(this.biomeAt(x, z), y, this.params.hazardDepth);
  }

  // --- density ------------------------------------------------------------

  caveFieldQ(x: number, y: number, z: number): number | null {
    return this.caves.fieldQ(x, y, z);
  }

  cavePiecesIn(box: Box): CavePiece[] {
    return this.caves.piecesIn(box);
  }

  densityQ(x: number, y: number, z: number): number {
    return densityAtQ(this, x, y, z);
  }

  densityBlock(
    x0: number,
    y0: number,
    z0: number,
    nx: number,
    ny: number,
    nz: number,
  ): Int32Array {
    return densityBlockQ(this, x0, y0, z0, nx, ny, nz);
  }

  // at a position in 1/256 m
  sampleDensityQ(px: number, py: number, pz: number): number {
    return sampleDensityQ(this, px, py, pz);
  }

  findGround(px: number, py: number, pz: number): number | null {
    return findGroundIn(this, px, py, pz);
  }

  // the spawn at the clearing's edge, on its ground, facing the origin
  private findSpawn(): Pose {
    const { spawnX, spawnZ, spawnYaw } = this.plan;
    const x = spawnX * POSITION_SCALE;
    const z = spawnZ * POSITION_SCALE;
    const above =
      floorDiv(this.surfaceHeightQ(spawnX, spawnZ), ONE / POSITION_SCALE) +
      4 * POSITION_SCALE;
    const y = this.findGround(x, above, z);
    if (y === null) throw new Error("the spawn has no ground");
    return { x, y, z, yaw: spawnYaw };
  }
}

export function createTerrain(
  settings: Readonly<WorldSettings>,
  generatorVersion: number,
): Terrain {
  return new Terrain(settings, generatorVersion);
}
