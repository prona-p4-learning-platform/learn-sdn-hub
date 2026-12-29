// Player movement (spec section 11; #104, #105, #132, #207-#213): a body
// of 0.3 m radius, 1.8 m tall standing and 1.2 m crouched, moved in
// integer steps against the density field and the colliders of objects
// and ruins. The client predicts with it every frame; the server checks
// the results with check.ts, against the same world. Positions are 1/256 m,
// velocities 1/256 m per second, times milliseconds. The wanted direction
// comes in as a Q16.16 vector, so this code needs no trigonometry.

import type { Collider } from "../gen/colliders";
import { ONE, clamp, floorDiv, isqrt } from "../math/fixed";
import { type PhysicsWorld, UNIT } from "./world";

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { max, min, abs, round, sign } = Math;

const m = (metres: number) => round(metres * UNIT);

export const RADIUS = m(0.3);
export const HEIGHT = m(1.8);
export const CROUCH_HEIGHT = m(1.2);
export const STEP = m(0.5); // stepped up without a jump
export const WALK = m(5); // per second (#105)
export const SPRINT = m(8); // unlimited (#207)
export const CROUCH = m(2.5); // #208
export const WADE = m(3); // water over 0.5 m deep at the feet
export const SWIM = m(2); // water over 1.4 m deep
export const SWIM_SPRINT = m(3);
export const FLY = m(16); // platform admins (#212)
export const FLY_SPRINT = m(48);
export const GRAVITY = m(20); // per second per second
export const JUMP_SPEED = 1810; // apex 1.25 m: sqrt(2 * 20 * 1.25) m/s
export const TERMINAL = m(50);
export const WADE_DEPTH = m(0.5);
export const SWIM_DEPTH = m(1.4);
export const SWIM_FEET = -m(1.3); // a swimmer's feet, under the sea level
export const SWIM_LIMIT = m(256); // beyond the world's radius
export const SLIDE = m(4); // down slopes steeper than 45° (#209)
const GROUND_ACCEL = 10; // full speed in 0.1 s (#213)
const AIR_CONTROL_PERCENT = 30;
const SUBSTEP_MS = 16;
const MAX_STEP = m(0.25); // per collision sub-step

export interface MoveInput {
  // the wanted direction on the ground, Q16.16, length at most ONE
  wishX: number;
  wishZ: number;
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  fly: boolean; // only platform admins (#212)
  rise: boolean; // flying: Space
  sink: boolean; // flying: the crouch key
}

export interface Body {
  x: number;
  y: number; // the feet
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  crouched: boolean;
  flying: boolean;
  swimming: boolean;
  wading: boolean;
}

export const NO_INPUT: MoveInput = {
  wishX: 0,
  wishZ: 0,
  sprint: false,
  crouch: false,
  jump: false,
  fly: false,
  rise: false,
  sink: false,
};

export function bodyAt(x: number, y: number, z: number): Body {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: false,
    crouched: false,
    flying: false,
    swimming: false,
    wading: false,
  };
}

// the points that sample a body above its step height: its centre column
// and eight around it, every 0.4 m up to the head
export function bodyBlocked(
  world: PhysicsWorld,
  x: number,
  y: number,
  z: number,
  height: number,
  from = STEP,
  radius = RADIUS,
): boolean {
  const ring = floorDiv(radius * 7, 10);
  const columns = [
    [0, 0],
    [radius, 0],
    [-radius, 0],
    [0, radius],
    [0, -radius],
    [ring, ring],
    [ring, -ring],
    [-ring, ring],
    [-ring, -ring],
  ];
  for (let level = from; ; level += m(0.4)) {
    const at = min(level, height - m(0.05));
    for (const [dx, dz] of columns) {
      if (world.solid(x + dx, y + at, z + dz)) return true;
    }
    if (at >= height - m(0.05)) return false;
  }
}

// is the ground under a point steeper than 45°? The density gradient over
// most of a lattice cell either side: the terrain's resolution, which the
// mesh shows. Over less, the kinks of trilinear interpolation inside a cell
// would count as slopes no one sees (#209, #214).
const SLOPE_SPAN = m(0.75);

function steep(world: PhysicsWorld, x: number, y: number, z: number): boolean {
  const d = SLOPE_SPAN;
  const at = y + m(0.1);
  const gx = world.sampleQ(x + d, at, z) - world.sampleQ(x - d, at, z);
  const gz = world.sampleQ(x, at, z + d) - world.sampleQ(x, at, z - d);
  const gy = world.sampleQ(x, at + d, z) - world.sampleQ(x, at - d, z);
  // up is where density falls: steep when gy^2 < gx^2 + gz^2 (45°)
  const scale = 1 << 12;
  const [ax, ay, az] = [gx, gy, gz].map((g) => floorDiv(g, scale));
  return ay * ay < ax * ax + az * az;
}

