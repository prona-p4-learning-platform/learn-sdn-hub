// Q16.16 fixed point and exact integer helpers (spec section 9). Everything
// the server checks computes with integers: a JS number holds every integer
// below 2^53 exactly, and +, -, * and / are correctly rounded on every
// platform, so a product or quotient below 2^53 followed by Math.floor gives
// the same integer everywhere. Each helper states the range it is exact in.

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { floor } = Math;

export const FRACTION_BITS = 16;
export const ONE = 65_536; // 1.0 in Q16.16
export const HALF = 32_768;

// largest n isqrt accepts: (isqrt(n) + 1)^2 must stay below 2^53
export const MAX_ISQRT = 0xf_ffff_ffff_ffff; // 2^52 - 1

// floor(n / d) for integers with |n| < 2^53, d != 0. The quotient of two
// such integers never rounds across an integer, so the floor is exact.
export function floorDiv(n: number, d: number): number {
  return floor(n / d);
}

// n mod d with the sign of d (floorDiv's remainder), same range
export function mod(n: number, d: number): number {
  return n - d * floor(n / d);
}

// a * b in Q16.16, rounded down; exact while |a * b| < 2^53
export function mulQ(a: number, b: number): number {
  return floor((a * b) / ONE);
}

// a / b in Q16.16, rounded down; exact while |a| * ONE < 2^53
export function divQ(a: number, b: number): number {
  return floor((a * ONE) / b);
}

// a + (b - a) * t for t in Q16.16 (0 gives a, ONE gives b)
export function lerpQ(a: number, b: number, t: number): number {
  return a + mulQ(b - a, t);
}

// floor(a * b / 2^64) for integers 0 <= a <= 2^48 and 0 <= b < 2^36: a is
// split into 16-bit limbs, so every product stays below 2^53
function mulShift64(a: number, b: number): number {
  const a0 = a % 0x1_0000;
  const a1 = floor(a / 0x1_0000) % 0x1_0000;
  const a2 = floor(a / 0x1_0000_0000);
  const s1 = a1 * b + floor((a0 * b) / 0x1_0000);
  const s2 = a2 * b + floor(s1 / 0x1_0000);
  return floor(s2 / 0x1_0000_0000);
}

// the quintic fade 6t^5 - 15t^4 + 10t^3 for t in [0, ONE], rounded down
// once from the exact value, so it rises monotonically from fadeQ(0) = 0
// through fadeQ(HALF) = HALF to fadeQ(ONE) = ONE. With t = u / 2^16 it is
// u^3 (6u^2 - 15u 2^16 + 10 2^32) / 2^64; the second factor lies in
// [2^32, 10 2^32].
export function fadeQ(t: number): number {
  return mulShift64(t * t * t, 6 * t * t - 15 * t * ONE + 10 * ONE * ONE);
}

export function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}

// the integer square root: the largest r with r * r <= n, for integers
// 0 <= n <= MAX_ISQRT. Math.sqrt only gives the first guess; the loops
// correct it to the exact floor, so the result never depends on how a
// platform rounds square roots.
export function isqrt(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > MAX_ISQRT) {
    throw new RangeError(`isqrt: ${n} is not an integer in [0, 2^52)`);
  }
  let r = floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}
