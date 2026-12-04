// The explored area of one player in one world (Stage 2 Task 7a): the map
// and the minimap hide every cell the player has not come near. The world
// is cut into 32 m cells; a cell is explored once the player stood within
// 160 m of its centre. The server keeps the record (from accepted moves)
// and the client runs the same rule on its predicted pose, so the map grows
// without waiting for the server.
//
// Cells are grouped in sparse tiles of 32 × 32 cells (1024 m square), one
// bit per cell, 128 bytes per tile; bit i of a tile is the cell at
// (i mod 32, i div 32) inside it. A large world (16 384 m radius) has at
// most 33 × 33 tiles. Integer math only: positions are 1/256 m.

import { floorDiv, mod } from "../math/fixed";

export const CELL_METRES = 32;
export const TILE_CELLS = 32;
export const EXPLORED_TILE_BYTES = (TILE_CELLS * TILE_CELLS) / 8;
export const REVEAL_RADIUS_METRES = 160;

const UNITS = 256; // per metre
const CELL_UNITS = CELL_METRES * UNITS;
const RADIUS_UNITS = REVEAL_RADIUS_METRES * UNITS;
const RADIUS_CELLS = Math.ceil(REVEAL_RADIUS_METRES / CELL_METRES) + 1;
const TILE_MIN = -0x8000;
const TILE_MAX = 0x7fff;

export interface ExploredTile {
  tx: number; // i16
  tz: number; // i16
  bits: Uint8Array; // EXPLORED_TILE_BYTES
}

function tileKey(tx: number, tz: number): string {
  return `${tx},${tz}`;
}

export class ExploredArea {
  private readonly byKey = new Map<string, ExploredTile>();

  // reveals every cell whose centre is within the radius of (x, z), in
  // 1/256 m; true if a cell was new
  reveal(x: number, z: number): boolean {
    const cx0 = floorDiv(x, CELL_UNITS);
    const cz0 = floorDiv(z, CELL_UNITS);
    const r2 = RADIUS_UNITS * RADIUS_UNITS;
    let changed = false;
    for (let cz = cz0 - RADIUS_CELLS; cz <= cz0 + RADIUS_CELLS; cz++) {
      const dz = cz * CELL_UNITS + CELL_UNITS / 2 - z;
      for (let cx = cx0 - RADIUS_CELLS; cx <= cx0 + RADIUS_CELLS; cx++) {
        const dx = cx * CELL_UNITS + CELL_UNITS / 2 - x;
        if (dx * dx + dz * dz <= r2 && this.set(cx, cz)) changed = true;
      }
    }
    return changed;
  }

  isExplored(cx: number, cz: number): boolean {
    const tile = this.byKey.get(
      tileKey(floorDiv(cx, TILE_CELLS), floorDiv(cz, TILE_CELLS)),
    );
    if (tile === undefined) return false;
    const i = mod(cz, TILE_CELLS) * TILE_CELLS + mod(cx, TILE_CELLS);
    return (tile.bits[i >> 3] & (1 << (i & 7))) !== 0;
  }

  // the tiles with at least one explored cell; the bits are live, copy
  // them before handing them on
  tiles(): ExploredTile[] {
    return [...this.byKey.values()];
  }

  // merges a tile, as from ExploredTiles; false if it is malformed
  addTile(tile: ExploredTile): boolean {
    if (!isTileIndex(tile.tx) || !isTileIndex(tile.tz)) return false;
    if (tile.bits.length !== EXPLORED_TILE_BYTES) return false;
    const own = this.tileAt(tile.tx, tile.tz);
    for (let i = 0; i < EXPLORED_TILE_BYTES; i++) own.bits[i] |= tile.bits[i];
    return true;
  }

  private set(cx: number, cz: number): boolean {
    const tile = this.tileAt(
      floorDiv(cx, TILE_CELLS),
      floorDiv(cz, TILE_CELLS),
    );
    const i = mod(cz, TILE_CELLS) * TILE_CELLS + mod(cx, TILE_CELLS);
    const mask = 1 << (i & 7);
    if (tile.bits[i >> 3] & mask) return false;
    tile.bits[i >> 3] |= mask;
    return true;
  }

  private tileAt(tx: number, tz: number): ExploredTile {
    const key = tileKey(tx, tz);
    let tile = this.byKey.get(key);
    if (tile === undefined) {
      tile = { tx, tz, bits: new Uint8Array(EXPLORED_TILE_BYTES) };
      this.byKey.set(key, tile);
    }
    return tile;
  }
}

function isTileIndex(value: number): boolean {
  return Number.isInteger(value) && value >= TILE_MIN && value <= TILE_MAX;
}

const STORED_TILE_BYTES = 2 + 2 + EXPLORED_TILE_BYTES;

// the stored form (automata_players): u32 tile count, then per tile i16 tx,
// i16 tz and the bits, little-endian
export function encodeExplored(area: ExploredArea): Uint8Array {
  const tiles = area.tiles();
  const bytes = new Uint8Array(4 + tiles.length * STORED_TILE_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, tiles.length, true);
  let at = 4;
  for (const tile of tiles) {
    view.setInt16(at, tile.tx, true);
    view.setInt16(at + 2, tile.tz, true);
    bytes.set(tile.bits, at + 4);
    at += STORED_TILE_BYTES;
  }
  return bytes;
}

// null for malformed bytes; no bytes at all is an empty area (records from
// before Task 7a)
export function decodeExplored(bytes: Uint8Array): ExploredArea | null {
  const area = new ExploredArea();
  if (bytes.length === 0) return area;
  if (bytes.length < 4) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(0, true);
  if (bytes.length !== 4 + count * STORED_TILE_BYTES) return null;
  const seen = new Set<string>();
  for (let n = 0, at = 4; n < count; n++, at += STORED_TILE_BYTES) {
    const tx = view.getInt16(at, true);
    const tz = view.getInt16(at + 2, true);
    const key = tileKey(tx, tz);
    if (seen.has(key)) return null;
    seen.add(key);
    area.addTile({
      tx,
      tz,
      bits: bytes.subarray(at + 4, at + STORED_TILE_BYTES),
    });
  }
  return area;
}
