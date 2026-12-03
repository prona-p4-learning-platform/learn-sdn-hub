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

  // deposits (catalogue section 2)
  generationRegion: number; // deposits and objects per region
  depositCommonArea: number; // m^2 of its biome per deposit of a common kind
  depositRareArea: number; // m^2 of its biome per deposit of a rarer kind
  amountScale: readonly number[]; // sparse / normal / rich, Q16.16 (#45)
  depositSpacing: number;
  depositFlatRadius: number; // the ground is flat within, for extractors
  depositFlatBlend: number;
  depositMaxRise: number; // over the footprint and around it
  purityPercent: readonly [number, number, number]; // impure, normal, pure
  caveDepositChancePercent: number; // per eligible chamber, normal deposits
  thrumiteDepth: number; // floors below this: thrumite (forest, highlands)
  sulfurOffset: number; // from its geothermal vent
  spawnDeposits: readonly SpawnDeposit[]; // #158

  // world objects (#14, #19, #70)
  objectCell: number; // trees and rock formations, one per cell at most
  smallObjectCell: number; // loose stones and branches
  trees: readonly number[]; // per region of generationRegion^2, by Biome
  stones: readonly number[];
  branches: readonly number[];
  rocks: readonly number[];
  wallFormationsPerChamber: number;
  objectMaxRise: number; // trees and rocks: over 2 m around them

  // ruins (catalogue section 10)
  ruinCell: number;
  wreckChancePercent: number;
  wreckSize: number;
  sealedOneIn: number;
  vaultOneIn: number; // random chambers of at least vaultMinRadius
  vaultMinRadius: number;
  sealOneIn: number; // random chambers with floors below sealFloor
  sealFloor: number;
}

export interface SpawnDeposit {
  kind: number; // DepositKind
  distances: readonly number[]; // tried in order, from the spawn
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

  generationRegion: 64,
  depositCommonArea: 200 * 200,
  depositRareArea: 400 * 400,
  amountScale: [ONE / 2, ONE, (ONE * 3) / 2],
  depositSpacing: 24,
  depositFlatRadius: 4,
  depositFlatBlend: 4,
  depositMaxRise: 4,
  purityPercent: [30, 50, 20],
  caveDepositChancePercent: 50,
  thrumiteDepth: -30,
  sulfurOffset: 16,
  // stone, copper ore, coal, limestone, iron ore (#158)
  spawnDeposits: [
    { kind: 0, distances: [70, 80, 90] },
    { kind: 2, distances: [130, 155, 180] },
    { kind: 1, distances: [130, 155, 180] },
    { kind: 4, distances: [260, 360, 460] },
    { kind: 3, distances: [620, 760, 900] },
  ],

  objectCell: 8,
  smallObjectCell: 4,
  // grassland, forest, highlands, desert, tundra
  trees: [6, 28, 4, 0, 5],
  stones: [6, 6, 6, 6, 6],
  branches: [4, 15, 3, 0, 3],
  rocks: [1, 1, 3, 1, 1],
  wallFormationsPerChamber: 4,
  objectMaxRise: (ONE * 3) / 2,

  ruinCell: 256,
  wreckChancePercent: 73,
  wreckSize: 8,
  sealedOneIn: 3,
  vaultOneIn: 8,
  vaultMinRadius: 10,
  sealOneIn: 16,
  sealFloor: -100,
};

export const PARAMS_V1: Readonly<GeneratorParams> = Object.freeze(V1);

export function generatorParams(version: number): Readonly<GeneratorParams> {
  if (version === 1) return PARAMS_V1;
  throw new RangeError(`unknown generator version ${version}`);
}
