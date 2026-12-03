// Caves (#69, #70, #71): systems of tunnels and chambers below the surface.
// Every system is a tree rooted at its entrance, so every chamber can be
// reached on foot from the surface, and its tunnels leave room for a belt
// or pipe next to the walking path (#69). The guarantees hold by
// construction:
// - Tunnels are built in steps whose rise is at most half their
//   horizontal length (slope 1:2, #60), checked in integers; where a path
//   must drop more steeply, it spirals around an octagon.
// - Apart from entrance tunnels, every tunnel and chamber stays below
//   params.caveCeiling, which keeps at least 6 m of rock under every lake,
//   so caves stay dry (#132). An entrance tunnel stays under land columns
//   until it is that deep.
// - A tunnel's floor meets a chamber's floor, and joined tunnels widen or
//   narrow by at most a step.
// Random systems lie inside their 512 m cave region; planned systems (the
// world plan's vaults and seal) lie around the forced biome sites.

import { ONE, clamp, floorDiv, isqrt, mulQ } from "../math/fixed";
import { HEADINGS, headingOffset } from "../math/directions";
import { Rng, deriveSeed, hash2 } from "../math/hash";
import { Biome, type BiomeMap, distanceQ8 } from "./biomes";
import type { HeightField } from "./height";
import type { GeneratorParams } from "./params";
import type { PlannedChamber, PlannedSystem, WorldPlan } from "./plan";

// an axis-aligned box of integer metres, both ends included
export interface Box {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface Tunnel {
  kind: "tunnel";
  ax: number; // centreline from a to b, integer metres
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  radiusQ: number; // Q16.16 metres
  box: Box;
  // b - a and its squared length, for the distance
  abx: number;
  aby: number;
  abz: number;
  lengthSquared: number;
}

export type ChamberKind = "plain" | "vault" | "seal";

export interface Chamber {
  kind: "chamber";
  purpose: ChamberKind;
  biome: Biome;
  x: number; // centre, integer metres
  y: number;
  z: number;
  radius: number; // metres
  floorY: number; // a flat floor (deposits, vaults); air only above it
  box: Box;
}

export type CavePiece = Tunnel | Chamber;

export interface CaveSystem {
  planned: boolean;
  mouthX: number; // where the entrance tunnel meets the surface
  mouthY: number; // the ground there, whole metres down
  mouthZ: number;
  tunnels: Tunnel[];
  chambers: Chamber[];
  // the entrance tunnels: from the mouth until below the cave ceiling
  entranceTunnels: number;
  box: Box;
}

const SALT_CAVES = 0xca7e;
// a random system's pieces stay within this distance of its cave region
// (they lie inside it by construction; the tests check the bound), so a
// lookup needs only the regions this close to a point
export const REGION_REACH = 64;
const SPIRAL_SIDE_HEADINGS = 2;
const CHAMBER_GAP = 32; // horizontal room between a system's chambers // octagon: every second of 16 headings
const MAX_STEPS = 1024;

// --- pieces ---------------------------------------------------------------

function tunnel(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radiusQ: number,
): Tunnel {
  const reach = Math.ceil(radiusQ / ONE) + 1;
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  return {
    kind: "tunnel",
    ax,
    ay,
    az,
    bx,
    by,
    bz,
    radiusQ,
    box: {
      minX: Math.min(ax, bx) - reach,
      minY: Math.min(ay, by) - reach,
      minZ: Math.min(az, bz) - reach,
      maxX: Math.max(ax, bx) + reach,
      maxY: Math.max(ay, by) + reach,
      maxZ: Math.max(az, bz) + reach,
    },
    abx,
    aby,
    abz,
    lengthSquared: abx * abx + aby * aby + abz * abz,
  };
}

function chamber(
  purpose: ChamberKind,
  biome: Biome,
  x: number,
  y: number,
  z: number,
  radius: number,
): Chamber {
  const reach = radius + 1;
  return {
    kind: "chamber",
    purpose,
    biome,
    x,
    y,
    z,
    radius,
    floorY: y - floorDiv(radius, 2),
    box: {
      minX: x - reach,
      minY: y - reach,
      minZ: z - reach,
      maxX: x + reach,
      maxY: y + reach,
      maxZ: z + reach,
    },
  };
}

// distance from a lattice point to a tunnel's centreline, minus its
// radius, in Q16.16 metres (negative inside). Exact integer arithmetic
// within the tunnel's box: the squared distance is a fraction over the
// squared length, scaled by 2^16 before the square root (1/256 m).
export function tunnelFieldQ(
  t: Tunnel,
  x: number,
  y: number,
  z: number,
): number {
  const apx = x - t.ax;
  const apy = y - t.ay;
  const apz = z - t.az;
  const dot = apx * t.abx + apy * t.aby + apz * t.abz;
  let distanceQ8: number;
  if (dot <= 0) {
    distanceQ8 = isqrt((apx * apx + apy * apy + apz * apz) * 65_536);
  } else if (dot >= t.lengthSquared) {
    const bpx = x - t.bx;
    const bpy = y - t.by;
    const bpz = z - t.bz;
    distanceQ8 = isqrt((bpx * bpx + bpy * bpy + bpz * bpz) * 65_536);
  } else {
    const across =
      (apx * apx + apy * apy + apz * apz) * t.lengthSquared - dot * dot;
    distanceQ8 = isqrt(floorDiv(across * 65_536, t.lengthSquared));
  }
  return distanceQ8 * 256 - t.radiusQ;
}

// distance from the centre minus the radius, and solid below the floor
export function chamberFieldQ(
  c: Chamber,
  x: number,
  y: number,
  z: number,
): number {
  const dx = x - c.x;
  const dy = y - c.y;
  const dz = z - c.z;
  const outside = isqrt((dx * dx + dy * dy + dz * dz) * 65_536) * 256;
  return Math.max(outside - c.radius * ONE, (c.floorY - y) * ONE);
}

export function pieceFieldQ(
  piece: CavePiece,
  x: number,
  y: number,
  z: number,
): number {
  return piece.kind === "tunnel"
    ? tunnelFieldQ(piece, x, y, z)
    : chamberFieldQ(piece, x, y, z);
}

export function boxContains(
  box: Box,
  x: number,
  y: number,
  z: number,
): boolean {
  return (
    x >= box.minX &&
    x <= box.maxX &&
    y >= box.minY &&
    y <= box.maxY &&
    z >= box.minZ &&
    z <= box.maxZ
  );
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.minX <= b.maxX &&
    a.maxX >= b.minX &&
    a.minY <= b.maxY &&
    a.maxY >= b.minY &&
    a.minZ <= b.maxZ &&
    a.maxZ >= b.minZ
  );
}

