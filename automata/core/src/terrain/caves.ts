// Caves (#69, #70, #71): systems of tunnels and chambers below the surface.
// Every system is a tree rooted at its entrance, so every chamber can be
// reached on foot from the surface, and its tunnels leave room for a belt
// or pipe next to the walking path (#69). The guarantees hold by
// construction:
// - Tunnels are built in steps whose rise is at most half their
//   horizontal length (slope 1:2, #60), checked in integers; where a path
//   must drop more steeply, it circles an octagon through its way in whole
//   laps of at least 2r + 4 m, turning by at most 45 deg and leaving in the
//   direction it came, at a site clear of the system's chambers where
//   there is one, so no lap cuts through a chamber and no hairpin leaves a
//   steep ridge between tunnels (#214).
// - Tunnel floors are walkways without lips where tunnels meet (#214).
// - Apart from entrance tunnels, every tunnel and chamber stays below
//   params.caveCeiling, which keeps at least 6 m of rock under every lake,
//   so caves stay dry (#132). An entrance tunnel stays under land columns
//   until it is that deep.
// - A tunnel's floor meets a chamber's floor, and joined tunnels widen or
//   narrow by at most a step.
// Random systems lie inside their 512 m cave region; planned systems (the
// world plan's vaults and seal) lie around the forced biome sites.

import { ONE, clamp, floorDiv, isqrt, mulQ } from "../math/fixed";
import { HEADINGS, HEADING_VECTORS, headingOffset } from "../math/directions";
import { Rng, deriveSeed, hash2 } from "../math/hash";
import { Biome, type BiomeMap, distanceQ8 } from "./biomes";
import type { HeightField } from "./height";
import type { GeneratorParams } from "./params";
import type { PlannedChamber, PlannedSystem, WorldPlan } from "./plan";

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { max, min, abs, ceil } = Math;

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
  // the pieces it meets: the tunnels sharing an end, the chamber an end
  // lies in (#214); filled in when its system is built
  links: CavePiece[];
  // the walkway's floor at each end, Q16.16: the radius below the end, or
  // the floor of the chamber the end lies in (#214)
  floorAQ: number;
  floorBQ: number;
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
  links: CavePiece[]; // the tunnels with an end in it (#214)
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
const CHAMBER_GAP = 32; // horizontal room between a system's chambers // octagon: every second of 16 headings
const MAX_STEPS = 1024;

// --- pieces ---------------------------------------------------------------

// --- walkway floors (#214) -------------------------------------------------
//
// Where two sloped tunnels meet, the rounded end of one reaches under the
// other's floor and leaves a lower floor that ends in a steep lip, which
// a player cannot walk back up (#209). So each tunnel has a walkway: the
// floor below its axis, straight along the tunnel. Near tunnels the cave
// field is filled up to the walkways' blend, so each tunnel's floor follows
// its own walkway across its width and the floors meet without lips. The
// weights fall off steeply with the distance to a tunnel's axis in plan
// (the nearest tunnel rules its floor), fade out at the reach in plan and
// beyond its ends, and count only from WALKWAY_FILL below the walkway up
// to the tunnel's top (spiral laps lie tens of metres apart). Between the legs of a hairpin
// the floor stays steep: the legs part vertically as fast as sideways. The
// fill reaches at most WALKWAY_FILL below the walkway and only adds rock,
// so deeper caves and the chambers' flat floors stay.

export const WALKWAY_FILL = 3; // metres below the walkway, at most
// a piece's walkway counts only within this distance of its own surface,
// so a passage crossing below another keeps its floor (#214)
const WALKWAY_MARGIN = 2 * ONE;
const WALKWAY_REACH = 2; // metres the weights reach beyond a tunnel's radius
// beyond its ends a tunnel's weight fades out over this distance, so at a
// joint each side follows its own tunnel (not the other's end, flat)
const WALKWAY_FADE_Q8 = 384; // 1.5 m
const WALKWAY_NEAR_Q16 = 4096; // (0.25 m)^2 in Q8 squared: the weight's cap
const WALKWAY_SCALE = 0x4_0000_0000; // 2^34: keeps weight * floor below 2^53

