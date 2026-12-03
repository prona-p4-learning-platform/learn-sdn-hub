// Biomes (#15, #38): a map of biome sites on a jittered grid. Every point
// belongs to the biome of its nearest site; relief and colours blend near
// cell borders. The site at the origin is grassland or forest (#38, #203),
// and its four axis neighbours take the other four biomes, so every biome
// lies within about 1.3 cells of the spawn (#71, #96, #206). Other sites
// take their biome from low-frequency climate noise, so biomes form
// regions rather than a patchwork.

import { ONE, floorDiv, isqrt } from "../math/fixed";
import { deriveSeed, hash1, hash2, rangeInt } from "../math/hash";
import { latticeQ, noise2Q } from "./noise";
import type { GeneratorParams } from "./params";

// stored order: never reorder, generation and saved state depend on it
export const BIOMES = [
  "grassland",
  "forest",
  "highlands",
  "desert",
  "tundra",
] as const;

export type BiomeName = (typeof BIOMES)[number];

export const Biome = {
  grassland: 0,
  forest: 1,
  highlands: 2,
  desert: 3,
  tundra: 4,
} as const;

export type Biome = (typeof Biome)[BiomeName];

export const BIOME_COUNT = BIOMES.length;

// render data (#14, #38): ground and leaf colours as RGB bytes
export const GROUND_COLOURS: readonly (readonly [number, number, number])[] = [
  [106, 153, 78], // grassland: green
  [70, 98, 54], // forest: dark green and brown
  [128, 124, 118], // highlands: grey rock
  [219, 196, 140], // desert: sand
  [236, 240, 244], // tundra: snow
];

export const LEAF_COLOURS: readonly (readonly [number, number, number])[] = [
  [110, 180, 70], // grassland: fresh green
  [38, 98, 44], // forest: dark green
  [150, 170, 70], // highlands: yellow-green
  [128, 128, 60], // desert: olive
  [130, 170, 160], // tundra: pale blue-green
];

export interface BiomeSite {
  i: number; // grid cell
  k: number;
  x: number; // metres
  z: number;
  biome: Biome;
}

// a biome's share at a point, Q16.16; the shares of a point sum to ONE
export interface BiomeWeight {
  biome: Biome;
  weight: number;
}

// salts that derive the biome map's seeds from the world seed
const SALT_SITES = 0x5173;
const SALT_TEMPERATURE = 0x7e3b;
const SALT_MOISTURE = 0x3015;
const SALT_RUGGED = 0x4a6d;
const SALT_FORCED = 0xf0ce;

// the four axis neighbours of the origin's cell, in the order they take
// the forced biomes
export const AXIS_CELLS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

// distance in Q8 metres (1/256 m); exact for |dx|, |dz| < 2^17
export function distanceQ8(dx: number, dz: number): number {
  return isqrt((dx * dx + dz * dz) * 65_536);
}

export class BiomeMap {
  readonly cell: number;
  readonly originBiome: Biome;
  // biomes of the axis cells, in AXIS_CELLS order
  readonly axisBiomes: readonly Biome[];

  private readonly sites = new Map<number, BiomeSite>();
  private readonly siteSeed: number;
  private readonly climateSeeds: readonly [number, number, number];
  private readonly jitter: number;

