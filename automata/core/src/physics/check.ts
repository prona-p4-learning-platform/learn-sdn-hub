// The server's movement check (spec section 11, #104, #205, #212): a move
// is accepted when a body could have made it, otherwise the server sends
// the last accepted position back (PositionCorrection). It does not
// re-simulate the client's input; it checks the result with tolerances:
// - horizontal speed: a budget of 1.25 x the fastest mode's speed,
//   refilled by the server's clock and capped at a second's worth; a move
//   may overdraw it by 0.5 m, which later moves pay back;
// - rising: at most a jump plus a step plus 0.25 m above the last ground;
// - airtime: after 1 s in the air the body must follow the ballistic
//   curve from where it left the ground, with 1 m of slack; who stood
//   still sent no moves, so of the pause before a jump only 0.1 s counts;
// - collision: the body may not sit in rock or a collider by more than
//   0.1 m (its height by the crouch flag), nor pass through them;
// - the edge: no further than the swim limit beyond the radius, nor below
//   bedrock or above the build ceiling;
// - flying: only platform admins (#212), within the bounds and a speed cap
//   of 1.25 x 48 m/s; anyone else's fly flag is ignored;
// - falls: each landing reports its height, which costs health
//   (rules/health.ts); water breaks a fall from where wading starts (#249).
// Each correction counts up; moves still carrying the previous count were
// sent before the client saw it and are dropped without a second one.

import { clamp, floorDiv, isqrt } from "../math/fixed";
import { MOVE_FLAGS } from "../protocol/binary";
import {
  CROUCH_HEIGHT,
  FLY_SPRINT,
  GRAVITY,
  HEIGHT,
  JUMP_SPEED,
  RADIUS,
  SPRINT,
  STEP,
  SWIM_DEPTH,
  SWIM_LIMIT,
  WADE_DEPTH,
  bodyBlocked,
} from "./movement";
import { type PhysicsWorld, UNIT } from "./world";

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { max, min, abs, ceil, round } = Math;

const m = (metres: number) => round(metres * UNIT);

const SPEED_PERCENT = 125;
const SLACK = m(0.5);
const RISE = m(1.25) + STEP + m(0.25);
const BALLISTIC_AFTER_MS = 1000;
const BALLISTIC_SLACK = m(1);
// the client sends a move every 50 ms while it moves, so the first one in
// the air left the ground no longer ago than two of them
const TAKEOFF_MS = 100;
const MAX_AIR_MS = 60_000; // keeps the curve's arithmetic small
const PENETRATION = m(0.1);
const PATH_STEP = m(0.25);
export const BEDROCK_Y = -160 * UNIT;
export const CEILING_Y = 192 * UNIT;

// the Move flags (protocol/binary.ts)
export const FLAG_CROUCHED = MOVE_FLAGS.crouched;
export const FLAG_FLYING = MOVE_FLAGS.flying;

export interface CheckState {
  x: number; // the last accepted feet, 1/256 m
  y: number;
  z: number;
  atMs: number; // the server's time of the last accepted move
  budget: number; // horizontal distance left, 1/256 m; down to -SLACK
  correction: number; // corrections so far, mod 256
  groundY: number; // the feet when last on the ground, swimming or flying
  peakY: number; // the highest feet since then, for the fall height
  // the ballistic curve the body must stay under once it has been in the
  // air for a second: from launchY, rising at most launchSpeed
  launchY: number;
  launchSpeed: number; // 1/256 m per second
  airMs: number; // in the air since the launch
}

export interface MoveToCheck {
  x: number;
  y: number;
  z: number;
  flags: number;
  correction: number; // the last correction the client had seen
}

export type CheckResult =
  | { accepted: true; state: CheckState; fall: number | null }
  | { accepted: false; reason: string };

// where a player enters the world: standing, nothing in flight
export function startCheck(
  x: number,
  y: number,
  z: number,
  nowMs: number,
  correction = 0,
): CheckState {
  return {
    x,
    y,
    z,
    atMs: nowMs,
    budget: 0,
    correction,
    groundY: y,
    peakY: y,
    launchY: y,
    launchSpeed: JUMP_SPEED,
    airMs: 0,
  };
}

// the state after a refused move: back at the last accepted position (or
// at another one, such as the spawn), counting the correction. The client
// stops there, so the ballistic curve starts again at rest; the last
// ground stays, so corrections never lift the rising limit.
export function corrected(
  state: CheckState,
  nowMs: number,
  at?: { x: number; y: number; z: number },
): CheckState {
  const to = at ?? state;
  const moved = at !== undefined;
  return {
    ...state,
    x: to.x,
    y: to.y,
    z: to.z,
    atMs: nowMs,
    budget: 0,
    correction: (state.correction + 1) & 0xff,
    groundY: moved ? to.y : state.groundY,
    peakY: moved ? to.y : max(state.peakY, to.y),
    launchY: to.y,
    launchSpeed: moved ? JUMP_SPEED : 0,
    airMs: 0,
  };
}

