// The occupancy map (spec section 12, #36): which entity holds each grid
// cell, kept per 64 m region. Placement asks it, removal frees it, and an
// entity's cells may lie in several regions. Client and server keep one
// for the entities they know (Stage 3 Task 2).

import { regionKey } from "../gen/regions";
import {
  GRID_MAX_Y,
  GRID_MIN_Y,
  type GridCell,
  REGION_SIZE,
  regionOfMetre,
} from "./cells";

// a cell inside its region: x and z from the region's corner, y from the
// bottom of the grid
function localKey(x: number, y: number, z: number): number {
  const lx = x - regionOfMetre(x) * REGION_SIZE;
  const lz = z - regionOfMetre(z) * REGION_SIZE;
  return ((y - GRID_MIN_Y) * REGION_SIZE + lz) * REGION_SIZE + lx;
}

function inGrid(y: number): boolean {
  return y >= GRID_MIN_Y && y < GRID_MAX_Y;
}

export class Occupancy {
  private readonly regions = new Map<number, Map<number, number>>();
  private cells = 0;

  // occupied cells
  get size(): number {
    return this.cells;
  }

  // the entity in a cell, or null
  at(x: number, y: number, z: number): number | null {
    if (!inGrid(y)) return null;
    const region = this.regions.get(
      regionKey(regionOfMetre(x), regionOfMetre(z)),
    );
    return region?.get(localKey(x, y, z)) ?? null;
  }

  // the first entity found in any of the cells, or null if all are free;
  // cells outside the grid's height count as taken by nothing
  blocking(cells: readonly GridCell[]): number | null {
    for (const { x, y, z } of cells) {
      const entityId = this.at(x, y, z);
      if (entityId !== null) return entityId;
    }
    return null;
  }

  // takes the cells for an entity; false, and nothing taken, if one of
  // them is taken or outside the grid's height
  add(entityId: number, cells: readonly GridCell[]): boolean {
    if (cells.some(({ y }) => !inGrid(y)) || this.blocking(cells) !== null) {
      return false;
    }
    for (const { x, y, z } of cells) {
      const key = regionKey(regionOfMetre(x), regionOfMetre(z));
      let region = this.regions.get(key);
      if (region === undefined) {
        region = new Map();
        this.regions.set(key, region);
      }
      region.set(localKey(x, y, z), entityId);
      this.cells++;
    }
    return true;
  }

  // frees the cells the entity holds among these
  remove(entityId: number, cells: readonly GridCell[]): void {
    for (const { x, y, z } of cells) {
      if (!inGrid(y)) continue;
      const key = regionKey(regionOfMetre(x), regionOfMetre(z));
      const region = this.regions.get(key);
      const local = localKey(x, y, z);
      if (region?.get(local) !== entityId) continue;
      region.delete(local);
      this.cells--;
      if (region.size === 0) this.regions.delete(key);
    }
  }

  // every occupied cell with its entity, in no particular order (tests)
  entries(): [x: number, y: number, z: number, entityId: number][] {
    const out: [number, number, number, number][] = [];
    for (const [key, region] of this.regions) {
      const rx = Math.floor(key / 65_536) - 32_768;
      const rz = (key % 65_536) - 32_768;
      for (const [local, entityId] of region) {
        const lx = local % REGION_SIZE;
        const lz = Math.floor(local / REGION_SIZE) % REGION_SIZE;
        const y = Math.floor(local / (REGION_SIZE * REGION_SIZE)) + GRID_MIN_Y;
        out.push([rx * REGION_SIZE + lx, y, rz * REGION_SIZE + lz, entityId]);
      }
    }
    return out;
  }
}
