// Gradient noise in fixed point (spec section 9): Perlin's gradient noise on
// a lattice, evaluated at Q16.16 lattice coordinates with integer gradients,
// the quintic fade and fixed-point interpolation. Outputs are Q16.16 in
// [-ONE, ONE]. World positions are integer metres up to +-32 768 m (#91);
// latticeQ turns them into lattice coordinates for a wavelength.

import { ONE, clamp, fadeQ, floorDiv, lerpQ } from "../math/fixed";
import { deriveSeed, hash2, hash3 } from "../math/hash";

// the lattice coordinate of an integer position for a wavelength in the
// same unit, in Q16.16; exact while |units| * ONE < 2^53
export function latticeQ(units: number, wavelength: number): number {
  return floorDiv(units * ONE, wavelength);
}

// dot product of one of 8 gradients (axes and diagonals) with an offset
function grad2(hash: number, dx: number, dz: number): number {
  switch (hash & 7) {
    case 0:
      return dx;
    case 1:
      return -dx;
    case 2:
      return dz;
    case 3:
      return -dz;
    case 4:
      return dx + dz;
    case 5:
      return dx - dz;
    case 6:
      return -dx + dz;
    default:
      return -dx - dz;
  }
}

// dot product of one of Perlin's 12 edge gradients with an offset
function grad3(hash: number, dx: number, dy: number, dz: number): number {
  switch ((hash >>> 0) % 12) {
    case 0:
      return dx + dy;
    case 1:
      return -dx + dy;
    case 2:
      return dx - dy;
    case 3:
      return -dx - dy;
    case 4:
      return dx + dz;
    case 5:
      return -dx + dz;
    case 6:
      return dx - dz;
    case 7:
      return -dx - dz;
    case 8:
      return dy + dz;
    case 9:
      return -dy + dz;
    case 10:
      return dy - dz;
    default:
      return -dy - dz;
  }
}

// noise values are integers in [-ONE, ONE]; | 0 also turns -0 (from a
// negated zero offset) into 0

// 2D gradient noise at Q16.16 lattice coordinates, in [-ONE, ONE]
export function noise2Q(seed: number, xq: number, zq: number): number {
  const x0 = floorDiv(xq, ONE);
  const z0 = floorDiv(zq, ONE);
  const fx = xq - x0 * ONE;
  const fz = zq - z0 * ONE;
  const u = fadeQ(fx);
  const v = fadeQ(fz);

  const n00 = grad2(hash2(seed, x0, z0), fx, fz);
  const n10 = grad2(hash2(seed, x0 + 1, z0), fx - ONE, fz);
  const n01 = grad2(hash2(seed, x0, z0 + 1), fx, fz - ONE);
  const n11 = grad2(hash2(seed, x0 + 1, z0 + 1), fx - ONE, fz - ONE);

  return clamp(lerpQ(lerpQ(n00, n10, u), lerpQ(n01, n11, u), v), -ONE, ONE) | 0;
}

// 3D gradient noise at Q16.16 lattice coordinates, in [-ONE, ONE]
export function noise3Q(
  seed: number,
  xq: number,
  yq: number,
  zq: number,
): number {
  const x0 = floorDiv(xq, ONE);
  const y0 = floorDiv(yq, ONE);
  const z0 = floorDiv(zq, ONE);
  const fx = xq - x0 * ONE;
  const fy = yq - y0 * ONE;
  const fz = zq - z0 * ONE;
  const u = fadeQ(fx);
  const v = fadeQ(fy);
  const w = fadeQ(fz);
  const gx = fx - ONE;
  const gy = fy - ONE;
  const gz = fz - ONE;

  const n000 = grad3(hash3(seed, x0, y0, z0), fx, fy, fz);
  const n100 = grad3(hash3(seed, x0 + 1, y0, z0), gx, fy, fz);
  const n010 = grad3(hash3(seed, x0, y0 + 1, z0), fx, gy, fz);
  const n110 = grad3(hash3(seed, x0 + 1, y0 + 1, z0), gx, gy, fz);
  const n001 = grad3(hash3(seed, x0, y0, z0 + 1), fx, fy, gz);
  const n101 = grad3(hash3(seed, x0 + 1, y0, z0 + 1), gx, fy, gz);
  const n011 = grad3(hash3(seed, x0, y0 + 1, z0 + 1), fx, gy, gz);
  const n111 = grad3(hash3(seed, x0 + 1, y0 + 1, z0 + 1), gx, gy, gz);

  const near = lerpQ(lerpQ(n000, n100, u), lerpQ(n010, n110, u), v);
  const far = lerpQ(lerpQ(n001, n101, u), lerpQ(n011, n111, u), v);
  return clamp(lerpQ(near, far, w), -ONE, ONE) | 0;
}

export interface FractalOptions {
  wavelength: number; // of the first octave, in the positions' unit
  octaves: number; // each halves the wavelength and the amplitude
}

// the wavelength of an octave; the finest octaves stop at one unit
function octaveWavelength(wavelength: number, octave: number): number {
  return Math.max(1, floorDiv(wavelength, 1 << octave));
}

// the sum of the amplitudes ONE, ONE/2, ONE/4, ... of n octaves
function totalAmplitude(octaves: number): number {
  let total = 0;
  for (let i = 0; i < octaves; i++) total += ONE >> i;
  return total;
}

// fractal sum of 2D noise at integer positions, normalised to [-ONE, ONE];
// each octave has its own seed
export function fractal2Q(
  seed: number,
  x: number,
  z: number,
  { wavelength, octaves }: FractalOptions,
): number {
  let sum = 0;
  for (let i = 0; i < octaves; i++) {
    const length = octaveWavelength(wavelength, i);
    const value = noise2Q(
      deriveSeed(seed, i),
      latticeQ(x, length),
      latticeQ(z, length),
    );
    sum += value >> i;
  }
  return floorDiv(sum * ONE, totalAmplitude(octaves)) | 0;
}

// fractal sum of 3D noise at integer positions, normalised to [-ONE, ONE]
export function fractal3Q(
  seed: number,
  x: number,
  y: number,
  z: number,
  { wavelength, octaves }: FractalOptions,
): number {
  let sum = 0;
  for (let i = 0; i < octaves; i++) {
    const length = octaveWavelength(wavelength, i);
    const value = noise3Q(
      deriveSeed(seed, i),
      latticeQ(x, length),
      latticeQ(y, length),
      latticeQ(z, length),
    );
    sum += value >> i;
  }
  return floorDiv(sum * ONE, totalAmplitude(octaves)) | 0;
}
