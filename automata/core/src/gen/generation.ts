// Generation of deposits, world objects and ruins (spec section 9,
// catalogue sections 2 and 10). Everything is a function of the world's
// settings, seed and generator version, computed per region on demand and
// cached; nothing is stored. Rules and numbers are in params.ts
// (generation part); the Stage 2 plan's Task 4 explains them.
//
// Order of dependencies, without cycles:
// heights (no flat discs) and caves -> wrecks -> surface deposits
// -> flat discs -> the final surface -> objects;
// caves -> chamber features (cave deposits, wall formations, vaults,
// seals), which look at the rock with the heights without discs.

import { ONE, floorDiv, isqrt, lerpQ, mulQ } from "../math/fixed";
import { HEADINGS, headingOffset } from "../math/directions";
import {
  Rng,
  deriveSeed,
  hash1,
  hash2,
  hash3,
  rangeInt,
  unitQ,
} from "../math/hash";
import { type Biome, type BiomeMap, distanceQ8 } from "../terrain/biomes";
import type { Box, CaveSystem, Caves, Chamber } from "../terrain/caves";
import { type HeightField, rampQ } from "../terrain/height";
import type { GeneratorParams } from "../terrain/params";
import type { WorldPlan } from "../terrain/plan";
import {
  type Collider,
  colliderBounds,
  objectColliders,
  ruinColliders,
} from "./colliders";
import {
  type Deposit,
  DepositKind,
  SURFACE_DEPOSITS,
  caveDepositKind,
  purityOf,
  wallFormationOre,
} from "./deposits";
import { ObjectKind, type WorldObject } from "./objects";
import { type Candidate, regionKey, survives } from "./regions";
import { RuinKind, type Ruin, vaultRelic } from "./ruins";

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { max, abs, ceil } = Math;

const SALT_DEPOSITS = 0xde90;
const SALT_SPAWN_DEPOSITS = 0x5de9;
const SALT_OBJECTS = 0x0b1e;
const SALT_SMALL_OBJECTS = 0x5a11;
const SALT_RUINS = 0x2015;
const SALT_FEATURES = 0xfea7;

const MAX_CACHED_REGIONS = 1 << 14;

// a flat place: deposits and wrecks sit on level ground (catalogue
// section 2's flat footprint)
export interface FlatDisc {
  x: number;
  z: number;
  heightQ: number;
  radius: number;
  blend: number;
}

interface DepositCandidate extends Candidate {
  kind: number;
  purity: number;
  rx: number;
  rz: number;
  partner: { x: number; z: number; purity: number } | null; // a vent's sulfur
}

interface ChamberFeatures {
  deposits: Omit<Deposit, "id">[];
  walls: Omit<WorldObject, "id">[];
  ruins: Ruin[];
}

// caps the number of cached regions; results never depend on the cache
class RegionCache<T> {
  private readonly entries = new Map<number, T>();

  get(rx: number, rz: number, make: () => T): T {
    const key = regionKey(rx, rz);
    let value = this.entries.get(key);
    if (value === undefined) {
      if (this.entries.size >= MAX_CACHED_REGIONS) this.entries.clear();
      value = make();
      this.entries.set(key, value);
    }
    return value;
  }
}

export interface GenerationContext {
  seed: number;
  deposits: number; // AMOUNT_OPTIONS index
  surfaceResources: number;
  params: Readonly<GeneratorParams>;
  biomes: BiomeMap;
  heights: HeightField;
  caves: Caves;
  plan: WorldPlan;
  // the final surface, flat discs included (objects stand on it)
  surfaceHeightQ: (x: number, z: number) => number;
}

export class Generation {
  private readonly params: Readonly<GeneratorParams>;
  private readonly region: number;
  private readonly depositSeed: number;
  private readonly objectSeed: number;
  private readonly smallObjectSeed: number;
  private readonly ruinSeed: number;
  private readonly featureSeed: number;
  private readonly depositScale: number;
  private readonly objectScale: number;

  private readonly candidates = new RegionCache<DepositCandidate[]>();
  private readonly surfaceDeposits = new RegionCache<Deposit[]>();
  private readonly allDeposits = new RegionCache<Deposit[]>();
  private readonly objects = new RegionCache<WorldObject[]>();
  private readonly ruins = new RegionCache<Ruin[]>();
  private readonly wrecks = new RegionCache<Ruin | null>();
  private readonly discs = new RegionCache<FlatDisc[]>();
  private readonly features = new WeakMap<CaveSystem, ChamberFeatures>();
  private spawnCandidates: DepositCandidate[] | null = null;

