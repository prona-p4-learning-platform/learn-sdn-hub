// Integer hashing for generation (spec section 9): MurmurHash3 (x86, 32 bit)
// over the 32-bit words of the input, with Math.imul for the products, so
// every platform computes the same bits. Inputs are integers in the i32
// range; results are u32.

function mixWord(h: number, k: number): number {
  k = Math.imul(k, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  k = Math.imul(k, 0x1b873593);
  h ^= k;
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

// MurmurHash3's finaliser: every input bit affects every output bit
export function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function hash1(seed: number, a: number): number {
  return fmix32(mixWord(seed | 0, a) ^ 4);
}

export function hash2(seed: number, x: number, z: number): number {
  return fmix32(mixWord(mixWord(seed | 0, x), z) ^ 8);
}

export function hash3(seed: number, x: number, y: number, z: number): number {
  return fmix32(mixWord(mixWord(mixWord(seed | 0, x), y), z) ^ 12);
}

// a seed for one use of the world seed (a noise layer, a kind of object),
// so layers that share a world seed stay independent
export function deriveSeed(seed: number, salt: number): number {
  return hash2(seed, salt, 0x5eed);
}

// the top 16 bits of a hash as a Q16.16 fraction in [0, ONE)
export function unitQ(hash: number): number {
  return hash >>> 16;
}

// an integer in [min, max] from a hash; exact while max - min < 2^21
export function rangeInt(hash: number, min: number, max: number): number {
  return min + Math.floor(((hash >>> 0) * (max - min + 1)) / 0x1_0000_0000);
}

// a seeded sequence of u32 (mulberry32), for generation steps that draw
// several numbers in order: candidate points, cave walks
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed | 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  // an integer in [min, max]; exact while max - min < 2^21
  int(min: number, max: number): number {
    return rangeInt(this.next(), min, max);
  }

  // a Q16.16 fraction in [0, ONE)
  unitQ(): number {
    return unitQ(this.next());
  }
}
