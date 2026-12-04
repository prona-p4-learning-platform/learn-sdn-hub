// Map tiles (Stage 2 Task 7a): 256 × 256 pixel images of the terrain from
// above, at 2, 8 or 32 m per pixel, rendered by the terrain workers. Each
// pixel takes its biome's ground colour, shaded by the slope of the height
// field (light from the north-west); water below the sea level is blue,
// darker with depth. Tiles read the height field without the flat places
// of deposits and ruins (Terrain.heights, not surfaceHeightQ): those would
// generate deposits in every region a tile covers (Task 4).
//
// Tile (tx, tz) at s metres per pixel covers x from tx·256·s to
// (tx + 1)·256·s, z likewise; pixel rows run north to south (z grows
// southwards), so north is up. Nothing here needs the DOM.

import {
  GROUND_COLOURS,
  ONE,
  SEA_LEVEL,
  type Terrain,
} from "@learn-sdn-hub/automata-core";

export const MAP_TILE_PIXELS = 256;
export const MAP_SCALES = [2, 8, 32] as const; // metres per pixel
export type MapScale = (typeof MAP_SCALES)[number];

export function isMapScale(value: number): value is MapScale {
  return (MAP_SCALES as readonly number[]).includes(value);
}

// the tile's side in metres
export function tileMetres(scale: MapScale): number {
  return MAP_TILE_PIXELS * scale;
}

export function mapTileKey(scale: MapScale, tx: number, tz: number): string {
  return `map:${scale}:${tx},${tz}`;
}

// the coarsest scale that still shows at least one tile pixel per screen
// pixel, for a view of metresPerScreenPixel
export function scaleFor(metresPerScreenPixel: number): MapScale {
  let best: MapScale = MAP_SCALES[0];
  for (const scale of MAP_SCALES) {
    if (scale <= metresPerScreenPixel) best = scale;
  }
  return best;
}

const SHADE = 1.2; // how strongly slopes darken or lighten
const SHALLOW: readonly [number, number, number] = [64, 132, 178];
const DEEP: readonly [number, number, number] = [22, 56, 104];
const DEEP_METRES = 40;

// RGBA bytes, row by row from the north-west corner
export function renderMapTile(
  terrain: Terrain,
  tx: number,
  tz: number,
  scale: MapScale,
): Uint8ClampedArray {
  const n = MAP_TILE_PIXELS;
  const x0 = tx * n * scale;
  const z0 = tz * n * scale;
  const half = Math.floor(scale / 2);

  // heights at pixel centres, with a pixel of border for the slopes
  const side = n + 2;
  const heights = new Float32Array(side * side);
  for (let j = 0; j < side; j++) {
    const z = z0 + (j - 1) * scale + half;
    for (let i = 0; i < side; i++) {
      const x = x0 + (i - 1) * scale + half;
      heights[j * side + i] = terrain.heights.heightQ(x, z) / ONE;
    }
  }

  const pixels = new Uint8ClampedArray(n * n * 4);
  for (let j = 0; j < n; j++) {
    const z = z0 + j * scale + half;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * scale + half;
      const at = (j + 1) * side + (i + 1);
      const h = heights[at];
      const out = (j * n + i) * 4;
      pixels[out + 3] = 255;

      if (h < SEA_LEVEL) {
        const t = Math.min(1, (SEA_LEVEL - h) / DEEP_METRES);
        for (let c = 0; c < 3; c++) {
          pixels[out + c] = SHALLOW[c] + (DEEP[c] - SHALLOW[c]) * t;
        }
        continue;
      }

      // light from the north-west: ground rising towards it is lit
      const dx = (heights[at + 1] - heights[at - 1]) / (2 * scale);
      const dz = (heights[at + side] - heights[at - side]) / (2 * scale);
      const light = Math.max(0.55, Math.min(1.35, 1 + (dx + dz) * SHADE));
      const colour = GROUND_COLOURS[terrain.biomeAt(x, z)];
      for (let c = 0; c < 3; c++) pixels[out + c] = colour[c] * light;
    }
  }
  return pixels;
}