  constructor(private readonly ctx: GenerationContext) {
    this.params = ctx.params;
    this.region = ctx.params.generationRegion;
    this.depositSeed = deriveSeed(ctx.seed, SALT_DEPOSITS);
    this.objectSeed = deriveSeed(ctx.seed, SALT_OBJECTS);
    this.smallObjectSeed = deriveSeed(ctx.seed, SALT_SMALL_OBJECTS);
    this.ruinSeed = deriveSeed(ctx.seed, SALT_RUINS);
    this.featureSeed = deriveSeed(ctx.seed, SALT_FEATURES);
    this.depositScale = ctx.params.amountScale[ctx.deposits];
    this.objectScale = ctx.params.amountScale[ctx.surfaceResources];
  }

  regionOf(metres: number): number {
    return floorDiv(metres, this.region);
  }

  // --- places to keep clear ----------------------------------------------

  private land(
    x: number,
    z: number,
    minQ: number,
    rise: number,
    reach: number,
  ): boolean {
    const { heights } = this.ctx;
    const height = heights.heightQ(x, z);
    if (height < minQ) return false;
    for (const [dx, dz] of [
      [reach, 0],
      [-reach, 0],
      [0, reach],
      [0, -reach],
      [reach, reach],
      [-reach, -reach],
    ]) {
      if (abs(heights.heightQ(x + dx, z + dz) - height) > rise) return false;
    }
    return true;
  }

  // outside the clearing and the pond, with a margin
  private open(x: number, z: number, margin: number): boolean {
    const { params, plan } = this;
    const clearing = params.clearingRadius + params.clearingBlend + margin;
    const pond = params.pondRadius + params.pondBlend + margin;
    return (
      distanceQ8(x, z) >= clearing * 256 &&
      distanceQ8(x - plan.pondX, z - plan.pondZ) >= pond * 256
    );
  }

  private get plan(): WorldPlan {
    return this.ctx.plan;
  }

  // cave mouths within a distance
  private nearMouth(x: number, z: number, distance: number): boolean {
    const { caves } = this.ctx;
    const near = (system: CaveSystem | null) =>
      system !== null &&
      abs(system.mouthX - x) < distance &&
      abs(system.mouthZ - z) < distance &&
      distanceQ8(system.mouthX - x, system.mouthZ - z) < distance * 256;
    if (caves.planned.some(near)) return true;
    for (
      let crx = caves.regionOf(x - distance);
      crx <= caves.regionOf(x + distance);
      crx++
    ) {
      for (
        let crz = caves.regionOf(z - distance);
        crz <= caves.regionOf(z + distance);
        crz++
      ) {
        if (near(caves.regionSystem(crx, crz))) return true;
      }
    }
    return false;
  }

  private nearWreck(x: number, z: number, distance: number): boolean {
    const cell = this.params.ruinCell;
    for (
      let cx = floorDiv(x - distance, cell);
      cx <= floorDiv(x + distance, cell);
      cx++
    ) {
      for (
        let cz = floorDiv(z - distance, cell);
        cz <= floorDiv(z + distance, cell);
        cz++
      ) {
        const wreck = this.wreckOfCell(cx, cz);
        if (
          wreck !== null &&
          distanceQ8(wreck.x - x, wreck.z - z) < distance * 256
        ) {
          return true;
        }
      }
    }
    return false;
  }

  // --- wrecks (catalogue section 10) --------------------------------------

  wreckOfCell(cx: number, cz: number): Ruin | null {
    return this.wrecks.get(cx, cz, () => this.makeWreck(cx, cz));
  }