function towards(value: number, target: number, step: number): number {
  return value < target ? min(target, value + step) : max(target, value - step);
}

// one frame of movement
export function stepBody(
  world: PhysicsWorld,
  body: Body,
  input: MoveInput,
  dtMs: number,
  radiusLimit: number,
): Body {
  let state = { ...body };
  for (let left = dtMs; left > 0; left -= SUBSTEP_MS) {
    state = substep(world, state, input, min(SUBSTEP_MS, left), radiusLimit);
  }
  return state;
}

function substep(
  world: PhysicsWorld,
  body: Body,
  input: MoveInput,
  dt: number,
  radiusLimit: number,
): Body {
  const b = { ...body };
  b.flying = input.fly;

  // stand up only where there is room (#208)
  const wantCrouch = input.crouch && !b.flying;
  if (
    !wantCrouch &&
    b.crouched &&
    bodyBlocked(world, b.x, b.y, b.z, HEIGHT, CROUCH_HEIGHT)
  ) {
    b.crouched = true;
  } else {
    b.crouched = wantCrouch;
  }
  const height = b.crouched ? CROUCH_HEIGHT : HEIGHT;

  // water at the feet (#132): in the open water above the bed, not in a
  // cave under a lake
  const water = world.waterDepth(b.x, b.z);
  const underSea = b.y < m(0.2) && b.y > -water - m(0.5);
  b.swimming = !b.flying && water > SWIM_DEPTH && underSea;
  b.wading = !b.flying && !b.swimming && water > WADE_DEPTH && underSea;

  // the wanted speed for the mode
  let speed: number;
  if (b.flying) speed = input.sprint ? FLY_SPRINT : FLY;
  else if (b.swimming) speed = input.sprint ? SWIM_SPRINT : SWIM;
  else if (b.wading) speed = WADE;
  else if (b.crouched) speed = CROUCH;
  else speed = input.sprint ? SPRINT : WALK;
  const targetX = floorDiv(input.wishX * speed, ONE);
  const targetZ = floorDiv(input.wishZ * speed, ONE);
  const control =
    b.grounded || b.swimming || b.flying ? 100 : AIR_CONTROL_PERCENT;
  const accel = floorDiv(speed * GROUND_ACCEL * dt * control, 100 * 1000);
  b.vx = towards(b.vx, targetX, max(1, accel));
  b.vz = towards(b.vz, targetZ, max(1, accel));

  // on ground steeper than 45°, a body slides down and cannot jump, so
  // no one hops up a cliff (#209)
  const sliding = !b.flying && b.grounded && steep(world, b.x, b.y, b.z);

  // vertical speed
  if (b.flying) {
    b.vy = input.rise ? speed : input.sink ? -speed : 0;
  } else if (b.swimming) {
    b.vy = 0;
  } else {
    if (b.grounded && input.jump && !b.crouched && !sliding) {
      b.vy = JUMP_SPEED;
      b.grounded = false;
    }
    if (!b.grounded) {
      b.vy = max(-TERMINAL, b.vy - floorDiv(GRAVITY * dt, 1000));
    }
  }

  // sliding down slopes steeper than 45° (#209)
  if (sliding) {
    const d = SLOPE_SPAN;
    const at = b.y + m(0.1);
    const gx =
      world.sampleQ(b.x + d, at, b.z) - world.sampleQ(b.x - d, at, b.z);
    const gz =
      world.sampleQ(b.x, at, b.z + d) - world.sampleQ(b.x, at, b.z - d);
    const length = isqrt(
      floorDiv(gx, 64) * floorDiv(gx, 64) + floorDiv(gz, 64) * floorDiv(gz, 64),
    );
    if (length > 0) {
      // downhill: against the density gradient
      b.vx = -floorDiv(floorDiv(gx, 64) * SLIDE, length);
      b.vz = -floorDiv(floorDiv(gz, 64) * SLIDE, length);
    }
  }

  // horizontal movement in sub-steps, each axis on its own when blocked
  let dx = floorDiv(b.vx * dt, 1000);
  let dz = floorDiv(b.vz * dt, 1000);
  while (dx !== 0 || dz !== 0) {
    const sx = clamp(dx, -MAX_STEP, MAX_STEP);
    const sz = clamp(dz, -MAX_STEP, MAX_STEP);
    dx -= sx;
    dz -= sz;
    const moved = moveFlat(world, b, sx, sz, height, radiusLimit);
    if (!moved.x) {
      b.vx = 0;
      dx = 0;
    }
    if (!moved.z) {
      b.vz = 0;
      dz = 0;
    }
  }

  // vertical movement
  if (b.flying) {
    // no collision while flying (#212), within the world's height
    b.y = clamp(b.y + floorDiv(b.vy * dt, 1000), -160 * UNIT, 192 * UNIT);
    b.grounded = false;
  } else if (b.swimming) {
    const ground = world.groundBelow(b.x, b.y, b.z, STEP, m(3));
    b.y = max(SWIM_FEET, ground ?? SWIM_FEET);
    b.grounded = false;
  } else {
    let dy = floorDiv(b.vy * dt, 1000);
    while (dy !== 0) {
      const step = clamp(dy, -MAX_STEP, MAX_STEP);
      dy -= step;
      if (step > 0) {
        // the head's way up; below the step height the body may overlap
        // the ground, as when walking, or a slope would stop every jump
        if (bodyBlocked(world, b.x, b.y + step, b.z, height)) {
          b.vy = 0;
          break;
        }
        b.y += step;
      } else {
        const ground = world.groundBelow(b.x, b.y, b.z, 0, -step);
        if (ground !== null) {
          b.y = ground;
          b.vy = 0;
          b.grounded = true;
          break;
        }
        const edge = clearEdge(world, b, b.y + step, height);
        if (edge !== null) {
          b.y = edge;
          b.vy = 0;
          b.grounded = true;
          break;
        }
        b.y += step;
      }
    }
    // walking on: down a slope or off an edge
    if (b.vy <= 0) {
      const ground = world.groundBelow(
        b.x,
        b.y,
        b.z,
        m(0.05),
        b.grounded ? STEP : m(0.05),
      );
      if (ground !== null) {
        b.y = ground;
        b.grounded = true;
        b.vy = 0;
      } else {
        b.grounded = false;
      }
    }
  }
  return b;
}

