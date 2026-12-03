import {
  Rng,
  deriveSeed,
  fmix32,
  hash1,
  hash2,
  hash3,
  rangeInt,
  unitQ,
} from "../../src/math/hash";
import { ONE } from "../../src/math/fixed";

// spec section 9: generation hashes integers with Math.imul, so every
// platform gets the same bits; the hashes must also mix well enough for
// placement and noise gradients

function popcount(value: number): number {
  let bits = 0;
  for (let v = value >>> 0; v !== 0; v >>>= 1) bits += v & 1;
  return bits;
}

const isU32 = (value: number): boolean =>
  Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;

describe("hashing", () => {
  it("gives repeatable u32 values for i32 inputs", () => {
    for (const [x, z] of [
      [0, 0],
      [-1, 1],
      [2_147_483_647, -2_147_483_648],
      [32_768, -32_768],
    ]) {
      const value = hash2(42, x, z);
      expect(isU32(value)).toBe(true);
      expect(hash2(42, x, z)).toBe(value);
      expect(isU32(hash3(42, x, z, x))).toBe(true);
      expect(isU32(hash1(42, x))).toBe(true);
    }
    expect(fmix32(0)).toBe(0);
  });

  it("depends on the order of its inputs and on the seed", () => {
    expect(hash2(1, 1, 2)).not.toBe(hash2(1, 2, 1));
    expect(hash3(1, 1, 2, 3)).not.toBe(hash3(1, 3, 2, 1));
    expect(hash2(1, 5, 5)).not.toBe(hash2(2, 5, 5));
    expect(deriveSeed(7, 0)).not.toBe(deriveSeed(7, 1));
  });

  it("flips about half the output bits when one input bit flips", () => {
    const rng = new Rng(1);
    let total = 0;
    let samples = 0;
    for (let bit = 0; bit < 32; bit++) {
      let flipped = 0;
      for (let i = 0; i < 200; i++) {
        const x = rng.next() | 0;
        const z = rng.next() | 0;
        flipped += popcount(hash2(9, x, z) ^ hash2(9, x ^ (1 << bit), z));
      }
      const average = flipped / 200;
      expect(average).toBeGreaterThan(12);
      expect(average).toBeLessThan(20);
      total += flipped;
      samples += 200;
    }
    expect(total / samples).toBeGreaterThan(15);
    expect(total / samples).toBeLessThan(17);
  });

  it("spreads neighbouring lattice points evenly", () => {
    const buckets = new Array<number>(16).fill(0);
    for (let x = -200; x < 200; x++) {
      for (let z = -200; z < 200; z++) buckets[hash2(3, x, z) >>> 28]++;
    }
    const expected = (400 * 400) / 16;
    for (const count of buckets) {
      expect(Math.abs(count - expected)).toBeLessThan(expected * 0.05);
    }
  });

  it("maps hashes to fractions and ranges", () => {
    expect(unitQ(0)).toBe(0);
    expect(unitQ(0xffff_ffff)).toBe(ONE - 1);
    expect(rangeInt(0, 3, 9)).toBe(3);
    expect(rangeInt(0xffff_ffff, 3, 9)).toBe(9);
    const seen = new Set<number>();
    const rng = new Rng(2);
    for (let i = 0; i < 1000; i++) {
      const value = rng.int(-2, 2);
      expect(value).toBeGreaterThanOrEqual(-2);
      expect(value).toBeLessThanOrEqual(2);
      seen.add(value);
    }
    expect(seen.size).toBe(5);
  });

  it("draws a repeatable sequence per seed", () => {
    const a = new Rng(123);
    const b = new Rng(123);
    const c = new Rng(124);
    const first = [a.next(), a.next(), a.next()];
    expect([b.next(), b.next(), b.next()]).toEqual(first);
    expect([c.next(), c.next(), c.next()]).not.toEqual(first);
    for (const value of first) expect(isU32(value)).toBe(true);
    const fraction = a.unitQ();
    expect(fraction).toBeGreaterThanOrEqual(0);
    expect(fraction).toBeLessThan(ONE);
  });
});