  private makeWreck(cx: number, cz: number): Ruin | null {
    const { params, ctx } = this;
    const hash = hash2(this.ruinSeed, cx, cz);
    if (rangeInt(hash, 0, 99) >= params.wreckChancePercent) return null;
    const cell = params.ruinCell;
    const x = cx * cell + rangeInt(hash1(hash, 1), 32, cell - 32);
    const z = cz * cell + rangeInt(hash1(hash, 2), 32, cell - 32);
    const inland = mulQ(this.plan.radius * ONE, params.caveInland);
    if (distanceQ8(x, z) * 256 > inland) return null;
    if (!this.land(x, z, 2 * ONE, 3 * ONE, 6)) return null;
    if (!this.open(x, z, 48) || this.nearMouth(x, z, 32)) return null;
    return {
      id: `wreck:${cx}:${cz}`,
      kind: RuinKind.wreck,
      x,
      z,
      groundQ: ctx.heights.heightQ(x, z),
      turns: rangeInt(hash1(hash, 3), 0, 3),
      biome: ctx.biomes.biomeAt(x, z),
      planned: false,
      sealed: rangeInt(hash1(hash, 4), 0, params.sealedOneIn - 1) === 0,
      relic: null,
    };
  }

  // --- surface deposits ----------------------------------------------------

  // where a surface deposit may lie: level land, clear of the clearing,
  // the pond, cave mouths and wrecks
  private depositSpot(x: number, z: number): boolean {
    const { params } = this;
    return (
      this.land(
        x,
        z,
        2 * ONE,
        params.depositMaxRise * ONE,
        params.depositFlatRadius,
      ) &&
      this.open(x, z, params.depositFlatRadius + params.depositFlatBlend) &&
      !this.nearMouth(x, z, 24) &&
      !this.nearWreck(x, z, 24)
    );
  }

  // the region's candidates before thinning (valid spots only)
  private regionCandidates(rx: number, rz: number): DepositCandidate[] {
    return this.candidates.get(rx, rz, () => {
      const { params, ctx } = this;
      const size = this.region;
      const out: DepositCandidate[] = [];
      SURFACE_DEPOSITS.forEach((rule, index) => {
        const hash = hash3(this.depositSeed, rx, rz, index);
        const area = rule.common
          ? params.depositCommonArea
          : params.depositRareArea;
        const chance = floorDiv(size * size * this.depositScale, area);
        if (unitQ(hash) >= chance) return;
        const x = rx * size + rangeInt(hash1(hash, 1), 0, size - 1);
        const z = rz * size + rangeInt(hash1(hash, 2), 0, size - 1);
        if (!rule.biomes.includes(ctx.biomes.biomeAt(x, z))) return;
        if (!this.depositSpot(x, z)) return;
        let partner: DepositCandidate["partner"] = null;
        let reach = params.depositSpacing;
        if (rule.kind === DepositKind.geothermalVent) {
          const [dx, dz] = headingOffset(
            rangeInt(hash1(hash, 5), 0, HEADINGS - 1),
            params.sulfurOffset,
          );
          reach += params.sulfurOffset;
          if (this.depositSpot(x + dx, z + dz)) {
            partner = {
              x: x + dx,
              z: z + dz,
              purity: purityOf(
                rangeInt(hash1(hash, 6), 0, 99),
                params.purityPercent,
              ),
            };
          }
        }
        out.push({
          x,
          z,
          priority: hash1(hash, 3),
          planned: false,
          reach,
          kind: rule.kind,
          purity: purityOf(
            rangeInt(hash1(hash, 4), 0, 99),
            params.purityPercent,
          ),
          rx,
          rz,
          partner,
        });
      });
      return out;
    });
  }

  // the spawn's guaranteed deposits (#158): each kind at the first spot
  // that works, trying 16 headings at each distance in turn; normal purity
  private spawnDepositCandidates(): DepositCandidate[] {
    if (this.spawnCandidates !== null) return this.spawnCandidates;
    const { params } = this;
    const { spawnX, spawnZ } = this.plan;
    const chosen: DepositCandidate[] = [];
    const rng = new Rng(deriveSeed(this.ctx.seed, SALT_SPAWN_DEPOSITS));
    for (const spec of params.spawnDeposits) {
      const first = rng.int(0, HEADINGS - 1);
      search: for (const distance of spec.distances) {
        for (let turn = 0; turn < HEADINGS; turn++) {
          const [dx, dz] = headingOffset(first + turn, distance);
          const x = spawnX + dx;
          const z = spawnZ + dz;
          const crowded = chosen.some(
            (c) => distanceQ8(c.x - x, c.z - z) < params.depositSpacing * 256,
          );
          if (crowded || !this.depositSpot(x, z)) continue;
          chosen.push({
            x,
            z,
            priority: 0,
            planned: true,
            reach: params.depositSpacing,
            kind: spec.kind,
            purity: 1,
            rx: this.regionOf(x),
            rz: this.regionOf(z),
            partner: null,
          });
          break search;
        }
      }
    }
    this.spawnCandidates = chosen;
    return chosen;
  }