// A falling body lands only on what lies under its middle, so one that
// comes down just beside an edge has its side inside the block as soon as
// the edge is above its step height, and could not move from there. It is
// moved out sideways, at most by its radius. Over a gap narrower than the
// body there is no way out, so it stands on the edge instead of falling in:
// returns the height of that edge's top, and null if the body falls on to y.
function clearEdge(
  world: PhysicsWorld,
  b: Body,
  y: number,
  height: number,
): number | null {
  const near = world.collidersNear(b.x, b.z);
  // the edges it passes in this step, or that it is caught at already
  let caught: Edge | null = null;
  for (const c of near) {
    const edge = edgeBeside(c, b.x, b.z);
    if (edge === null || edge.top <= y || edge.bottom >= y + height) continue;
    if (caught === null || edge.top > caught.top) caught = edge;
  }
  if (caught === null) return null;
  const passing = caught.top > y && caught.top <= b.y;
  const blocked = bodyBlocked(world, b.x, y, b.z, height);
  if (!passing && !blocked) return null;

  // where the sides would be caught, unless the ground comes before
  const level = blocked ? y : caught.top - STEP - 1;
  if (!blocked) {
    if (world.groundBelow(b.x, caught.top, b.z, 0, STEP + 1) !== null) {
      return null;
    }
    if (!bodyBlocked(world, b.x, level, b.z, height)) return null;
  }
  let x = b.x;
  let z = b.z;
  // a corner may take a push from each of its sides
  for (let i = 0; i < 3 && bodyBlocked(world, x, level, z, height); i++) {
    for (const c of near) {
      const edge = edgeBeside(c, x, z);
      if (edge === null) continue;
      if (edge.top < level + STEP || edge.bottom >= level + height) continue;
      const out = RADIUS + 2; // clear of the edge despite rounding
      x = edge.x + floorDiv(edge.dx * out, edge.distance);
      z = edge.z + floorDiv(edge.dz * out, edge.distance);
    }
  }
  if (!bodyBlocked(world, x, level, z, height)) {
    // a body that only passes the edge may still move clear by itself
    if (blocked) {
      b.x = x;
      b.z = z;
    }
    return null;
  }
  // two units over the edge, so the ground is under its middle
  const onX = caught.x - 2 * sign(caught.dx);
  const onZ = caught.z - 2 * sign(caught.dz);
  if (bodyBlocked(world, onX, caught.top, onZ, height)) return null;
  b.x = onX;
  b.z = onZ;
  return caught.top;
}

// a collider the side of a body is over or in, while its middle is beside
interface Edge {
  x: number; // the point of the collider's outline nearest to the body
  z: number;
  dx: number; // from there to the body's middle
  dz: number;
  distance: number;
  top: number;
  bottom: number;
}

