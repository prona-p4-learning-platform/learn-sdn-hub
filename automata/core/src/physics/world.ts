// What movement collides with (#104, #205, spec section 11): the density
// field, the colliders of generated objects and ruins that still stand,
// those of placed buildings (an overlay, grid/entities.ts), and how deep
// the water is. Positions are integers in 1/256 m (the wire's unit); densities
// Q16.16 metres. The client's prediction and the server's check use this
// same code, so they agree.

import { ONE, floorDiv } from "../math/fixed";
import type { Collider } from "../gen/colliders";
import type { Box } from "../terrain/caves";

// Math's functions bound once: under jest's sandbox every global lookup
// is slow, and these run per lattice point (exactly the same elsewhere)
const { floor } = Math;

export const UNIT = 256; // position units per metre

// where the densities, colliders and water come from: a world's Terrain,
// or a synthetic field in tests
export interface DensitySourceLike {
  densityQ(x: number, y: number, z: number): number; // lattice, metres
  densityBlock(
    x0: number,
    y0: number,
    z0: number,
    nx: number,
    ny: number,
    nz: number,
  ): Int32Array;
  waterDepthQ(x: number, z: number): number;
  // without the objects removed says are gone (harvested, #205)
  collidersIn(box: Box, removed?: (objectId: string) => boolean): Collider[];
}

// what changed in the generated world: harvested objects stop colliding,
// placed buildings collide (#104, #205); grid/entities.ts's EntitySet
export interface WorldOverlay {
  harvested(objectId: string): boolean;
  collidersIn(box: Box): Collider[];
}

const BLOCK = 16; // lattice points per cached block edge
const SAMPLES = BLOCK + 1; // one more, for interpolation across the edge
const COLLIDER_REGION = 16; // metres per cached collider cell
const COLLIDER_MARGIN = 2; // metres a cell's query reaches beyond it

export class PhysicsWorld {
  private readonly blocks = new Map<number, Int32Array>();
  private lastKey = Number.NaN;
  private lastBlock: Int32Array | null = null;
  private readonly colliders = new Map<string, Collider[]>();
  private overlay: WorldOverlay | null = null;

  constructor(
    readonly source: DensitySourceLike,
    private readonly capacity = 256,
  ) {}

  // the density at a lattice point, from cached blocks
  densityQ(x: number, y: number, z: number): number {
    const bx = floorDiv(x, BLOCK);
    const by = floorDiv(y, BLOCK);
    const bz = floorDiv(z, BLOCK);
    // blocks are within ±2^10 of the origin on every axis
    const key = ((bx + 1024) * 2048 + (by + 1024)) * 2048 + (bz + 1024);
    let block = key === this.lastKey ? this.lastBlock : this.blocks.get(key);
    if (block === null || block === undefined) {
      block = this.source.densityBlock(
        bx * BLOCK,
        by * BLOCK,
        bz * BLOCK,
        SAMPLES,
        SAMPLES,
        SAMPLES,
      );
      // least recently used first: a Map iterates in insertion order
      if (this.blocks.size >= this.capacity) {
        const oldest = this.blocks.keys().next().value as number;
        this.blocks.delete(oldest);
      }
      this.blocks.set(key, block);
    } else if (key !== this.lastKey) {
      // most recently used last
      this.blocks.delete(key);
      this.blocks.set(key, block);
    }
    this.lastKey = key;
    this.lastBlock = block;
    const lx = x - bx * BLOCK;
    const ly = y - by * BLOCK;
    const lz = z - bz * BLOCK;
    return block[lx + SAMPLES * (ly + SAMPLES * lz)];
  }

  get cachedBlocks(): number {
    return this.blocks.size;
  }

  // the cached blocks, least recently used first (for tests)
  cachedKeys(): string[] {
    return [...this.blocks.keys()].map((key) => {
      const bz = (key % 2048) - 1024;
      const by = (floor(key / 2048) % 2048) - 1024;
      const bx = floor(key / 2048 / 2048) - 1024;
      return `${bx},${by},${bz}`;
    });
  }

  // the density at a position in 1/256 m, trilinear between lattice points
  sampleQ(px: number, py: number, pz: number): number {
    const x = floorDiv(px, UNIT);
    const y = floorDiv(py, UNIT);
    const z = floorDiv(pz, UNIT);
    const fx = px - x * UNIT;
    const fy = py - y * UNIT;
    const fz = pz - z * UNIT;
    const lerp = (a: number, b: number, f: number) =>
      f === 0 ? a : a + floorDiv((b - a) * f, UNIT);
    const level = (dy: number) =>
      lerp(
        lerp(this.densityQ(x, y + dy, z), this.densityQ(x + 1, y + dy, z), fx),
        lerp(
          this.densityQ(x, y + dy, z + 1),
          this.densityQ(x + 1, y + dy, z + 1),
          fx,
        ),
        fz,
      );
    const below = level(0);
    return fy === 0 ? below : lerp(below, level(1), fy);
  }