  // the planned deposits near the spawn, as deposits
  spawnDeposits(): Deposit[] {
    return this.spawnDepositCandidates().flatMap((c) =>
      this.surfaceDepositsIn(c.rx, c.rz).filter(
        (d) => d.x === c.x && d.z === c.z && d.kind === c.kind,
      ),
    );
  }

  // surface deposits a region generated: thinned candidates (a vent with
  // its sulfur), then the planned ones that lie in it
  surfaceDepositsIn(rx: number, rz: number): Deposit[] {
    return this.surfaceDeposits.get(rx, rz, () => {
      const { ctx } = this;
      const planned = this.spawnDepositCandidates();
      const others: Candidate[] = [...planned];
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          others.push(...this.regionCandidates(rx + dx, rz + dz));
        }
      }
      const kept: { kind: number; purity: number; x: number; z: number }[] = [];
      for (const c of this.regionCandidates(rx, rz)) {
        if (!survives(c, others)) continue;
        kept.push(c);
        if (c.partner !== null) {
          kept.push({ kind: DepositKind.sulfur, ...c.partner });
        }
      }
      for (const c of planned) {
        if (c.rx === rx && c.rz === rz) kept.push(c);
      }
      return kept.map((d, index) => ({
        id: `dep:${rx}:${rz}:${index}`,
        kind: d.kind,
        purity: d.purity,
        x: d.x,
        z: d.z,
        groundQ: ctx.heights.heightQ(d.x, d.z),
        cave: false,
        biome: ctx.biomes.biomeAt(d.x, d.z),
      }));
    });
  }

  // every deposit a region generated: on the surface, then on the floors
  // of the chambers whose centre lies in it
  depositsIn(rx: number, rz: number): Deposit[] {
    return this.allDeposits.get(rx, rz, () => {
      const surface = this.surfaceDepositsIn(rx, rz);
      const cave = this.chambersIn(rx, rz)
        .flatMap(({ system }) => this.featuresOf(system).deposits)
        .filter((d) => this.regionOf(d.x) === rx && this.regionOf(d.z) === rz);
      return [
        ...surface,
        ...cave.map((d, index) => ({
          ...d,
          id: `dep:${rx}:${rz}:${surface.length + index}`,
        })),
      ];
    });
  }

  // --- flat discs ----------------------------------------------------------

  // the flat places that reach into a region: its neighbours' surface
  // deposits and the wrecks around it
  discsIn(rx: number, rz: number): FlatDisc[] {
    return this.discs.get(rx, rz, () => {
      const { params } = this;
      const size = this.region;
      const out: FlatDisc[] = [];
      const reaches = (x: number, z: number, reach: number) =>
        x + reach > rx * size &&
        x - reach < (rx + 1) * size &&
        z + reach > rz * size &&
        z - reach < (rz + 1) * size;
      const depositReach = params.depositFlatRadius + params.depositFlatBlend;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (const d of this.surfaceDepositsIn(rx + dx, rz + dz)) {
            if (!reaches(d.x, d.z, depositReach)) continue;
            out.push({
              x: d.x,
              z: d.z,
              heightQ: d.groundQ,
              radius: params.depositFlatRadius,
              blend: params.depositFlatBlend,
            });
          }
        }
      }
      const wreckRadius = ceil((params.wreckSize * 3) / 4) + 1;
      const wreckReach = wreckRadius + 6;
      const cell = params.ruinCell;
      for (
        let cx = floorDiv(rx * size - wreckReach, cell);
        cx <= floorDiv((rx + 1) * size + wreckReach, cell);
        cx++
      ) {
        for (
          let cz = floorDiv(rz * size - wreckReach, cell);
          cz <= floorDiv((rz + 1) * size + wreckReach, cell);
          cz++
        ) {
          const wreck = this.wreckOfCell(cx, cz);
          if (wreck === null || !reaches(wreck.x, wreck.z, wreckReach))
            continue;
          out.push({
            x: wreck.x,
            z: wreck.z,
            heightQ: wreck.groundQ,
            radius: wreckRadius,
            blend: 6,
          });
        }
      }
      return out;
    });
  }

  // a column's height with the flat discs applied
  flattenQ(x: number, z: number, heightQ: number): number {
    let height = heightQ;
    for (const disc of this.discsIn(this.regionOf(x), this.regionOf(z))) {
      const t = rampQ(x - disc.x, z - disc.z, disc.radius, disc.blend);
      if (t < ONE) height = lerpQ(disc.heightQ, height, t);
    }
    return height;
  }

  // --- caves: deposits, wall formations, vaults and seals ------------------

  // the cave systems whose chambers have their centre in a region, with
  // those chambers
  private chambersIn(
    rx: number,
    rz: number,
  ): { system: CaveSystem; chamber: Chamber }[] {
    const { caves } = this.ctx;
    const size = this.region;
    const inside = (c: Chamber) =>
      floorDiv(c.x, size) === rx && floorDiv(c.z, size) === rz;
    const out: { system: CaveSystem; chamber: Chamber }[] = [];
    const systems = [
      ...caves.planned,
      caves.regionSystem(caves.regionOf(rx * size), caves.regionOf(rz * size)),
    ];
    for (const system of systems) {
      if (system === null) continue;
      for (const chamber of system.chambers) {
        if (inside(chamber)) out.push({ system, chamber });
      }
    }
    return out;
  }

  // rock under and air over the middle of a chamber's floor (3 x 3 m), with
  // the heights without discs: chambers lie far below any disc
  private flatFloor(c: Chamber): boolean {
    const { caves, heights } = this.ctx;
    const density = (x: number, y: number, z: number) => {
      const terrain = heights.heightQ(x, z) - y * ONE;
      const cave = caves.fieldQ(x, y, z);
      return cave !== null && cave < terrain ? cave : terrain;
    };
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const [x, z] = [c.x + dx, c.z + dz];
        if (
          density(x, c.floorY - 1, z) <= 0 ||
          density(x, c.floorY, z) > 0 ||
          density(x, c.floorY + 2, z) > 0
        ) {
          return false;
        }
      }
    }
    return true;
  }

  private featuresOf(system: CaveSystem): ChamberFeatures {
    let features = this.features.get(system);
    if (features === undefined) {
      features = this.makeFeatures(system);
      this.features.set(system, features);
    }
    return features;
  }

  private makeFeatures(system: CaveSystem): ChamberFeatures {
    const { params } = this;
    const features: ChamberFeatures = { deposits: [], walls: [], ruins: [] };
    for (const c of system.chambers) {
      const hash = hash3(this.featureSeed, c.x, c.y, c.z);
      const floorQ = c.floorY * ONE;
      const place = (kind: number, relic: number | null): Ruin => ({
        id: `${kind === RuinKind.vault ? "vault" : "seal"}:${c.x}:${c.y}:${c.z}`,
        kind,
        x: c.x,
        z: c.z,
        groundQ: floorQ,
        turns: rangeInt(hash1(hash, 1), 0, 3),
        biome: c.biome,
        planned: system.planned,
        sealed: false,
        relic,
      });

      if (c.purpose === "vault") {
        features.ruins.push(place(RuinKind.vault, vaultRelic(c.biome)));
      } else if (c.purpose === "seal") {
        features.ruins.push(place(RuinKind.seal, 3));
      } else if (this.flatFloor(c)) {
        const vault =
          c.radius >= params.vaultMinRadius &&
          rangeInt(hash1(hash, 2), 0, params.vaultOneIn - 1) === 0;
        const seal =
          !vault &&
          c.floorY < params.sealFloor &&
          rangeInt(hash1(hash, 3), 0, params.sealOneIn - 1) === 0;
        if (vault)
          features.ruins.push(place(RuinKind.vault, vaultRelic(c.biome)));
        else if (seal) features.ruins.push(place(RuinKind.seal, 3));
        else {
          const kind = caveDepositKind(
            c.biome,
            c.floorY,
            params.thrumiteDepth,
            params.hazardDepth,
            rangeInt(hash1(hash, 4), 0, 1),
          );
          const chance = mulQ(
            params.caveDepositChancePercent * ONE,
            this.depositScale,
          );
          if (kind !== null && rangeInt(hash1(hash, 5), 0, 99) * ONE < chance) {
            features.deposits.push({
              kind,
              purity: purityOf(
                rangeInt(hash1(hash, 6), 0, 99),
                params.purityPercent,
              ),
              x: c.x,
              z: c.z,
              groundQ: floorQ,
              cave: true,
              biome: c.biome,
            });
          }
        }
      }

      // wall formations around the chamber, at heights above its floor
      const ore = wallFormationOre(
        c.biome,
        c.floorY,
        params.thrumiteDepth,
        params.hazardDepth,
      );
      if (ore === null) continue;
      const first = rangeInt(hash1(hash, 7), 0, HEADINGS - 1);
      for (let i = 0; i < params.wallFormationsPerChamber; i++) {
        const formation = hash1(hash, 8 + i);
        const y = c.floorY + 1 + rangeInt(formation, 0, floorDiv(c.radius, 2));
        const across = isqrt(c.radius * c.radius - (y - c.y) * (y - c.y));
        const [dx, dz] = headingOffset(first + i * 4, max(1, across - 1));
        features.walls.push({
          kind: ObjectKind.wall,
          x: c.x + dx,
          z: c.z + dz,
          groundQ: y * ONE,
          yaw: rangeInt(hash1(formation, 1), 0, 65_535),
          scale: ONE,
          biome: c.biome,
          ore,
        });
      }
    }
    return features;
  }

  // --- world objects -------------------------------------------------------

  // where a surface object may stand
  private objectSpot(
    x: number,
    z: number,
    clearance: number,
    steep: boolean,
  ): boolean {
    const { params, ctx } = this;
    if (ctx.heights.heightQ(x, z) < ONE / 2) return false;
    if (steep && !this.land(x, z, ONE / 2, params.objectMaxRise, 2))
      return false;
    if (!this.open(x, z, 0)) return false;
    if (this.nearMouth(x, z, 10) || this.nearWreck(x, z, 10)) return false;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const d of this.surfaceDepositsIn(
          this.regionOf(x) + dx,
          this.regionOf(z) + dz,
        )) {
          const reach =
            params.depositFlatRadius + params.depositFlatBlend + clearance;
          if (abs(d.x - x) < reach && abs(d.z - z) < reach) return false;
        }
      }
    }
    return true;
  }

  objectsIn(rx: number, rz: number): WorldObject[] {
    return this.objects.get(rx, rz, () => {
      const { params, ctx } = this;
      const out: Omit<WorldObject, "id">[] = [];
      const size = this.region;

      // trees and rock formations: at most one per 8 m cell
      const cell = params.objectCell;
      const cells = floorDiv(size, cell);
      for (let i = 0; i < cells; i++) {
        for (let k = 0; k < cells; k++) {
          const gx = rx * cells + i;
          const gz = rz * cells + k;
          const hash = hash2(this.objectSeed, gx, gz);
          const x = gx * cell + rangeInt(hash1(hash, 1), 1, cell - 1);
          const z = gz * cell + rangeInt(hash1(hash, 2), 1, cell - 1);
          const biome = ctx.biomes.biomeAt(x, z);
          const per = cells * cells;
          const tree = floorDiv(params.trees[biome] * this.objectScale, per);
          const rock = floorDiv(params.rocks[biome] * this.objectScale, per);
          const roll = unitQ(hash);
          const kind =
            roll < tree
              ? ObjectKind.tree
              : roll < tree + rock
                ? ObjectKind.rock
                : null;
          if (kind === null || !this.objectSpot(x, z, 2, true)) continue;
          out.push(this.object(kind, x, z, hash, biome));
        }
      }

      // loose stones and branches: at most one per 4 m cell
      const small = params.smallObjectCell;
      const smallCells = floorDiv(size, small);
      for (let i = 0; i < smallCells; i++) {
        for (let k = 0; k < smallCells; k++) {
          const gx = rx * smallCells + i;
          const gz = rz * smallCells + k;
          const hash = hash2(this.smallObjectSeed, gx, gz);
          const x = gx * small + rangeInt(hash1(hash, 1), 0, small - 1);
          const z = gz * small + rangeInt(hash1(hash, 2), 0, small - 1);
          const biome = ctx.biomes.biomeAt(x, z);
          const per = smallCells * smallCells;
          const stone = floorDiv(params.stones[biome] * this.objectScale, per);
          const branch = floorDiv(
            params.branches[biome] * this.objectScale,
            per,
          );
          const roll = unitQ(hash);
          const kind =
            roll < stone
              ? ObjectKind.stone
              : roll < stone + branch
                ? ObjectKind.branch
                : null;
          if (kind === null || !this.objectSpot(x, z, 0, false)) continue;
          out.push(this.object(kind, x, z, hash, biome));
        }
      }

      // wall formations of the chambers centred in this region
      for (const { system, chamber } of this.chambersIn(rx, rz)) {
        for (const wall of this.featuresOf(system).walls) {
          const near =
            abs(wall.x - chamber.x) <= chamber.radius &&
            abs(wall.z - chamber.z) <= chamber.radius &&
            wall.groundQ >= chamber.floorY * ONE &&
            wall.groundQ <= (chamber.y + chamber.radius) * ONE;
          if (near) out.push(wall);
        }
      }

      const counts = new Map<number, number>();
      return out.map((o) => {
        const index = counts.get(o.kind) ?? 0;
        counts.set(o.kind, index + 1);
        const name = ["tree", "stone", "branch", "rock", "wall"][o.kind];
        return { ...o, id: `${name}:${rx}:${rz}:${index}` };
      });
    });
  }

  private object(
    kind: number,
    x: number,
    z: number,
    hash: number,
    biome: Biome,
  ): Omit<WorldObject, "id"> {
    return {
      kind,
      x,
      z,
      groundQ: this.ctx.surfaceHeightQ(x, z),
      yaw: rangeInt(hash1(hash, 3), 0, 65_535),
      scale: (ONE * 3) / 4 + rangeInt(hash1(hash, 4), 0, ONE / 2),
      biome,
      ore: null,
    };
  }

  // --- ruins ---------------------------------------------------------------

  // the wrecks whose centre lies in a region, and the vaults and seals of
  // the chambers centred in it
  ruinsIn(rx: number, rz: number): Ruin[] {
    return this.ruins.get(rx, rz, () => {
      const size = this.region;
      const cell = this.params.ruinCell;
      const out: Ruin[] = [];
      const wreck = this.wreckOfCell(
        floorDiv(rx * size, cell),
        floorDiv(rz * size, cell),
      );
      if (
        wreck !== null &&
        this.regionOf(wreck.x) === rx &&
        this.regionOf(wreck.z) === rz
      ) {
        out.push(wreck);
      }
      const seen = new Set<string>();
      for (const { system, chamber } of this.chambersIn(rx, rz)) {
        for (const ruin of this.featuresOf(system).ruins) {
          if (
            ruin.x === chamber.x &&
            ruin.z === chamber.z &&
            !seen.has(ruin.id)
          ) {
            seen.add(ruin.id);
            out.push(ruin);
          }
        }
      }
      return out;
    });
  }

  // --- colliders (#205) ----------------------------------------------------

  // the colliders of objects and ruins that overlap a box of metres,
  // without the objects removed says are gone (harvested, #205)
  collidersIn(box: Box, removed?: (objectId: string) => boolean): Collider[] {
    const reach = this.params.wreckSize + 2; // the largest footprint
    const out: Collider[] = [];
    const overlaps = (c: Collider) => {
      const b = colliderBounds(c);
      return (
        b.minX <= (box.maxX + 1) * ONE &&
        b.maxX >= box.minX * ONE &&
        b.minY <= (box.maxY + 1) * ONE &&
        b.maxY >= box.minY * ONE &&
        b.minZ <= (box.maxZ + 1) * ONE &&
        b.maxZ >= box.minZ * ONE
      );
    };
    for (
      let rx = this.regionOf(box.minX - reach);
      rx <= this.regionOf(box.maxX + reach);
      rx++
    ) {
      for (
        let rz = this.regionOf(box.minZ - reach);
        rz <= this.regionOf(box.maxZ + reach);
        rz++
      ) {
        for (const o of this.objectsIn(rx, rz)) {
          if (removed?.(o.id)) continue;
          for (const c of objectColliders(o)) if (overlaps(c)) out.push(c);
        }
        for (const r of this.ruinsIn(rx, rz)) {
          for (const c of ruinColliders(r, this.params.wreckSize)) {
            if (overlaps(c)) out.push(c);
          }
        }
      }
    }
    return out;
  }
}
