// The surface heightfield (spec section 9, #132, #168, #203). Heights are
// computed on a lattice of params.heightStep metres and interpolated
// bilinearly in between, so a chunk needs a quarter of the noise
// evaluations. Each lattice node takes, in order:
// 1. the biomes' relief: one shared fractal noise field, scaled and offset
//    by the blended biome relief and the relief setting; ridges in the
//    highlands, dunes in the desert;
// 2. lakes, where a low-frequency basin noise is high;
// 3. the coast: from 85 % of the radius the ground sinks to the sea floor;
// 4. lifts: the planned places stay land;
// 5. the clearing at the origin (#203);
// 6. the pond near the spawn (#158).
// Heights are Q16.16 metres, between the sea floor and params.maxHeight.

import {
  HALF,
  ONE,
  clamp,
  divQ,
  fadeQ,
  floorDiv,
  lerpQ,
  mulQ,
} from "../math/fixed";
import { deriveSeed } from "../math/hash";
import { Biome, type BiomeMap, distanceQ8 } from "./biomes";
import { fractal2Q, latticeQ, noise2Q } from "./noise";
import type { GeneratorParams } from "./params";
import type { WorldPlan } from "./plan";

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { max, min, abs } = Math;

const SALT_HEIGHT = 0x4e16;
const SALT_RIDGE = 0x41d6;
const SALT_DUNE = 0xd0e5;
const SALT_LAKE = 0x1a4e;

const MAX_CACHED_NODES = 1 << 18;

export class HeightField {
  readonly clearingHeightQ: number;

  private readonly nodes = new Map<number, number>();
  private readonly heightSeed: number;
  private readonly ridgeSeed: number;
  private readonly duneSeed: number;
  private readonly lakeSeed: number;
  private readonly reliefScale: number;
  private readonly step: number;

  constructor(
    seed: number,
    relief: number,
    private readonly biomes: BiomeMap,
    private readonly plan: WorldPlan,
    private readonly params: Readonly<GeneratorParams>,
  ) {
    this.heightSeed = deriveSeed(seed, SALT_HEIGHT);
    this.ridgeSeed = deriveSeed(seed, SALT_RIDGE);
    this.duneSeed = deriveSeed(seed, SALT_DUNE);
    this.lakeSeed = deriveSeed(seed, SALT_LAKE);
    this.reliefScale = params.reliefScale[relief];
    this.step = params.heightStep;
    this.clearingHeightQ = max(
      this.naturalQ(0, 0),
      params.clearingMinHeight * ONE,
    );
  }

  // the surface height at integer metres, Q16.16
  heightQ(x: number, z: number): number {
    const step = this.step;
    const i = floorDiv(x, step);
    const j = floorDiv(z, step);
    const fx = x - i * step;
    const fz = z - j * step;
    const h00 = this.nodeQ(i, j);
    if (fx === 0 && fz === 0) return h00;
    const h10 = this.nodeQ(i + 1, j);
    const h01 = this.nodeQ(i, j + 1);
    const h11 = this.nodeQ(i + 1, j + 1);
    const gx = step - fx;
    const gz = step - fz;
    return floorDiv(
      h00 * gx * gz + h10 * fx * gz + h01 * gx * fz + h11 * fx * fz,
      step * step,
    );
  }

  // the height at lattice node (i, j), at (i * step, j * step)
  nodeQ(i: number, j: number): number {
    const key = (i + 32_768) * 65_536 + (j + 32_768);
    let height = this.nodes.get(key);
    if (height === undefined) {
      if (this.nodes.size >= MAX_CACHED_NODES) this.nodes.clear();
      const x = i * this.step;
      const z = j * this.step;
      height = this.placed(x, z, this.naturalQ(x, z));
      this.nodes.set(key, height);
    }
    return height;
  }