  // buildings and harvested objects from now on (EntitySet.attach)
  setOverlay(overlay: WorldOverlay | null): void {
    this.overlay = overlay;
    this.colliders.clear();
  }

  // forgets the cached colliders of every 16 m cell whose query reaches
  // into a box of metres, after a change there
  invalidate(minX: number, minZ: number, maxX: number, maxZ: number): void {
    // a cell's query reaches 2 m beyond it (collidersNear)
    const reach = COLLIDER_MARGIN;
    for (
      let cx = floorDiv(minX - reach, COLLIDER_REGION);
      cx <= floorDiv(maxX + reach, COLLIDER_REGION);
      cx++
    ) {
      for (
        let cz = floorDiv(minZ - reach, COLLIDER_REGION);
        cz <= floorDiv(maxZ + reach, COLLIDER_REGION);
        cz++
      ) {
        this.colliders.delete(`${cx},${cz}`);
      }
    }
  }

  // the colliders around a position, cached per 16 m cell
  collidersNear(px: number, pz: number): Collider[] {
    const cx = floorDiv(floorDiv(px, UNIT), COLLIDER_REGION);
    const cz = floorDiv(floorDiv(pz, UNIT), COLLIDER_REGION);
    const key = `${cx},${cz}`;
    let found = this.colliders.get(key);
    if (found === undefined) {
      if (this.colliders.size >= this.capacity) this.colliders.clear();
      const box = {
        minX: cx * COLLIDER_REGION - COLLIDER_MARGIN,
        minY: -1000,
        minZ: cz * COLLIDER_REGION - COLLIDER_MARGIN,
        maxX: (cx + 1) * COLLIDER_REGION + COLLIDER_MARGIN,
        maxY: 1000,
        maxZ: (cz + 1) * COLLIDER_REGION + COLLIDER_MARGIN,
      };
      const { overlay } = this;
      found =
        overlay === null
          ? this.source.collidersIn(box)
          : [
              ...this.source.collidersIn(box, (id) => overlay.harvested(id)),
              ...overlay.collidersIn(box),
            ];
      this.colliders.set(key, found);
    }
    return found;
  }

  // inside a collider? (positions in 1/256 m, colliders in Q16.16)
  inCollider(px: number, py: number, pz: number): boolean {
    const x = px * UNIT;
    const y = py * UNIT;
    const z = pz * UNIT;
    for (const c of this.collidersNear(px, pz)) {
      if (c.kind === "cylinder") {
        if (y < c.minY || y > c.maxY) continue;
        const dx = x - c.x;
        const dz = z - c.z;
        // compare in 1/256 m to stay below 2^53
        const r = floorDiv(c.radius, UNIT);
        const ex = floorDiv(dx, UNIT);
        const ez = floorDiv(dz, UNIT);
        if (ex * ex + ez * ez < r * r) return true;
      } else if (
        x >= c.minX &&
        x <= c.maxX &&
        y >= c.minY &&
        y <= c.maxY &&
        z >= c.minZ &&
        z <= c.maxZ
      ) {
        return true;
      }
    }
    return false;
  }

  solid(px: number, py: number, pz: number): boolean {
    return this.sampleQ(px, py, pz) > 0 || this.inCollider(px, py, pz);
  }

  // open water over the ground of a position's column, in 1/256 m
  waterDepth(px: number, pz: number): number {
    return floorDiv(
      this.source.waterDepthQ(floorDiv(px, UNIT), floorDiv(pz, UNIT)),
      ONE / UNIT,
    );
  }

  // the highest floor (density falls from solid to air going up) within
  // [py - down, py + up] at a position, in 1/256 m, or null; colliders with
  // a flat top count as floors too
  groundBelow(
    px: number,
    py: number,
    pz: number,
    up: number,
    down: number,
  ): number | null {
    const top = floorDiv(py + up, UNIT) + 1;
    const bottom = floorDiv(py - down, UNIT);
    let above = this.sampleQ(px, top * UNIT, pz);
    let ground: number | null = null;
    for (let y = top - 1; y >= bottom; y--) {
      const here = this.sampleQ(px, y * UNIT, pz);
      if (here > 0 && above <= 0) {
        const at = y * UNIT + floorDiv(here * UNIT, here - above);
        if (at <= py + up && at >= py - down) {
          ground = at;
          break;
        }
      }
      above = here;
    }
    for (const c of this.collidersNear(px, pz)) {
      const topY = floorDiv(c.maxY, ONE / UNIT);
      if (
        topY > py + up ||
        topY < py - down ||
        (ground !== null && topY <= ground)
      )
        continue;
      const over =
        c.kind === "cylinder"
          ? (() => {
              const r = floorDiv(c.radius, ONE / UNIT);
              const dx = px - floorDiv(c.x, ONE / UNIT);
              const dz = pz - floorDiv(c.z, ONE / UNIT);
              return dx * dx + dz * dz < r * r;
            })()
          : px * UNIT >= c.minX &&
            px * UNIT <= c.maxX &&
            pz * UNIT >= c.minZ &&
            pz * UNIT <= c.maxZ;
      if (over) ground = topY;
    }
    return ground;
  }
}
