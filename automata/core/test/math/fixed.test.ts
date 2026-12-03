import {
  HALF,
  MAX_ISQRT,
  ONE,
  clamp,
  divQ,
  fadeQ,
  floorDiv,
  isqrt,
  lerpQ,
  mod,
  mulQ,
} from "../../src/math/fixed";
import { Rng } from "../../src/math/hash";

// spec section 9: the fixed-point helpers are exact integer operations, so
// they agree with an arbitrary-precision reference on every input in range

function floorBig(n: bigint, d: bigint): bigint {
  const q = n / d; // truncates towards zero
  return n % d !== 0n && n < 0n !== d < 0n ? q - 1n : q;
}

function sqrtBig(n: bigint): bigint {
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2n;
  }
  return x;
}

// a signed integer with up to `bits` bits, from two draws (a draw has 32)
function signed(rng: Rng, bits: number): number {
  const high = rng.next() % 2 ** Math.max(0, bits - 32);
  const low = rng.next();
  const magnitude = bits > 32 ? high * 2 ** 32 + low : low % 2 ** bits;
  return rng.next() & 1 ? -magnitude : magnitude;
}

describe("fixed point", () => {
  const rng = new Rng(0x5eed);

  it("divides and takes remainders like floor division", () => {
    for (let i = 0; i < 10_000; i++) {
      const n = signed(rng, 52);
      const d = signed(rng, 1 + (i % 31)) || 1;
      const q = floorBig(BigInt(n), BigInt(d));
      expect(floorDiv(n, d)).toBe(Number(q));
      expect(mod(n, d)).toBe(Number(BigInt(n) - BigInt(d) * q));
    }
    expect(floorDiv(-1, 2)).toBe(-1);
    expect(mod(-1, 4)).toBe(3);
  });

  it("multiplies Q16.16 values exactly, rounding down", () => {
    for (let i = 0; i < 10_000; i++) {
      const a = signed(rng, 26);
      const b = signed(rng, 26);
      expect(mulQ(a, b)).toBe(
        Number(floorBig(BigInt(a) * BigInt(b), BigInt(ONE))),
      );
    }
    // the world's extremes: +-32 768 m in Q16.16 times a fraction
    expect(mulQ(32_768 * ONE, HALF)).toBe(16_384 * ONE);
    expect(mulQ(-32_768 * ONE, 3)).toBe(-32_768 * 3);
  });

  it("divides Q16.16 values exactly, rounding down", () => {
    for (let i = 0; i < 10_000; i++) {
      const a = signed(rng, 36);
      const b = signed(rng, 31) || 1;
      expect(divQ(a, b)).toBe(
        Number(floorBig(BigInt(a) * BigInt(ONE), BigInt(b))),
      );
    }
  });

  it("interpolates from a at 0 to b at ONE", () => {
    for (let i = 0; i < 1000; i++) {
      const a = signed(rng, 30);
      const b = signed(rng, 30);
      expect(lerpQ(a, b, 0)).toBe(a);
      expect(lerpQ(a, b, ONE)).toBe(b);
    }
    expect(lerpQ(0, 2 * ONE, HALF)).toBe(ONE);
  });

  it("fades from 0 to ONE, monotonically, through HALF", () => {
    expect(fadeQ(0)).toBe(0);
    expect(fadeQ(HALF)).toBe(HALF);
    expect(fadeQ(ONE)).toBe(ONE);
    let previous = 0;
    for (let t = 0; t <= ONE; t++) {
      const value = fadeQ(t);
      if (value < previous) throw new Error(`fadeQ falls at ${t}`);
      previous = value;
    }
  });

  it("fades exactly: the floor of 6t^5 - 15t^4 + 10t^3 at every input", () => {
    const one = BigInt(ONE);
    for (let t = 0; t <= ONE; t++) {
      const u = BigInt(t);
      const exact =
        (u * u * u * (6n * u * u - 15n * u * one + 10n * one * one)) >> 64n;
      if (fadeQ(t) !== Number(exact)) {
        throw new Error(`fadeQ(${t}) = ${fadeQ(t)}, exactly ${exact}`);
      }
    }
  });

  it("clamps", () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-5, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });

  describe("isqrt", () => {
    it("matches the integer square root of a BigInt reference", () => {
      for (let i = 0; i < 10_000; i++) {
        const n = Math.abs(signed(rng, 52)) % (MAX_ISQRT + 1);
        expect(isqrt(n)).toBe(Number(sqrtBig(BigInt(n))));
      }
    });

    it("is exact around perfect squares", () => {
      for (let i = 0; i < 10_000; i++) {
        const k = (rng.next() % (2 ** 26 - 2)) + 1;
        expect(isqrt(k * k)).toBe(k);
        expect(isqrt(k * k - 1)).toBe(k - 1);
        expect(isqrt(k * k + 1)).toBe(k);
      }
      expect(isqrt(0)).toBe(0);
      expect(isqrt(1)).toBe(1);
      expect(isqrt(MAX_ISQRT)).toBe(2 ** 26 - 1);
    });

    it("refuses what it cannot answer exactly", () => {
      expect(() => isqrt(-1)).toThrow(RangeError);
      expect(() => isqrt(2.5)).toThrow(RangeError);
      expect(() => isqrt(MAX_ISQRT + 1)).toThrow(RangeError);
    });
  });
});