function unionBox(boxes: readonly Box[]): Box {
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    minZ: Math.min(...boxes.map((b) => b.minZ)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
    maxZ: Math.max(...boxes.map((b) => b.maxZ)),
  };
}

// --- paths ----------------------------------------------------------------

// may a step from (ax, ay, az) to (bx, by, bz) be taken? (entrance tunnels
// check that they stay under land)
type StepCheck = (
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
) => boolean;

// the largest rise of a step with this horizontal offset: half its
// horizontal length, so 4 rise^2 <= dx^2 + dz^2 holds in integers
export function maxRise(dx: number, dz: number): number {
  return floorDiv(isqrt(dx * dx + dz * dz), 2);
}

class PathBuilder {
  readonly tunnels: Tunnel[] = [];

  constructor(
    public x: number,
    public y: number,
    public z: number,
    private readonly radiusQ: number,
    private readonly rng: Rng,
    private readonly stepLength: number,
    private readonly spiralRadius: number,
  ) {}

  // a step to (nx, nz) changing y by up to wantRise; false if refused
  private stepTo(
    nx: number,
    nz: number,
    wantRise: number,
    check?: StepCheck,
  ): boolean {
    const most = maxRise(nx - this.x, nz - this.z);
    const ny = this.y + clamp(wantRise, -most, most);
    if (check && !check(this.x, this.y, this.z, nx, ny, nz)) return false;
    this.tunnels.push(tunnel(this.x, this.y, this.z, nx, ny, nz, this.radiusQ));
    this.x = nx;
    this.y = ny;
    this.z = nz;
    return true;
  }