export function checkMove(
  world: PhysicsWorld,
  state: CheckState,
  move: MoveToCheck,
  nowMs: number,
  radius: number,
  platformAdmin: boolean,
): CheckResult {
  if (move.correction !== state.correction) {
    return { accepted: false, reason: "stale" };
  }
  const flying = platformAdmin && (move.flags & FLAG_FLYING) !== 0;
  const crouched = (move.flags & FLAG_CROUCHED) !== 0;
  const elapsed = clamp(nowMs - state.atMs, 0, 1000);

  // the edge and the world's height
  const fx = floorDiv(move.x, 16);
  const fz = floorDiv(move.z, 16);
  if (isqrt(fx * fx + fz * fz) * 16 > radius + SWIM_LIMIT) {
    return { accepted: false, reason: "edge" };
  }
  if (move.y < BEDROCK_Y || move.y > CEILING_Y) {
    return { accepted: false, reason: "height" };
  }

  // horizontal speed: a budget refilled by the server's clock
  const fastest = flying ? FLY_SPRINT : SPRINT;
  const cap = floorDiv(fastest * SPEED_PERCENT, 100);
  const budget = min(
    cap,
    state.budget + floorDiv(fastest * SPEED_PERCENT * elapsed, 100 * 1000),
  );
  const dx = move.x - state.x;
  const dz = move.z - state.z;
  const distance =
    isqrt(
      floorDiv(dx, 4) * floorDiv(dx, 4) + floorDiv(dz, 4) * floorDiv(dz, 4),
    ) * 4;
  if (distance > budget + SLACK) return { accepted: false, reason: "speed" };
  const left = budget - distance; // a debt of up to SLACK carries over

  if (flying) {
    // no collision and no movement rules; the vertical speed has the
    // same cap
    if (abs(move.y - state.y) > cap + SLACK) {
      return { accepted: false, reason: "speed" };
    }
    return {
      accepted: true,
      state: {
        ...state,
        x: move.x,
        y: move.y,
        z: move.z,
        atMs: nowMs,
        budget: left,
        groundY: move.y,
        peakY: move.y,
        launchY: move.y,
        launchSpeed: 0,
        airMs: 0,
      },
      fall: null,
    };
  }

  // in rock or a collider, or through them on the way
  const height = crouched ? CROUCH_HEIGHT : HEIGHT;
  if (
    bodyBlocked(
      world,
      move.x,
      move.y,
      move.z,
      height - PENETRATION,
      STEP,
      RADIUS - PENETRATION,
    )
  ) {
    return { accepted: false, reason: "solid" };
  }
  const rise = move.y - state.y;
  const steps = max(1, ceil(max(distance, abs(rise)) / PATH_STEP));
  const middle = floorDiv(height, 2) + m(0.1);
  for (let i = 1; i < steps; i++) {
    const px = state.x + floorDiv(dx * i, steps);
    const py = state.y + floorDiv(rise * i, steps);
    const pz = state.z + floorDiv(dz * i, steps);
    // the middle of the body, where a wall or a trunk would be
    if (world.solid(px, py + middle, pz)) {
      return { accepted: false, reason: "path" };
    }
  }

  // support: ground under the feet, or deep water
  const ground = world.groundBelow(move.x, move.y, move.z, m(0.25), m(0.35));
  // in the open water above the bed, not in a cave under a lake
  const water = world.waterDepth(move.x, move.z);
  const inWater = move.y < m(0.2) && move.y > -water - m(0.5);
  const swimming = water > SWIM_DEPTH && inWater;
  const supported = ground !== null || swimming;

  if (supported) {
    const broken = water > WADE_DEPTH && inWater;
    const fall =
      state.airMs > 0 && !broken ? max(0, state.peakY - move.y) : null;
    return {
      accepted: true,
      state: {
        ...state,
        x: move.x,
        y: move.y,
        z: move.z,
        atMs: nowMs,
        budget: left,
        groundY: move.y,
        peakY: move.y,
        launchY: move.y,
        launchSpeed: JUMP_SPEED,
        airMs: 0,
      },
      fall,
    };
  }

  // in the air: no higher than a jump above the last ground, and after a
  // second along the ballistic curve
  if (move.y - state.groundY > RISE) return { accepted: false, reason: "rise" };
  const flown = state.airMs === 0 ? min(TAKEOFF_MS, elapsed) : elapsed;
  const airMs = min(MAX_AIR_MS, state.airMs + flown);
  if (airMs > BALLISTIC_AFTER_MS) {
    const highest =
      state.launchY +
      floorDiv(state.launchSpeed * airMs, 1000) -
      floorDiv(GRAVITY * airMs * airMs, 2_000_000) +
      BALLISTIC_SLACK;
    if (move.y > highest) return { accepted: false, reason: "air" };
  }
  return {
    accepted: true,
    state: {
      ...state,
      x: move.x,
      y: move.y,
      z: move.z,
      atMs: nowMs,
      budget: left,
      peakY: max(state.peakY, move.y),
      airMs,
    },
    fall: null,
  };
}