function tunnel(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radiusQ: number,
): Tunnel {
  // the box holds the walkway's reach, so its weight fades out inside it
  const reach = ceil(radiusQ / ONE) + 1 + WALKWAY_REACH;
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
      minX: min(ax, bx) - reach,
      minY: min(ay, by) - reach - WALKWAY_FILL,
      minZ: min(az, bz) - reach,
      maxX: max(ax, bx) + reach,
      maxY: max(ay, by) + reach,
      maxZ: max(az, bz) + reach,
    },
    abx,
    aby,
    abz,
    lengthSquared: abx * abx + aby * aby + abz * abz,
    links: hiddenLinks(),
    floorAQ: ay * ONE - radiusQ,
    floorBQ: by * ONE - radiusQ,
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
  const reach = radius + 1 + WALKWAY_REACH;
  return {
    kind: "chamber",
    purpose,
    biome,
    x,
    y,
    z,
    radius,
    floorY: y - floorDiv(radius, 2),
    links: hiddenLinks(),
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
  return tunnelDistanceQ8(t, x, y, z) * 256 - t.radiusQ;
}

// the distance from a lattice point to a tunnel's centreline, Q24.8
function tunnelDistanceQ8(t: Tunnel, x: number, y: number, z: number): number {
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
  return distanceQ8;
}

export interface WalkwayTerm {
  weight: number;
  floorQ: number; // the walkway's height, Q16.16 metres
}

// a tunnel's walkway at a lattice point: its floor above (x, z), straight
// between the ends' floors (clamped to the ends), and the point's weight,
// or null beyond the reach
export function tunnelWalkway(
  t: Tunnel,
  x: number,
  y: number,
  z: number,
): WalkwayTerm | null {
  const along = t.abx * t.abx + t.abz * t.abz;
  if (along === 0) return null;
  const reachQ8 = floorDiv(t.radiusQ, 256) + WALKWAY_REACH * 256;
  const raw = (x - t.ax) * t.abx + (z - t.az) * t.abz;
  const overshoot = raw < 0 ? -raw : raw > along ? raw - along : 0;
  const beyondQ8 =
    overshoot === 0 ? 0 : floorDiv(overshoot * 256, isqrt(along));
  if (beyondQ8 >= WALKWAY_FADE_Q8) return null;
  const projected = clamp(raw, 0, along);
  const axisQ = t.ay * ONE + floorDiv(t.aby * projected * ONE, along);
  // the distance in plan to the axis (clamped to the ends), Q8
  const sideXQ8 = floorDiv(
    ((x - t.ax) * along - t.abx * projected) * 256,
    along,
  );
  const sideZQ8 = floorDiv(
    ((z - t.az) * along - t.abz * projected) * 256,
    along,
  );
  const side = sideXQ8 * sideXQ8 + sideZQ8 * sideZQ8;
  const near = reachQ8 - isqrt(side);
  if (near <= 0) return null;
  const plan = side + WALKWAY_NEAR_Q16;
  // straight between the ends' floors, so joined tunnels share the floor
  // at their joint whatever their slopes
  const floorQ =
    t.floorAQ + floorDiv((t.floorBQ - t.floorAQ) * projected, along);
  if (y * ONE < floorQ - WALKWAY_FILL * ONE || y * ONE > axisQ + t.radiusQ) {
    return null;
  }
  if (tunnelFieldQ(t, x, y, z) >= WALKWAY_MARGIN) return null;
  const weight = floorDiv(
    floorDiv(WALKWAY_SCALE, plan) * near * (WALKWAY_FADE_Q8 - beyondQ8),
    reachQ8 * WALKWAY_FADE_Q8,
  );
  return weight > 0 ? { weight, floorQ } : null;
}