  // towards (tx, tz), changing height towards ty as fast as the slope
  // allows; a spiral at the end makes up any height left
  walkTo(tx: number, ty: number, tz: number, check?: StepCheck): boolean {
    for (let step = 0; step < MAX_STEPS; step++) {
      const dx = tx - this.x;
      const dz = tz - this.z;
      if (dx === 0 && dz === 0) break;
      const distance = isqrt(dx * dx + dz * dz);
      let sx = dx;
      let sz = dz;
      if (distance > this.stepLength) {
        const ax = floorDiv(dx * this.stepLength, distance);
        const az = floorDiv(dz * this.stepLength, distance);
        // a sideways wiggle of up to a quarter step
        const wiggle = this.rng.int(-2, 2);
        sx = ax - floorDiv(az * wiggle, 8);
        sz = az + floorDiv(ax * wiggle, 8);
      }
      if (!this.stepTo(this.x + sx, this.z + sz, ty - this.y, check)) {
        return false;
      }
    }
    if (this.x !== tx || this.z !== tz) return false;
    return this.y === ty || this.spiralTo(ty, check);
  }

  // down or up to ty around an octagon centred here, ending here
  spiralTo(ty: number, check?: StepCheck): boolean {
    const cx = this.x;
    const cz = this.z;
    let heading = this.rng.int(0, HEADINGS / 2 - 1) * SPIRAL_SIDE_HEADINGS;
    const vertex = (h: number) => headingOffset(h, this.spiralRadius);
    let [vx, vz] = vertex(heading);
    if (!this.stepTo(cx + vx, cz + vz, ty - this.y, check)) return false;
    for (let side = 0; side < MAX_STEPS; side++) {
      if (this.y === ty) break;
      // back to the centre once that leg can make up the rest
      if (Math.abs(ty - this.y) <= maxRise(cx - this.x, cz - this.z)) {
        return this.stepTo(cx, cz, ty - this.y, check);
      }
      heading += SPIRAL_SIDE_HEADINGS;
      [vx, vz] = vertex(heading);
      if (!this.stepTo(cx + vx, cz + vz, ty - this.y, check)) return false;
    }
    return this.x === cx && this.z === cz
      ? true
      : this.stepTo(cx, cz, ty - this.y, check);
  }
}

// --- systems --------------------------------------------------------------

export class Caves {
  private readonly regions = new Map<number, CaveSystem | null>();
  private plannedSystems: CaveSystem[] | null = null;
  private readonly seed: number;
  private readonly inlandQ: number;

  constructor(
    seed: number,
    private readonly biomes: BiomeMap,
    private readonly heights: HeightField,
    private readonly plan: WorldPlan,
    private readonly params: Readonly<GeneratorParams>,
  ) {
    this.seed = deriveSeed(seed, SALT_CAVES);
    this.inlandQ = mulQ(plan.radius * ONE, params.caveInland);
  }

  get planned(): CaveSystem[] {
    this.plannedSystems ??= this.plan.systems.map((system) =>
      this.buildPlanned(system),
    );
    return this.plannedSystems;
  }

  regionOf(metres: number): number {
    return floorDiv(metres, this.params.caveRegion);
  }

  // the random system of a cave region, or null
  regionSystem(crx: number, crz: number): CaveSystem | null {
    const key = (crx + 32_768) * 65_536 + (crz + 32_768);
    let system = this.regions.get(key);
    if (system === undefined) {
      system = this.buildRandom(crx, crz);
      this.regions.set(key, system);
    }
    return system;
  }

  // every piece whose box overlaps the given box
  piecesIn(box: Box): CavePiece[] {
    const pieces: CavePiece[] = [];
    const add = (system: CaveSystem | null) => {
      if (system === null || !boxesOverlap(system.box, box)) return;
      for (const piece of system.tunnels) {
        if (boxesOverlap(piece.box, box)) pieces.push(piece);
      }
      for (const piece of system.chambers) {
        if (boxesOverlap(piece.box, box)) pieces.push(piece);
      }
    };
    for (const system of this.planned) add(system);
    this.forRegions(box.minX, box.minZ, box.maxX, box.maxZ, add);
    return pieces;
  }

