// How dark a place is for lying below the surface (#100, #136): 0 in the
// open to 1 deep in a cave, by the metres of ground above it, as the
// terrain's shader darkens the rock (shaders/terrain.wgsl).

export type Underground = (x: number, y: number, z: number) => number;

const FROM = 8; // metres below the surface
const TO = 24;

export function undergroundOf(
  surfaceAt: (x: number, z: number) => number, // metres
): Underground {
  return (x, y, z) => {
    const t = (surfaceAt(x, z) - y - FROM) / (TO - FROM);
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };
}