// a piece's links point both ways, so they stay out of JSON and equality
// (golden files, comparisons): the property is made non-enumerable when the
// piece is linked (#214)
function hiddenLinks(): CavePiece[] {
  return [];
}

function hide(piece: CavePiece): void {
  const links = piece.links;
  Object.defineProperty(piece, "links", {
    value: links,
    enumerable: false,
    writable: false,
  });
}

// links the pieces that meet (#214): consecutive tunnels sharing an end,
// and a chamber with every tunnel that has an end inside it
function linkPieces(tunnels: Tunnel[], chambers: Chamber[]): void {
  for (const piece of [...tunnels, ...chambers]) hide(piece);
  const link = (a: CavePiece, b: CavePiece) => {
    if (!a.links.includes(b)) a.links.push(b);
    if (!b.links.includes(a)) b.links.push(a);
  };
  for (let i = 1; i < tunnels.length; i++) {
    const [a, b] = [tunnels[i - 1], tunnels[i]];
    if (a.bx === b.ax && a.by === b.ay && a.bz === b.az) link(a, b);
  }
  const inside = (c: Chamber, x: number, y: number, z: number) =>
    (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y) + (z - c.z) * (z - c.z) <=
    c.radius * c.radius;
  for (const t of tunnels) {
    for (const c of chambers) {
      const inA = inside(c, t.ax, t.ay, t.az);
      const inB = inside(c, t.bx, t.by, t.bz);
      if (inA) t.floorAQ = c.floorY * ONE;
      if (inB) t.floorBQ = c.floorY * ONE;
      if (inA || inB) link(t, c);
    }
  }
}

// whether a piece's walkway counts at a point owned by `owner`, the piece
// whose air holds the point most deeply: only the owner's own and those
// of the pieces it meets, so a passage crossing another keeps its floor
// and its headroom (#214)
export function walkwayCounts(
  piece: CavePiece,
  owner: CavePiece | null,
): boolean {
  return owner === null || piece === owner || owner.links.includes(piece);
}

// a chamber's part in the walkway blend: its flat floor, with full weight
// over the floor and fading out within WALKWAY_REACH beyond it, so a
// tunnel's walkway meets the floor without a shelf or a dip; its middle
// stays flat, since tunnels fade out within 1.5 m past their ends
export function chamberWalkway(
  c: Chamber,
  x: number,
  y: number,
  z: number,
): WalkwayTerm | null {
  if (y < c.floorY - WALKWAY_FILL || y > c.y + c.radius) return null;
  if (chamberFieldQ(c, x, y, z) >= WALKWAY_MARGIN) return null;
  const dx = x - c.x;
  const dz = z - c.z;
  const below = c.floorY - c.y;
  const floorRadiusQ8 = isqrt((c.radius * c.radius - below * below) * 65_536);
  const outside = max(0, isqrt((dx * dx + dz * dz) * 65_536) - floorRadiusQ8);
  const reachQ8 = WALKWAY_REACH * 256;
  if (outside >= reachQ8) return null;
  const plan = outside * outside + WALKWAY_NEAR_Q16;
  const weight = floorDiv(
    floorDiv(WALKWAY_SCALE, plan) * (reachQ8 - outside),
    reachQ8,
  );
  return weight > 0 ? { weight, floorQ: c.floorY * ONE } : null;
}