  // the cave field at a lattice point: the smallest field of the pieces
  // there, or null where no piece reaches
  fieldQ(x: number, y: number, z: number): number | null {
    let field: number | null = null;
    const visit = (system: CaveSystem | null) => {
      if (system === null || !boxContains(system.box, x, y, z)) return;
      for (const piece of system.tunnels) {
        if (boxContains(piece.box, x, y, z)) {
          const value = tunnelFieldQ(piece, x, y, z);
          if (field === null || value < field) field = value;
        }
      }
      for (const piece of system.chambers) {
        if (boxContains(piece.box, x, y, z)) {
          const value = chamberFieldQ(piece, x, y, z);
          if (field === null || value < field) field = value;
        }
      }
    };
    for (const system of this.planned) visit(system);
    this.forRegions(x, z, x, z, visit);
    return field;
  }

  // the random systems of the regions within REGION_REACH of a rectangle
  private forRegions(
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    visit: (system: CaveSystem | null) => void,
  ): void {
    const lastX = this.regionOf(maxX + REGION_REACH);
    const lastZ = this.regionOf(maxZ + REGION_REACH);
    for (let crx = this.regionOf(minX - REGION_REACH); crx <= lastX; crx++) {
      for (let crz = this.regionOf(minZ - REGION_REACH); crz <= lastZ; crz++) {
        visit(this.regionSystem(crx, crz));
      }
    }
  }

  // --- building -----------------------------------------------------------

  private tunnelRadius(rng: Rng): number {
    const { tunnelRadiusMin, tunnelRadiusMax, tunnelRadiusStep } = this.params;
    const steps = floorDiv(tunnelRadiusMax - tunnelRadiusMin, tunnelRadiusStep);
    return tunnelRadiusMin + rng.int(0, steps) * tunnelRadiusStep;
  }

  private builder(x: number, y: number, z: number, radiusQ: number, rng: Rng) {
    return new PathBuilder(
      x,
      y,
      z,
      radiusQ,
      rng,
      this.params.tunnelStep,
      this.params.spiralRadius,
    );
  }

  // where a tunnel of this radius joins a chamber: on the side facing
  // (towardX, towardZ), 0.6 of the radius out, at a height where its floor
  // meets the chamber's. Joining off the centre keeps the middle of the
  // floor flat for deposits and vaults; any ramp a tunnel cuts into the
  // floor lies near the wall.
  private static connection(
    c: Chamber,
    radiusQ: number,
    towardX: number,
    towardZ: number,
  ): [number, number, number] {
    const dx = towardX - c.x;
    const dz = towardZ - c.z;
    const distance = isqrt(dx * dx + dz * dz);
    const reach = floorDiv(c.radius * 3, 5);
    const ox = distance === 0 ? 0 : floorDiv(dx * reach, distance);
    const oz = distance === 0 ? 0 : floorDiv(dz * reach, distance);
    return [c.x + ox, c.floorY + Math.ceil(radiusQ / ONE), c.z + oz];
  }

  private landAt(x: number, z: number): boolean {
    return this.heights.heightQ(x, z) >= ONE;
  }

  // an entrance step stays under land (and its sides) until the tunnel's
  // top is below the cave ceiling
  private readonly landCheck: StepCheck = (ax, ay, az, bx, by, bz) => {
    const top = Math.max(ay, by) + Math.ceil(this.params.tunnelRadiusMax / ONE);
    if (top <= this.params.caveCeiling) return true;
    const mx = floorDiv(ax + bx, 2);
    const mz = floorDiv(az + bz, 2);
    for (const [x, z] of [
      [bx, bz],
      [mx, mz],
    ]) {
      if (
        !this.landAt(x, z) ||
        !this.landAt(x + 4, z) ||
        !this.landAt(x - 4, z) ||
        !this.landAt(x, z + 4) ||
        !this.landAt(x, z - 4)
      ) {
        return false;
      }
    }
    return true;
  };

