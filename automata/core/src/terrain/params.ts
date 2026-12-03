// The numbers of world generation, one frozen table per generator version
// (review B5): a version's table never changes once the version is
// released. Lengths are integer metres; factors are Q16.16. Biome cells and
// bounds are #206; the rest are starting values of the Stage 2 plan
// (Task 2), proposed in the decision log.

import { ONE } from "../math/fixed";

export interface BiomeRelief {
  base: number; // metres
  amplitude: number; // metres, times the shared height noise
}

export interface GeneratorParams {
  // biome sites on a jittered grid; per biome size option (#206)
  biomeCell: readonly number[];
  biomeBound: readonly number[];
  biomeJitterDivisor: number; // jitter up to cell / divisor either way
  biomeBlend: number; // width of the blend band at cell borders
  climateWavelengthCells: number; // climate noise wavelength, in cells
  // climate thresholds (Q16.16 of the noise), chosen from the noise's
  // quantiles so each biome covers about a fifth of the world
  highlandsRugged: number; // above: highlands
  tundraTemperature: number; // below: tundra
  desertTemperature: number; // above, and moisture below desertMoisture
  desertMoisture: number;
  forestMoisture: number; // above: forest, else grassland

  // heights: one shared noise field scaled per biome
  heightStep: number; // spacing of the height lattice
  heightWavelength: number;
  heightOctaves: number;
  relief: readonly BiomeRelief[]; // by Biome
  reliefScale: readonly number[]; // per relief option, Q16.16
  ridgeAmplitude: number; // highlands
  ridgeWavelength: number;
  duneAmplitude: number; // desert
  duneWavelength: number;
  maxHeight: number;

  // lakes and the sea (#132)
  lakeWavelength: number;
  lakeThreshold: number; // Q16.16 of the basin noise
  lakeRamp: number; // Q16.16 of the basin noise from shore to floor
  lakeFloor: number;
  coastStart: number; // Q16.16 of the radius
  seaFloor: number;

  // the clearing at the origin and the spawn (#203)
  clearingRadius: number;
  clearingBlend: number;
  clearingMinHeight: number;
  spawnDistance: number;
  liftHeight: number; // planned places stay at least this high
  originLiftRadius: number;
  siteLiftRadius: number;
  liftBlend: number;

  // the guaranteed pond near the spawn (#158)
  pondDistanceMin: number;
  pondDistanceMax: number;
  pondRadius: number;
  pondBlend: number;
  pondFloor: number;

  // caves (#69, #70, #71)
  caveRegion: number;
  caveChancePercent: number;
  caveChanceHighlandsPercent: number;
  caveInland: number; // Q16.16 of the radius; no cave system beyond
  caveCeiling: number; // tunnel and chamber tops stay below this
  caveFloor: number; // nothing lower
  tunnelRadiusMin: number; // Q16.16 metres
  tunnelRadiusMax: number;
  tunnelRadiusStep: number; // largest change between joined tunnels
  tunnelStep: number; // horizontal length of a tunnel step
  spiralRadius: number;
  chamberRadiusMin: number;
  chamberRadiusMax: number;
  chambersMin: number;
  chambersMax: number;
  entranceCandidates: number;
  entranceMinHeight: number;
  entranceMaxRise: number; // over 8 m around the mouth
  entranceClearance: number; // from the origin
  caveDepth: readonly number[]; // deepest chamber centre, by Biome

  // planned chambers: vaults per biome and the seal (catalogue section 10)
  vaultsPerBiome: number;
  vaultDepthShallow: readonly [number, number]; // chamber centre range
  vaultDepthHazard: readonly [number, number]; // desert and tundra (#157)
  sealDepth: readonly [number, number];
  sealDistance: readonly [number, number]; // from the origin
  originEntranceDistance: number;

  hazardDepth: number; // zones below this, in desert and tundra (#143)
}

const V1: GeneratorParams = {
  biomeCell: [768, 1024, 1536],
  biomeBound: [1500, 2000, 3000],
  biomeJitterDivisor: 4,
  biomeBlend: 64,
  climateWavelengthCells: 4,
  highlandsRugged: (ONE * 23) / 100,
  tundraTemperature: -(ONE * 18) / 100,
  desertTemperature: 0,
  desertMoisture: 0,
  forestMoisture: ONE / 10,

  heightStep: 2,
  heightWavelength: 256,
  heightOctaves: 5,
  // grassland, forest, highlands, desert, tundra
  relief: [
    { base: 8, amplitude: 10 },
    { base: 12, amplitude: 18 },
    { base: 40, amplitude: 50 },
    { base: 6, amplitude: 8 },
    { base: 16, amplitude: 24 },
  ],
  reliefScale: [(ONE * 6) / 10, ONE, (ONE * 3) / 2],
  ridgeAmplitude: 30,
  ridgeWavelength: 192,
  duneAmplitude: 3,
  duneWavelength: 40,
  maxHeight: 160,

  lakeWavelength: 700,
  lakeThreshold: (ONE * 36) / 100,
  lakeRamp: (ONE * 16) / 100,
  lakeFloor: -12,
  coastStart: (ONE * 85) / 100,
  seaFloor: -24,

  clearingRadius: 48,
  clearingBlend: 32,
  clearingMinHeight: 4,
  spawnDistance: 56,
  liftHeight: 2,
  originLiftRadius: 160,
  siteLiftRadius: 64,
  liftBlend: 48,

  pondDistanceMin: 260,
  pondDistanceMax: 340,
  pondRadius: 24,
  pondBlend: 16,
  pondFloor: -3,

  caveRegion: 512,
  caveChancePercent: 60,
  caveChanceHighlandsPercent: 80,
  caveInland: (ONE * 80) / 100,
  caveCeiling: -18,
  caveFloor: -150,
  tunnelRadiusMin: (ONE * 5) / 2,
  tunnelRadiusMax: 4 * ONE,
  tunnelRadiusStep: ONE / 2,
  tunnelStep: 16,
  spiralRadius: 20,
  chamberRadiusMin: 8,
  chamberRadiusMax: 16,
  chambersMin: 2,
  chambersMax: 5,
  entranceCandidates: 12,
  entranceMinHeight: 4,
  entranceMaxRise: 4,
  entranceClearance: 160,
  // grassland, forest, highlands, desert, tundra
  caveDepth: [-60, -100, -100, -140, -140],

  vaultsPerBiome: 3,
  vaultDepthShallow: [-90, -40],
  vaultDepthHazard: [-130, -80],
  sealDepth: [-130, -112],
  sealDistance: [150, 180],
  originEntranceDistance: 112,

  hazardDepth: -60,
};

export const PARAMS_V1: Readonly<GeneratorParams> = Object.freeze(V1);

export function generatorParams(version: number): Readonly<GeneratorParams> {
  if (version === 1) return PARAMS_V1;
  throw new RangeError(`unknown generator version ${version}`);
}
