// Which chunks to load (review B7): the surface band of every chunk column
// within the view distance, from the column's lowest ground - 8 m to its
// highest + 8 m, plus every chunk within a smaller radius of the player in
// all directions (caves). Nearer chunks come first, chunks in view before
// the rest; chunks beyond the view distance + a margin are unloaded.

import type { ColumnInfo } from "../workers/messages";

export const CHUNK = 32;
export const BAND_MARGIN = 8; // metres above and below the ground
export const NEAR_RADIUS = 64; // metres around the player, every chunk
export const UNLOAD_MARGIN = 64; // metres beyond the view distance

export interface ChunkWish {
  cx: number;
  cy: number;
  cz: number;
  priority: number;
}

export interface Selection {
  columns: [number, number][]; // columns whose summary is missing
  chunks: ChunkWish[];
}

export function chunkKey(cx: number, cy: number, cz: number): string {
  return `${cx},${cy},${cz}`;
}

const chunkOf = (metres: number) => Math.floor(metres / CHUNK);

// squared distance from a point to a chunk's box
function chunkDistanceSquared(
  x: number,
  y: number,
  z: number,
  cx: number,
  cy: number,
  cz: number,
): number {
  const gap = (p: number, c: number) =>
    Math.max(c * CHUNK - p, 0, p - (c + 1) * CHUNK);
  const dx = gap(x, cx);
  const dy = gap(y, cy);
  const dz = gap(z, cz);
  return dx * dx + dy * dy + dz * dz;
}

export function selectChunks(
  x: number,
  y: number,
  z: number,
  viewDistance: number,
  column: (cx: number, cz: number) => ColumnInfo | undefined,
  inView: (cx: number, cy: number, cz: number) => boolean = () => true,
): Selection {
  const columns: [number, number][] = [];
  const chunks = new Map<string, ChunkWish>();
  const wish = (cx: number, cy: number, cz: number) => {
    const key = chunkKey(cx, cy, cz);
    if (chunks.has(key)) return;
    const distance = Math.sqrt(chunkDistanceSquared(x, y, z, cx, cy, cz));
    // chunks out of view wait as if they were twice as far
    const priority = inView(cx, cy, cz) ? distance : distance * 2 + CHUNK;
    chunks.set(key, { cx, cy, cz, priority });
  };

  const reach = Math.ceil(viewDistance / CHUNK);
  const [pcx, pcz] = [chunkOf(x), chunkOf(z)];
  for (let cx = pcx - reach; cx <= pcx + reach; cx++) {
    for (let cz = pcz - reach; cz <= pcz + reach; cz++) {
      const gx = Math.max(cx * CHUNK - x, 0, x - (cx + 1) * CHUNK);
      const gz = Math.max(cz * CHUNK - z, 0, z - (cz + 1) * CHUNK);
      if (gx * gx + gz * gz > viewDistance * viewDistance) continue;
      const info = column(cx, cz);
      if (info === undefined) {
        columns.push([cx, cz]);
        continue;
      }
      const bottom = chunkOf(info.minSurface - BAND_MARGIN);
      const top = chunkOf(info.maxSurface + BAND_MARGIN);
      for (let cy = bottom; cy <= top; cy++) wish(cx, cy, cz);
    }
  }

  // every chunk near the player, also deep in caves
  const near = Math.ceil(NEAR_RADIUS / CHUNK);
  const pcy = chunkOf(y);
  for (let cx = pcx - near; cx <= pcx + near; cx++) {
    for (let cy = pcy - near; cy <= pcy + near; cy++) {
      for (let cz = pcz - near; cz <= pcz + near; cz++) {
        if (
          chunkDistanceSquared(x, y, z, cx, cy, cz) <=
          NEAR_RADIUS * NEAR_RADIUS
        ) {
          wish(cx, cy, cz);
        }
      }
    }
  }

  // nearest columns first, so the ground under the player comes first
  columns.sort(
    ([ax, az], [bx, bz]) =>
      Math.hypot(ax - pcx, az - pcz) - Math.hypot(bx - pcx, bz - pcz),
  );
  return {
    columns,
    chunks: [...chunks.values()].sort((a, b) => a.priority - b.priority),
  };
}

// may a loaded chunk stay?
export function keepChunk(
  x: number,
  y: number,
  z: number,
  viewDistance: number,
  cx: number,
  cy: number,
  cz: number,
): boolean {
  const limit = viewDistance + UNLOAD_MARGIN;
  return chunkDistanceSquared(x, y, z, cx, cy, cz) <= limit * limit;
}