  // connects every chamber to the tree, nearest first (Prim's algorithm on
  // horizontal distances); the first chamber is already connected
  private connect(chambers: Chamber[], tunnels: Tunnel[], rng: Rng): void {
    const connected = [0];
    const remaining = chambers.map((_, index) => index).slice(1);
    while (remaining.length > 0) {
      let best: [number, number, number] | null = null; // distance, from, to
      for (const to of remaining) {
        for (const from of connected) {
          const dx = chambers[to].x - chambers[from].x;
          const dz = chambers[to].z - chambers[from].z;
          const distance = dx * dx + dz * dz;
          if (best === null || distance < best[0]) best = [distance, from, to];
        }
      }
      const [, from, to] = best as [number, number, number];
      const radiusQ = this.tunnelRadius(rng);
      const a = chambers[from];
      const b = chambers[to];
      let start = Caves.connection(a, radiusQ, b.x, b.z);
      let end = Caves.connection(b, radiusQ, a.x, a.z);
      // built downwards, so a spiral sits at the lower end, above that
      // chamber's floor, rather than under the upper chamber
      if (end[1] > start[1]) [start, end] = [end, start];
      const path = this.builder(start[0], start[1], start[2], radiusQ, rng);
      // both ends lie below the cave ceiling, and a path's height changes
      // monotonically, so it needs no check
      arrive(path.walkTo(end[0], end[1], end[2]));
      tunnels.push(...path.tunnels);
      connected.push(to);
      remaining.splice(remaining.indexOf(to), 1);
    }
  }

  private system(
    planned: boolean,
    mouthX: number,
    mouthY: number,
    mouthZ: number,
    tunnels: Tunnel[],
    entranceTunnels: number,
    chambers: Chamber[],
  ): CaveSystem {
    return {
      planned,
      mouthX,
      mouthY,
      mouthZ,
      tunnels,
      chambers,
      entranceTunnels,
      box: unionBox([...tunnels, ...chambers].map((piece) => piece.box)),
    };
  }

  private plannedChamber(planned: PlannedChamber): Chamber {
    return chamber(
      planned.kind,
      planned.biome,
      planned.x,
      planned.y,
      planned.z,
      planned.radius,
    );
  }

  // a planned system: the mouth lies on lifted land, so its entrance
  // spirals straight down to the cave ceiling, then walks to the nearest
  // chamber
  private buildPlanned(planned: PlannedSystem): CaveSystem {
    const rng = new Rng(planned.seed);
    const chambers = planned.chambers.map((c) => this.plannedChamber(c));
    chambers.sort(
      (a, b) =>
        squaredFrom(a, planned.mouthX, planned.mouthZ) -
          squaredFrom(b, planned.mouthX, planned.mouthZ) ||
        a.x - b.x ||
        a.z - b.z,
    );

    const radiusQ = this.tunnelRadius(rng);
    const mouthY = floorDiv(
      this.heights.heightQ(planned.mouthX, planned.mouthZ),
      ONE,
    );
    const path = this.builder(
      planned.mouthX,
      mouthY + Math.ceil(radiusQ / ONE),
      planned.mouthZ,
      radiusQ,
      rng,
    );
    const below =
      this.params.caveCeiling - Math.ceil(this.params.tunnelRadiusMax / ONE);
    arrive(path.spiralTo(below));
    const entranceTunnels = path.tunnels.length;
    const [tx, ty, tz] = Caves.connection(chambers[0], radiusQ, path.x, path.z);
    arrive(path.walkTo(tx, ty, tz));

    const tunnels = [...path.tunnels];
    this.connect(chambers, tunnels, rng);
    return this.system(
      true,
      planned.mouthX,
      mouthY,
      planned.mouthZ,
      tunnels,
      entranceTunnels,
      chambers,
    );
  }