  constructor(
    seed: number,
    biomeSize: number,
    private readonly params: Readonly<GeneratorParams>,
  ) {
    this.cell = params.biomeCell[biomeSize];
    this.jitter = floorDiv(this.cell, params.biomeJitterDivisor);
    this.siteSeed = deriveSeed(seed, SALT_SITES);
    this.climateSeeds = [
      deriveSeed(seed, SALT_TEMPERATURE),
      deriveSeed(seed, SALT_MOISTURE),
      deriveSeed(seed, SALT_RUGGED),
    ];

    // grassland or forest at the origin; the other four biomes go to the
    // axis cells in a seeded order (a Fisher-Yates shuffle)
    const forced = deriveSeed(seed, SALT_FORCED);
    this.originBiome = rangeInt(hash1(forced, 0), 0, 1) as Biome;
    const rest = ([0, 1, 2, 3, 4] as Biome[]).filter(
      (biome) => biome !== this.originBiome,
    );
    for (let i = rest.length - 1; i > 0; i--) {
      const j = rangeInt(hash1(forced, 1 + i), 0, i);
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    this.axisBiomes = rest;
  }

  // the site of grid cell (i, k): cell centres lie at multiples of the cell
  // size, sites up to a quarter cell away; the origin's site is the origin
  site(i: number, k: number): BiomeSite {
    const key = (i + 32_768) * 65_536 + (k + 32_768);
    let site = this.sites.get(key);
    if (site === undefined) {
      site = this.makeSite(i, k);
      this.sites.set(key, site);
    }
    return site;
  }

  // the biome of the nearest site
  biomeAt(x: number, z: number): Biome {
    return this.nearest(x, z).biome;
  }

  // the nearest site
  nearest(x: number, z: number): BiomeSite {
    const ci = floorDiv(x + floorDiv(this.cell, 2), this.cell);
    const ck = floorDiv(z + floorDiv(this.cell, 2), this.cell);
    let best = this.site(ci, ck);
    let bestDistance = squared(x - best.x, z - best.z);
    for (let di = -1; di <= 1; di++) {
      for (let dk = -1; dk <= 1; dk++) {
        if (di === 0 && dk === 0) continue;
        const site = this.site(ci + di, ck + dk);
        const distance = squared(x - site.x, z - site.z);
        if (
          distance < bestDistance ||
          (distance === bestDistance && tieBreak(site, best))
        ) {
          best = site;
          bestDistance = distance;
        }
      }
    }
    return best;
  }

  // the biomes' shares at a point. A site counts with the margin by which
  // it is less than the blend width farther away than the nearest site, so
  // the shares change continuously everywhere, also where three cells meet.
  weights(x: number, z: number): BiomeWeight[] {
    const ci = floorDiv(x + floorDiv(this.cell, 2), this.cell);
    const ck = floorDiv(z + floorDiv(this.cell, 2), this.cell);
    const distances: number[] = [];
    const biomes: Biome[] = [];
    let nearest = Infinity;
    for (let di = -1; di <= 1; di++) {
      for (let dk = -1; dk <= 1; dk++) {
        const site = this.site(ci + di, ck + dk);
        const distance = distanceQ8(x - site.x, z - site.z);
        distances.push(distance);
        biomes.push(site.biome);
        if (distance < nearest) nearest = distance;
      }
    }

    const blend = this.params.biomeBlend * 256;
    const margins = new Array<number>(BIOME_COUNT).fill(0);
    let total = 0;
    for (let i = 0; i < distances.length; i++) {
      const margin = blend - (distances[i] - nearest);
      if (margin > 0) {
        margins[biomes[i]] += margin;
        total += margin;
      }
    }

    const weights: BiomeWeight[] = [];
    let assigned = 0;
    let largest = -1;
    for (let biome = 0; biome < BIOME_COUNT; biome++) {
      if (margins[biome] === 0) continue;
      const weight = floorDiv(margins[biome] * ONE, total);
      weights.push({ biome: biome as Biome, weight });
      assigned += weight;
      if (largest < 0 || weight > weights[largest].weight) {
        largest = weights.length - 1;
      }
    }
    // rounding remainder to the largest share, so the shares sum to ONE
    weights[largest].weight += ONE - assigned;
    return weights;
  }

  private makeSite(i: number, k: number): BiomeSite {
    if (i === 0 && k === 0) {
      return { i, k, x: 0, z: 0, biome: this.originBiome };
    }
    const hash = hash2(this.siteSeed, i, k);
    const x = i * this.cell + rangeInt(hash, -this.jitter, this.jitter);
    const z =
      k * this.cell + rangeInt(hash1(hash, 1), -this.jitter, this.jitter);
    const axis = AXIS_CELLS.findIndex(([ai, ak]) => ai === i && ak === k);
    const biome = axis >= 0 ? this.axisBiomes[axis] : this.climate(x, z);
    return { i, k, x, z, biome };
  }

  // temperature, moisture and ruggedness at a site
  private climate(x: number, z: number): Biome {
    const wavelength = this.cell * this.params.climateWavelengthCells;
    const at = (seed: number) =>
      noise2Q(seed, latticeQ(x, wavelength), latticeQ(z, wavelength));
    const [temperatureSeed, moistureSeed, ruggedSeed] = this.climateSeeds;
    const { params } = this;
    if (at(ruggedSeed) > params.highlandsRugged) return Biome.highlands;
    const temperature = at(temperatureSeed);
    if (temperature < params.tundraTemperature) return Biome.tundra;
    const moisture = at(moistureSeed);
    if (
      temperature > params.desertTemperature &&
      moisture < params.desertMoisture
    ) {
      return Biome.desert;
    }
    if (moisture > params.forestMoisture) return Biome.forest;
    return Biome.grassland;
  }
}

function squared(dx: number, dz: number): number {
  return dx * dx + dz * dz;
}

// equidistant sites: the one with the smaller cell wins, so the answer
// never depends on the order of the search
function tieBreak(site: BiomeSite, best: BiomeSite): boolean {
  return site.i < best.i || (site.i === best.i && site.k < best.k);
}