// the cave field with the walkway fill: the pieces' field, raised to the
// blended walkway where it lies at most WALKWAY_FILL above the point
export function walkwayFieldQ(
  fieldQ: number,
  weights: number,
  weightedFloors: number, // the sum of weight * floorQ
  y: number,
): number {
  if (weights === 0) return fieldQ;
  const below = floorDiv(weightedFloors, weights) - y * ONE;
  if (below > WALKWAY_FILL * ONE) return fieldQ;
  return max(fieldQ, below);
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
  return max(outside - c.radius * ONE, (c.floorY - y) * ONE);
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
    minX: min(...boxes.map((b) => b.minX)),
    minY: min(...boxes.map((b) => b.minY)),
    minZ: min(...boxes.map((b) => b.minZ)),
    maxX: max(...boxes.map((b) => b.maxX)),
    maxY: max(...boxes.map((b) => b.maxY)),
    maxZ: max(...boxes.map((b) => b.maxZ)),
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

// a circle in plan to keep a spiral off: x, z and radius, metres
type Circle = [number, number, number];

function circlesOf(chambers: readonly Chamber[]): Circle[] {
  return chambers.map((c) => [c.x, c.z, c.radius]);
}

// the points outside a chamber's rim a path passes, level with its
// connection (#214): straight out from the connection at `heading`, then
// round the chamber in 45 deg steps until within 45 deg of `toward`, so no
// tunnel runs back across or under the chamber's floor
function rimsAround(
  c: Chamber,
  heading: number,
  toward: number,
  radiusQ: number,
): [number, number][] {
  const out = c.radius + ceil(radiusQ / ONE) + 1;
  const turn =
    ((((toward - heading) % HEADINGS) + HEADINGS * 1.5) % HEADINGS) -
    HEADINGS / 2;
  const step = turn > 0 ? 2 : -2;
  const points: [number, number][] = [];
  for (let h = heading, left = turn; ; h += step, left -= step) {
    const [ox, oz] = headingOffset(h, out);
    points.push([c.x + ox, c.z + oz]);
    if (abs(left) <= 2) break;
  }
  return points;
}

// where a path from (ax, az) to (bx, bz) can circle (#214): its middle, a
// third or two thirds along, or 16 m or 32 m to either side of the middle,
// the first whose octagon (clockwise or not) keeps its centre at least
// `reach` beyond every circle to avoid; [x, z, dir], or null if none does
export function spiralSite(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  avoid: readonly Circle[],
  reach: number,
  spiralRadius: number,
): [number, number, number] | null {
  const dx = bx - ax;
  const dz = bz - az;
  const length = isqrt(dx * dx + dz * dz);
  if (length === 0) return null;
  const mx = ax + floorDiv(dx, 2);
  const mz = az + floorDiv(dz, 2);
  const side = (metres: number): [number, number] => [
    mx - floorDiv(dz * metres, length),
    mz + floorDiv(dx * metres, length),
  ];
  const candidates: [number, number][] = [
    [mx, mz],
    [ax + floorDiv(dx, 3), az + floorDiv(dz, 3)],
    [ax + floorDiv(dx * 2, 3), az + floorDiv(dz * 2, 3)],
    side(16),
    side(-16),
    side(32),
    side(-32),
  ];
  const heading = headingOf(dx, dz);
  for (const [sx, sz] of candidates) {
    for (const dir of [1, -1]) {
      const [cx, cz] = circleCentre(sx, sz, heading, dir, spiralRadius);
      const clear = avoid.every(([x, z, radius]) => {
        const far = radius + reach;
        return (cx - x) * (cx - x) + (cz - z) * (cz - z) >= far * far;
      });
      if (clear) return [sx, sz, dir];
    }
  }
  return null;
}

// the heading nearest a direction, the lowest on a tie
function headingOf(dx: number, dz: number): number {
  let best = 0;
  let bestDot = -Infinity;
  for (let h = 0; h < HEADINGS; h++) {
    const [x, z] = HEADING_VECTORS[h];
    const dot = dx * x + dz * z;
    if (dot > bestDot) {
      bestDot = dot;
      best = h;
    }
  }
  return best;
}

// the centre of the octagon a path circles through (x, z) heading
// `heading`, clockwise (1) or not (-1): the path leaves and returns within
// 22.5 deg of its heading
function circleCentre(
  x: number,
  z: number,
  heading: number,
  dir: number,
  radius: number,
): [number, number] {
  const [ox, oz] = headingOffset(heading - 4 * dir, radius);
  return [x - ox, z - oz];
}

class PathBuilder {
  readonly tunnels: Tunnel[] = [];
  private heading: number;

  constructor(
    public x: number,
    public y: number,
    public z: number,
    private readonly radiusQ: number,
    private readonly rng: Rng,
    private readonly stepLength: number,
    private readonly spiralRadius: number,
  ) {
    this.heading = rng.int(0, HEADINGS - 1);
  }

  get radius(): number {
    return this.radiusQ;
  }

  // the least height a lap changes, so stacked laps keep rock between them
  get minLap(): number {
    return 2 * ceil(this.radiusQ / ONE) + 4;
  }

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
    this.heading = headingOf(nx - this.x, nz - this.z);
    this.x = nx;
    this.y = ny;
    this.z = nz;
    return true;
  }

  // towards (tx, tz), changing height towards ty as fast as the slope
  // allows; then, unless told not to, laps make up any height left
  walkTo(
    tx: number,
    ty: number,
    tz: number,
    check?: StepCheck,
    lapsAtEnd = true,
  ): boolean {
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
    if (this.y === ty || !lapsAtEnd) return true;
    return this.circle(this.heading, ty, this.rng.int(0, 1) * 2 - 1, check);
  }

  // down or up to ty in whole laps around an octagon through here (#214),
  // clockwise (dir 1) or not (-1): its first side leaves within 22.5 deg of
  // `heading` and its last side arrives within 22.5 deg of it, so the path
  // keeps its direction; the height changes evenly over the sides
  circle(heading: number, ty: number, dir: number, check?: StepCheck): boolean {
    const total = ty - this.y;
    if (total === 0) return true;
    const [cx, cz] = circleCentre(
      this.x,
      this.z,
      heading,
      dir,
      this.spiralRadius,
    );
    const radial = heading - 4 * dir;
    const vertex = (k: number) => {
      const [ox, oz] = headingOffset(radial + 2 * k * dir, this.spiralRadius);
      return [cx + ox, cz + oz];
    };
    // the height a lap can change at most, side by side
    const sides = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => {
      const [ax, az] = vertex(k - 1);
      const [bx, bz] = vertex(k);
      return maxRise(bx - ax, bz - az);
    });
    const lap = sides.reduce((sum, rise) => sum + rise, 0);
    const laps = max(1, ceil(abs(total) / lap));
    const sign = total > 0 ? 1 : -1;
    let left = abs(total);
    for (let l = 0; l < laps; l++) {
      // this lap's share, spread over the sides by what each allows
      let share = ceil(left / (laps - l));
      const rises = sides.map((most) => min(most, floorDiv(share, 8)));
      share -= rises.reduce((sum, rise) => sum + rise, 0);
      for (let k = 0; share > 0 && k < 8 * 8; k++) {
        if (rises[k % 8] < sides[k % 8]) {
          rises[k % 8]++;
          share--;
        }
      }
      for (let k = 1; k <= 8; k++) {
        const [nx, nz] = vertex(k);
        if (!this.stepTo(nx, nz, sign * rises[k - 1], check)) return false;
        left -= rises[k - 1];
      }
    }
    return this.y === ty;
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
    let owner: CavePiece | null = null;
    const near: CavePiece[] = [];
    const visit = (system: CaveSystem | null) => {
      if (system === null || !boxContains(system.box, x, y, z)) return;
      for (const piece of [...system.tunnels, ...system.chambers]) {
        if (!boxContains(piece.box, x, y, z)) continue;
        near.push(piece);
        const value = pieceFieldQ(piece, x, y, z);
        if (field === null || value < field) {
          field = value;
          owner = value < 0 ? piece : null;
        }
      }
    };
    for (const system of this.planned) visit(system);
    this.forRegions(x, z, x, z, visit);
    if (field === null) return null;
    let weights = 0;
    let weightedFloors = 0;
    for (const piece of near) {
      if (!walkwayCounts(piece, owner)) continue;
      const walkway =
        piece.kind === "tunnel"
          ? tunnelWalkway(piece, x, y, z)
          : chamberWalkway(piece, x, y, z);
      if (walkway !== null) {
        weights += walkway.weight;
        weightedFloors += walkway.weight * walkway.floorQ;
      }
    }
    return walkwayFieldQ(field, weights, weightedFloors, y);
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
    used: Map<Chamber, Circle[]>,
  ): [number, number, number, number] {
    const reach = floorDiv(c.radius * 3, 5);
    const radius = ceil(radiusQ / ONE);
    const earlier = used.get(c) ?? [];
    // facing the other end, or turned round the chamber in 22.5 deg steps
    // until clear of the chamber's earlier connections, so two tunnels never
    // leave on the same side, one under the other (#214)
    const facing = headingOf(towardX - c.x, towardZ - c.z);
    let best: [number, number, number] | null = null;
    for (let turn = 0; turn <= HEADINGS / 2 && best === null; turn++) {
      for (const sign of turn === 0 ? [1] : [1, -1]) {
        const heading = facing + sign * turn;
        const [ox, oz] = headingOffset(heading, reach);
        const x = c.x + ox;
        const z = c.z + oz;
        const clear = earlier.every(([ex, ez, er]) => {
          const apart = radius + er + 4;
          return (x - ex) * (x - ex) + (z - ez) * (z - ez) >= apart * apart;
        });
        if (clear) {
          best = [x, z, heading];
          break;
        }
      }
    }
    const [x, z, heading] = best ?? [
      c.x + headingOffset(facing, reach)[0],
      c.z + headingOffset(facing, reach)[1],
      facing,
    ];
    used.set(c, [...earlier, [x, z, radius]]);
    return [x, c.floorY + radius, z, heading];
  }

  private landAt(x: number, z: number): boolean {
    return this.heights.heightQ(x, z) >= ONE;
  }

  // an entrance step stays under land (and its sides) until the tunnel's
  // top is below the cave ceiling
  private readonly landCheck: StepCheck = (ax, ay, az, bx, by, bz) => {
    const top = max(ay, by) + ceil(this.params.tunnelRadiusMax / ONE);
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
  // the path on from where the builder stands to (tx, ty, tz). Where it
  // must change height more steeply than the slope allows, it spirals on
  // the way, at the first site clear of the circles to avoid (chambers, an
  // entrance spiral), down or up to a height the rest of the way makes up
  // by its slope; without such a site, at the end (#214)
  private pathTo(
    path: PathBuilder,
    tx: number,
    ty: number,
    tz: number,
    avoid: readonly Circle[],
    check?: StepCheck,
  ): boolean {
    if (abs(ty - path.y) <= maxRise(tx - path.x, tz - path.z)) {
      return path.walkTo(tx, ty, tz, check);
    }
    const reach = this.params.spiralRadius + ceil(path.radius / ONE) + 2;
    const site = spiralSite(
      path.x,
      path.z,
      tx,
      tz,
      avoid,
      reach,
      this.params.spiralRadius,
    );
    if (site === null) return path.walkTo(tx, ty, tz, check);
    const [sx, sz, dir] = site;
    // the height split three ways: the walk to the site and the walk on
    // each change at most 3/4 of what their slope allows, the laps the rest
    // and at least a lap's least; laps never overshoot, so the walk on keeps
    // going the same way and never climbs back towards the laps
    const sign = ty < path.y ? -1 : 1;
    const before = floorDiv(maxRise(sx - path.x, sz - path.z) * 3, 4);
    const after = floorDiv(maxRise(tx - sx, tz - sz) * 3, 4);
    const total = abs(ty - path.y);
    const plannedLaps = max(path.minLap, total - before - after);
    const walk = clamp(total - plannedLaps, 0, before);
    if (!path.walkTo(sx, path.y + sign * walk, sz, check, false)) return false;
    const left = abs(ty - path.y);
    const laps = min(left, max(path.minLap, left - after));
    const heading = headingOf(tx - sx, tz - sz);
    return (
      path.circle(heading, path.y + sign * laps, dir, check) &&
      path.walkTo(tx, ty, tz, check)
    );
  }

  // a step that keeps 2 m of rock from every piece of the system it does
  // not meet (#214): earlier tunnels, the path's own earlier steps but the
  // last two, and chambers other than its ends; near its end chambers the
  // tunnels already joined there may come close (they meet the chamber)
  private static clearOf(
    pieces: readonly CavePiece[],
    own: readonly Tunnel[],
    ends: readonly Chamber[],
    radiusQ: number,
  ): StepCheck {
    const r = radiusQ;
    const nearEnd = (x: number, z: number) =>
      ends.some((c) => {
        const reach = c.radius + ceil(r / ONE) + 6;
        return (x - c.x) * (x - c.x) + (z - c.z) * (z - c.z) < reach * reach;
      });
    return (ax, ay, az, bx, by, bz) => {
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const samples = max(1, floorDiv(isqrt(dx * dx + dy * dy + dz * dz), 2));
      const others = [...pieces, ...own.slice(0, -2)];
      for (let i = 0; i <= samples; i++) {
        const x = ax + floorDiv(dx * i, samples);
        const y = ay + floorDiv(dy * i, samples);
        const z = az + floorDiv(dz * i, samples);
        for (const piece of others) {
          if (piece.kind === "chamber" && ends.includes(piece)) continue;
          if (!boxContains(piece.box, x, y, z)) continue;
          if (
            piece.kind === "tunnel" &&
            nearEnd(x, z) &&
            piece.links.some((l) => l.kind === "chamber" && ends.includes(l))
          ) {
            continue;
          }
          if (pieceFieldQ(piece, x, y, z) - r < 2 * ONE) return false;
        }
      }
      return true;
    };
  }

  private connect(
    chambers: Chamber[],
    tunnels: Tunnel[],
    rng: Rng,
    used: Map<Chamber, Circle[]>,
  ): void {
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
      let start = Caves.connection(a, radiusQ, b.x, b.z, used);
      let end = Caves.connection(b, radiusQ, a.x, a.z, used);
      // built downwards, so a spiral sits at the lower end, above that
      // chamber's floor, rather than under the upper chamber
      let [upper, lower] = [a, b];
      if (end[1] > start[1]) {
        [start, end] = [end, start];
        [upper, lower] = [b, a];
      }
      const out = rimsAround(
        upper,
        start[3],
        headingOf(lower.x - upper.x, lower.z - upper.z),
        radiusQ,
      );
      const into = rimsAround(
        lower,
        end[3],
        headingOf(upper.x - lower.x, upper.z - lower.z),
        radiusQ,
      ).reverse();
      // both ends lie below the cave ceiling, and a path's height changes
      // monotonically; it keeps clear of the system's other pieces where
      // one of a few tries does (#214), else it is built as it comes
      const build = (stream: Rng, clear: boolean) => {
        const path = this.builder(
          start[0],
          start[1],
          start[2],
          radiusQ,
          stream,
        );
        const others: CavePiece[] = [...tunnels, ...chambers];
        const check = clear
          ? Caves.clearOf(others, path.tunnels, [upper, lower], radiusQ)
          : undefined;
        let arrived = out.every(([x, z]) => path.walkTo(x, start[1], z, check));
        arrived &&= this.pathTo(
          path,
          into[0][0],
          end[1],
          into[0][1],
          circlesOf(chambers),
          check,
        );
        arrived &&= into
          .slice(1)
          .every(([x, z]) => path.walkTo(x, end[1], z, check));
        arrived &&= path.walkTo(end[0], end[1], end[2], check);
        return arrived ? path : null;
      };
      let built: PathBuilder | null = null;
      for (let attempt = 0; attempt < 8 && built === null; attempt++) {
        built = build(new Rng(rng.int(0, 0x7fff_ffff)), true);
      }
      built ??= build(rng, false);
      arrive(built !== null);
      tunnels.push(...(built as PathBuilder).tunnels);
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
    linkPieces(tunnels, chambers);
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
    const below =
      this.params.caveCeiling - ceil(this.params.tunnelRadiusMax / ONE);
    const used = new Map<Chamber, Circle[]>();
    // the laps end back under the mouth, so the connection faces it
    const [tx, ty, tz, th] = Caves.connection(
      chambers[0],
      radiusQ,
      planned.mouthX,
      planned.mouthZ,
      used,
    );
    const entrance: Circle = [
      planned.mouthX,
      planned.mouthZ,
      this.params.spiralRadius + ceil(radiusQ / ONE),
    ];
    const [ix, iz] = rimsAround(chambers[0], th, th, radiusQ)[0];
    // laps down from the mouth, heading for the nearest chamber, then on to
    // it; clear of the other chambers where one of a few tries is (#214)
    const build = (stream: Rng, clear: boolean) => {
      const path = this.builder(
        planned.mouthX,
        mouthY + ceil(radiusQ / ONE),
        planned.mouthZ,
        radiusQ,
        stream,
      );
      const check = clear
        ? Caves.clearOf(chambers, path.tunnels, [chambers[0]], radiusQ)
        : undefined;
      if (
        !path.circle(
          headingOf(chambers[0].x - path.x, chambers[0].z - path.z),
          below,
          stream.int(0, 1) * 2 - 1,
          check,
        )
      ) {
        return null;
      }
      const laps = path.tunnels.length;
      const arrived =
        this.pathTo(
          path,
          ix,
          ty,
          iz,
          [...circlesOf(chambers), entrance],
          check,
        ) && path.walkTo(tx, ty, tz, check);
      return arrived ? { path, laps } : null;
    };
    let built: { path: PathBuilder; laps: number } | null = null;
    for (let attempt = 0; attempt < 8 && built === null; attempt++) {
      built = build(new Rng(rng.int(0, 0x7fff_ffff)), true);
    }
    built ??= build(rng, false);
    arrive(built !== null);
    const { path, laps: entranceTunnels } = built as {
      path: PathBuilder;
      laps: number;
    };

    const tunnels = [...path.tunnels];
    this.connect(chambers, tunnels, rng, used);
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
      const lowest = min(
        highest,
        max(params.caveDepth[biome], params.caveFloor + radius),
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
        mouthY + ceil(radiusQ / ONE),
        mz,
        radiusQ,
        rng,
      );
      const used = new Map<Chamber, Circle[]>();
      const [tx, ty, tz, th] = Caves.connection(
        ordered[0],
        radiusQ,
        mx,
        mz,
        used,
      );
      const [ix, iz] = rimsAround(ordered[0], th, th, radiusQ)[0];
      if (
        !this.pathTo(path, ix, ty, iz, circlesOf(chambers), this.landCheck) ||
        !path.walkTo(tx, ty, tz, this.landCheck)
      ) {
        continue;
      }

      // the entrance tunnels end where the path is below the cave ceiling
      const top = ceil(params.tunnelRadiusMax / ONE);
      const firstBelow = path.tunnels.findIndex(
        (t) => max(t.ay, t.by) + top <= params.caveCeiling,
      );
      const entranceTunnels = firstBelow < 0 ? path.tunnels.length : firstBelow;
      const tunnels = [...path.tunnels];
      this.connect(ordered, tunnels, rng, used);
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
      if (abs(this.heights.heightQ(x + dx, z + dz) - height) > rise) {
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