  // layers 1 to 4: relief, lakes, coast and lifts
  naturalQ(x: number, z: number): number {
    const { params } = this;

    // 1. relief of the blended biomes
    let base = 0;
    let amplitude = 0;
    let highlands = 0;
    let desert = 0;
    for (const { biome, weight } of this.biomes.weights(x, z)) {
      const relief = params.relief[biome];
      base += weight * relief.base;
      amplitude += weight * relief.amplitude;
      if (biome === Biome.highlands) highlands = weight;
      if (biome === Biome.desert) desert = weight;
    }
    let height =
      base +
      mulQ(
        mulQ(amplitude, this.reliefScale),
        fractal2Q(this.heightSeed, x, z, {
          wavelength: params.heightWavelength,
          octaves: params.heightOctaves,
        }),
      );
    if (highlands > 0) {
      const ridge =
        ONE -
        abs(
          fractal2Q(this.ridgeSeed, x, z, {
            wavelength: params.ridgeWavelength,
            octaves: 3,
          }),
        );
      const amount = mulQ(params.ridgeAmplitude * ONE, this.reliefScale);
      height += mulQ(mulQ(highlands, amount), ridge - HALF);
    }
    if (desert > 0) {
      const dune = noise2Q(
        this.duneSeed,
        latticeQ(x, params.duneWavelength),
        latticeQ(z, params.duneWavelength),
      );
      height += mulQ(mulQ(desert, params.duneAmplitude * ONE), dune);
    }

    // 2. lakes
    const basin = noise2Q(
      this.lakeSeed,
      latticeQ(x, params.lakeWavelength),
      latticeQ(z, params.lakeWavelength),
    );
    if (basin > params.lakeThreshold) {
      const depth = fadeQ(
        min(ONE, divQ(basin - params.lakeThreshold, params.lakeRamp)),
      );
      height = min(height, lerpQ(height, params.lakeFloor * ONE, depth));
    }

    // 3. the coast (#132)
    const radiusQ = this.plan.radius * ONE;
    const coastQ = mulQ(radiusQ, params.coastStart);
    const fromOriginQ = distanceQ8(x, z) * 256;
    if (fromOriginQ > coastQ) {
      const t = min(ONE, divQ(fromOriginQ - coastQ, radiusQ - coastQ));
      height = lerpQ(height, params.seaFloor * ONE, fadeQ(t));
    }

    // 4. lifts: the planned places are land
    const liftQ = params.liftHeight * ONE;
    for (const lift of this.plan.lifts) {
      const t = this.ramp(
        x - lift.x,
        z - lift.z,
        lift.radius,
        params.liftBlend,
      );
      if (t < ONE) height = max(height, lerpQ(liftQ, height, t));
    }

    return clamp(height, params.seaFloor * ONE, params.maxHeight * ONE);
  }

  // layers 5 and 6: the clearing and the pond
  private placed(x: number, z: number, natural: number): number {
    const { params, plan } = this;
    let height = natural;

    // nodes are flat two lattice steps beyond the radius, so the
    // interpolated surface is flat within it
    const clearing = this.ramp(
      x,
      z,
      params.clearingRadius + 2 * this.step,
      params.clearingBlend,
    );
    if (clearing < ONE) height = lerpQ(this.clearingHeightQ, height, clearing);

    const pond = this.ramp(
      x - plan.pondX,
      z - plan.pondZ,
      params.pondRadius,
      params.pondBlend,
    );
    if (pond < ONE) {
      height = min(height, lerpQ(params.pondFloor * ONE, height, pond));
    }
    return height;
  }

  private ramp(dx: number, dz: number, radius: number, blend: number): number {
    return rampQ(dx, dz, radius, blend);
  }
}

// 0 within radius of the offset (dx, dz) in metres, faded up to ONE at
// radius + blend and beyond: how much of the surroundings shows through a
// flat or lifted place
export function rampQ(
  dx: number,
  dz: number,
  radius: number,
  blend: number,
): number {
  const reach = radius + blend;
  if (dx >= reach || dx <= -reach || dz >= reach || dz <= -reach) return ONE;
  const beyondQ = distanceQ8(dx, dz) * 256 - radius * ONE;
  if (beyondQ <= 0) return 0;
  if (beyondQ >= blend * ONE) return ONE;
  return fadeQ(divQ(beyondQ, blend * ONE));
}