  // a random system in a cave region (#69): chambers first, then an
  // entrance on land whose tunnel stays under land until it is deep enough
  private buildRandom(crx: number, crz: number): CaveSystem | null {
    const { params } = this;
    const size = params.caveRegion;
    const x0 = crx * size;
    const z0 = crz * size;
    const half = floorDiv(size, 2);

    // inland only: the whole region within caveInland of the radius
    const halfDiagonalQ = isqrt(2 * half * half) * ONE + ONE;
    if (distanceQ8(x0 + half, z0 + half) * 256 + halfDiagonalQ > this.inlandQ) {
      return null;
    }

    // no random system near a planned chamber: nothing random cuts into a
    // vault's or the seal's floor
    const reach = REGION_REACH + 1;
    const nearPlanned = this.plan.systems.some((system) =>
      system.chambers.some(
        (c) =>
          c.x + c.radius + reach >= x0 &&
          c.x - c.radius - reach < x0 + size &&
          c.z + c.radius + reach >= z0 &&
          c.z - c.radius - reach < z0 + size,
      ),
    );
    if (nearPlanned) return null;

    const rng = new Rng(hash2(this.seed, crx, crz));
    const centreBiome = this.biomes.biomeAt(x0 + half, z0 + half);
    const chance =
      centreBiome === Biome.highlands
        ? params.caveChanceHighlandsPercent
        : params.caveChancePercent;
    if (rng.int(0, 99) >= chance) return null;

    const chambers: Chamber[] = [];
    const count = rng.int(params.chambersMin, params.chambersMax);
    for (let i = 0; i < count; i++) {
      const x = x0 + rng.int(64, size - 64);
      const z = z0 + rng.int(64, size - 64);
      const radius = rng.int(params.chamberRadiusMin, params.chamberRadiusMax);
      // chambers keep apart, so none cuts into another's floor
      const crowded = chambers.some(
        (c) =>
          squaredFrom(c, x, z) <
          (c.radius + radius + CHAMBER_GAP) * (c.radius + radius + CHAMBER_GAP),
      );
      if (crowded) continue;
      const biome = this.biomes.biomeAt(x, z);
      const highest = params.caveCeiling - radius;
      const lowest = Math.min(
        highest,
        Math.max(params.caveDepth[biome], params.caveFloor + radius),
      );
      chambers.push(
        chamber("plain", biome, x, rng.int(lowest, highest), z, radius),
      );
    }

    for (let attempt = 0; attempt < params.entranceCandidates; attempt++) {
      const mx = x0 + rng.int(48, size - 48);
      const mz = z0 + rng.int(48, size - 48);
      const radiusQ = this.tunnelRadius(rng);
      if (!this.goodMouth(mx, mz)) continue;

      // the chamber nearest the mouth comes first
      const ordered = [...chambers].sort(
        (a, b) =>
          squaredFrom(a, mx, mz) - squaredFrom(b, mx, mz) ||
          a.x - b.x ||
          a.z - b.z,
      );
      const mouthY = floorDiv(this.heights.heightQ(mx, mz), ONE);
      const path = this.builder(
        mx,
        mouthY + Math.ceil(radiusQ / ONE),
        mz,
        radiusQ,
        rng,
      );
      const [tx, ty, tz] = Caves.connection(ordered[0], radiusQ, mx, mz);
      if (!path.walkTo(tx, ty, tz, this.landCheck)) continue;

      // the entrance tunnels end where the path is below the cave ceiling
      const top = Math.ceil(params.tunnelRadiusMax / ONE);
      const firstBelow = path.tunnels.findIndex(
        (t) => Math.max(t.ay, t.by) + top <= params.caveCeiling,
      );
      const entranceTunnels = firstBelow < 0 ? path.tunnels.length : firstBelow;
      const tunnels = [...path.tunnels];
      this.connect(ordered, tunnels, rng);
      return this.system(
        false,
        mx,
        mouthY,
        mz,
        tunnels,
        entranceTunnels,
        ordered,
      );
    }
    return null;
  }

  // on land, gentle, away from the clearing and the pond
  private goodMouth(x: number, z: number): boolean {
    const { params, plan } = this;
    if (distanceQ8(x, z) < params.entranceClearance * 256) return false;
    if (distanceQ8(x - plan.pondX, z - plan.pondZ) < 80 * 256) return false;
    const height = this.heights.heightQ(x, z);
    if (height < params.entranceMinHeight * ONE) return false;
    const rise = params.entranceMaxRise * ONE;
    for (const [dx, dz] of [
      [8, 0],
      [-8, 0],
      [0, 8],
      [0, -8],
    ]) {
      if (Math.abs(this.heights.heightQ(x + dx, z + dz) - height) > rise) {
        return false;
      }
    }
    return true;
  }
}

// an unchecked path always arrives: every walking step shortens the
// distance to the target, and every spiral side changes the height
function arrive(arrived: boolean): void {
  if (!arrived) throw new Error("cave path did not arrive");
}

function squaredFrom(c: Chamber, x: number, z: number): number {
  return (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z);
}
