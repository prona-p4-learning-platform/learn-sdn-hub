import { ONE } from "../../src/math/fixed";
import { Rng, deriveSeed, hash2, hash3 } from "../../src/math/hash";
import {
  fractal2Q,
  fractal3Q,
  latticeQ,
  noise2Q,
  noise3Q,
} from "../../src/terrain/noise";
import { type GoldenRow, expectGolden } from "../golden/golden";

// spec section 9: fixed-point gradient noise for positions up to +-32 768 m
// (#91), integer results in [-ONE, ONE], the same on every platform

const WORLD_LIMIT = 32_768; // metres

// an integer position within the world's limit
function position(rng: Rng): number {
  return rng.int(-WORLD_LIMIT, WORLD_LIMIT);
}

function wavelength(rng: Rng): number {
  return rng.int(1, 4096);
}

function expectInRange(value: number): void {
  if (!Number.isInteger(value) || value < -ONE || value > ONE) {
    throw new Error(`noise value out of range: ${value}`);
  }
}

describe("noise", () => {
  it("turns positions into Q16.16 lattice coordinates", () => {
    expect(latticeQ(WORLD_LIMIT, 1)).toBe(2 ** 31);
    expect(latticeQ(-WORLD_LIMIT, 1)).toBe(-(2 ** 31));
    expect(latticeQ(3, 2)).toBe(ONE + ONE / 2);
    expect(latticeQ(-1, 3)).toBe(Math.floor(-ONE / 3));
  });

  it("stays in [-ONE, ONE] with integer values over the whole world", () => {
    const rng = new Rng(11);
    for (let i = 0; i < 100_000; i++) {
      const length = wavelength(rng);
      expectInRange(
        noise2Q(
          rng.next(),
          latticeQ(position(rng), length),
          latticeQ(position(rng), length),
        ),
      );
      expectInRange(
        noise3Q(
          rng.next(),
          latticeQ(position(rng), length),
          latticeQ(position(rng), length),
          latticeQ(position(rng), length),
        ),
      );
    }
    for (const x of [-WORLD_LIMIT, WORLD_LIMIT]) {
      expectInRange(noise2Q(5, latticeQ(x, 1), latticeQ(-x, 1)));
      expectInRange(noise3Q(5, latticeQ(x, 1), 0, latticeQ(-x, 1)));
    }
  });

  it("is zero on lattice points", () => {
    const rng = new Rng(12);
    for (let i = 0; i < 1000; i++) {
      const x = rng.int(-WORLD_LIMIT, WORLD_LIMIT) * ONE;
      const z = rng.int(-WORLD_LIMIT, WORLD_LIMIT) * ONE;
      expect(noise2Q(rng.next(), x, z)).toBe(0);
      expect(noise3Q(rng.next(), x, z, x)).toBe(0);
    }
  });

  it("repeats for the same input and changes with the seed", () => {
    const rng = new Rng(13);
    let differ = 0;
    for (let i = 0; i < 1000; i++) {
      const x = rng.next() % (64 * ONE);
      const z = rng.next() % (64 * ONE);
      const value = noise2Q(1, x, z);
      expect(noise2Q(1, x, z)).toBe(value);
      if (noise2Q(2, x, z) !== value) differ++;
    }
    expect(differ).toBeGreaterThan(900);
  });

  it("changes smoothly", () => {
    // the slope of gradient noise stays below 6 per lattice cell, so a
    // step of 1/16 cell changes it by less than 3/8
    const step = ONE / 16;
    const rng = new Rng(14);
    for (let i = 0; i < 20_000; i++) {
      const x = rng.next() % (1024 * ONE);
      const y = rng.next() % (1024 * ONE);
      const z = rng.next() % (1024 * ONE);
      const seed = rng.next();
      const flat = Math.abs(noise2Q(seed, x + step, z) - noise2Q(seed, x, z));
      const deep = Math.abs(
        noise3Q(seed, x, y, z + step) - noise3Q(seed, x, y, z),
      );
      expect(Math.max(flat, deep)).toBeLessThan((3 * ONE) / 8);
    }
  });

  it("averages about zero and uses its range", () => {
    const rng = new Rng(15);
    let sum = 0;
    let peak = 0;
    const count = 100_000;
    for (let i = 0; i < count; i++) {
      const value = noise2Q(7, rng.next() % (4096 * ONE), rng.next() % ONE);
      sum += value;
      peak = Math.max(peak, Math.abs(value));
    }
    expect(Math.abs(sum / count)).toBeLessThan(ONE * 0.02);
    expect(peak).toBeGreaterThan(ONE / 2);
  });

  it("sums octaves into [-ONE, ONE]", () => {
    const rng = new Rng(16);
    for (let i = 0; i < 20_000; i++) {
      const options = { wavelength: wavelength(rng), octaves: rng.int(1, 6) };
      expectInRange(
        fractal2Q(rng.next(), position(rng), position(rng), options),
      );
      expectInRange(
        fractal3Q(rng.next(), position(rng), position(rng), 0, options),
      );
    }
  });

  it("gives one octave's noise for a single octave", () => {
    const options = { wavelength: 96, octaves: 1 };
    for (const [x, z] of [
      [10, 20],
      [-500, 77],
      [31_999, -31_999],
    ]) {
      expect(fractal2Q(9, x, z, options)).toBe(
        noise2Q(deriveSeed(9, 0), latticeQ(x, 96), latticeQ(z, 96)),
      );
    }
  });

  it("matches the golden vectors of generator version 1", () => {
    const rng = new Rng(0x601d);
    const rows = (count: number, row: () => GoldenRow): GoldenRow[] =>
      Array.from({ length: count }, row);
    const seeds = [0, 1, 0xdead_beef, 0xffff_ffff];
    const seed = (): number => seeds[rng.int(0, 3)];
    const lattice = (): number => latticeQ(position(rng), wavelength(rng));

    expectGolden(1, "noise", {
      hash2: rows(200, () => {
        const [s, x, z] = [seed(), rng.next() | 0, rng.next() | 0];
        return [s, x, z, hash2(s, x, z)];
      }),
      hash3: rows(200, () => {
        const [s, x, y, z] = [seed(), position(rng), position(rng), 0];
        return [s, x, y, z, hash3(s, x, y, z)];
      }),
      noise2Q: rows(200, () => {
        const [s, x, z] = [seed(), lattice(), lattice()];
        return [s, x, z, noise2Q(s, x, z)];
      }),
      noise3Q: rows(200, () => {
        const [s, x, y, z] = [seed(), lattice(), lattice(), lattice()];
        return [s, x, y, z, noise3Q(s, x, y, z)];
      }),
      fractal2Q: rows(200, () => {
        const [s, x, z] = [seed(), position(rng), position(rng)];
        const [length, octaves] = [wavelength(rng), rng.int(1, 6)];
        return [
          s,
          x,
          z,
          length,
          octaves,
          fractal2Q(s, x, z, { wavelength: length, octaves }),
        ];
      }),
      fractal3Q: rows(200, () => {
        const [s, x, y, z] = [
          seed(),
          position(rng),
          rng.int(-160, 192),
          position(rng),
        ];
        const [length, octaves] = [wavelength(rng), rng.int(1, 4)];
        return [
          s,
          x,
          y,
          z,
          length,
          octaves,
          fractal3Q(s, x, y, z, { wavelength: length, octaves }),
        ];
      }),
    });
  });
});