function edgeBeside(c: Collider, x: number, z: number): Edge | null {
  const scale = ONE / UNIT; // Q16.16 to 1/256 m
  let ex: number;
  let ez: number;
  if (c.kind === "cylinder") {
    const cx = floorDiv(c.x, scale);
    const cz = floorDiv(c.z, scale);
    const r = floorDiv(c.radius, scale);
    const from = isqrt((x - cx) * (x - cx) + (z - cz) * (z - cz));
    if (from <= r) return null; // its middle is inside
    ex = cx + floorDiv((x - cx) * r, from);
    ez = cz + floorDiv((z - cz) * r, from);
  } else {
    ex = clamp(x, floorDiv(c.minX, scale), floorDiv(c.maxX, scale));
    ez = clamp(z, floorDiv(c.minZ, scale), floorDiv(c.maxZ, scale));
  }
  const dx = x - ex;
  const dz = z - ez;
  const distance = isqrt(dx * dx + dz * dz);
  if (distance === 0 || distance > RADIUS) return null;
  const top = floorDiv(c.maxY, scale);
  const bottom = floorDiv(c.minY, scale);
  return { x: ex, z: ez, dx, dz, distance, top, bottom };
}

// one horizontal sub-step; steps up to STEP onto ground no steeper than
// 45°, in the air too, so a body that jumps or falls onto a slope lands
// on it instead of inside it; a crouched body on the ground keeps off
// edges (#208)
function moveFlat(
  world: PhysicsWorld,
  b: Body,
  sx: number,
  sz: number,
  height: number,
  radiusLimit: number,
): { x: boolean; z: boolean } {
  const tryMove = (mx: number, mz: number): boolean => {
    const nx = b.x + mx;
    const nz = b.z + mz;
    // the swim limit beyond the radius
    const far =
      isqrt(
        floorDiv(nx, 16) * floorDiv(nx, 16) +
          floorDiv(nz, 16) * floorDiv(nz, 16),
      ) * 16;
    if (far > radiusLimit + SWIM_LIMIT) return false;
    if (b.flying) {
      // no collision while flying (#212)
      b.x = nx;
      b.z = nz;
      return true;
    }
    if (bodyBlocked(world, nx, b.y, nz, height)) return false;
    let ny = b.y;
    // in the air, only ground above the feet counts: the body falls on
    const ground = world.groundBelow(nx, b.y, nz, STEP, b.grounded ? STEP : 0);
    const distance = max(abs(mx), abs(mz));
    if (ground !== null && ground > b.y) {
      // uphill: no steeper than 45° unless a step's edge
      const rise = ground - b.y;
      if (rise > distance && rise > m(0.05) && steep(world, nx, ground, nz)) {
        return false;
      }
      if (bodyBlocked(world, nx, ground, nz, height)) return false;
      ny = ground;
    }
    if (
      b.crouched &&
      b.grounded &&
      (ground === null ||
        (ground < b.y - m(0.05) && steep(world, nx, ground, nz)))
    ) {
      // the edge guard: no step off a drop deeper than STEP, nor down
      // ground steeper than 45° (#208)
      return false;
    }
    b.x = nx;
    b.y = ny;
    b.z = nz;
    return true;
  };
  const x = sx === 0 || tryMove(sx, 0);
  const z = sz === 0 || tryMove(0, sz);
  const moved = (sx !== 0 && x) || (sz !== 0 && z);
  if (!moved && !b.flying) {
    // stuck against a trunk or another round collider: along its edge
    const slide = slideRound(world, b, sx, sz, height);
    if (slide !== null && tryMove(slide[0], slide[1])) {
      return { x: true, z: true };
    }
  }
  return { x, z };
}

// the step turned along the edge of a round collider the body touches, so
// a body glides round a trunk instead of sticking to it (#205, #213); at
// dead centre it turns the same way every time (deterministic). The turn
// leans a little outwards: the body's edge is sampled at eight points, so
// it can rest a few centimetres inside the round edge, and a step exactly
// along the tangent would stay stuck there.
function slideRound(
  world: PhysicsWorld,
  b: Body,
  mx: number,
  mz: number,
  height: number,
): [number, number] | null {
  const scale = ONE / UNIT; // Q16.16 to 1/256 m
  const step = isqrt(mx * mx + mz * mz);
  if (step === 0) return null;
  for (const c of world.collidersNear(b.x + mx, b.z + mz)) {
    if (c.kind !== "cylinder") continue;
    if (
      floorDiv(c.maxY, scale) <= b.y + STEP ||
      floorDiv(c.minY, scale) >= b.y + height
    ) {
      continue;
    }
    const nx = b.x - floorDiv(c.x, scale); // from the centre to the body
    const nz = b.z - floorDiv(c.z, scale);
    const reach = floorDiv(c.radius, scale) + RADIUS + m(0.1);
    if (nx * nx + nz * nz > reach * reach) continue;
    let tx = -nz;
    let tz = nx;
    if (tx * mx + tz * mz < 0) {
      tx = nz;
      tz = -nx;
    }
    // about 14° outwards: |t| = |n|
    tx = 4 * tx + nx;
    tz = 4 * tz + nz;
    const length = isqrt(tx * tx + tz * tz);
    if (length === 0) continue;
    return [floorDiv(tx * step, length), floorDiv(tz * step, length)];
  }
  return null;
}
