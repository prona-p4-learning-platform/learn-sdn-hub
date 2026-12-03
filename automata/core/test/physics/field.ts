import type { Collider } from "../../src/gen/colliders";
import { ONE } from "../../src/math/fixed";
import { PhysicsWorld } from "../../src/physics/world";
import type { Box } from "../../src/terrain/caves";

// synthetic worlds for the physics tests: a heightfield in metres, extra
// solid cells, open water over ground below 0, and colliders

export interface FieldShape {
  height?: (x: number, z: number) => number;
  solid?: (x: number, y: number, z: number) => boolean;
  colliders?: Collider[];
}

export function field(shape: FieldShape): PhysicsWorld {
  const height = shape.height ?? (() => 0);
  const solid = shape.solid ?? (() => false);
  const densityQ = (x: number, y: number, z: number) =>
    solid(x, y, z) ? ONE : Math.round(height(x, z) * ONE) - y * ONE;
  return new PhysicsWorld({
    densityQ,
    densityBlock(x0, y0, z0, nx, ny, nz) {
      const out = new Int32Array(nx * ny * nz);
      for (let z = 0; z < nz; z++) {
        for (let y = 0; y < ny; y++) {
          for (let x = 0; x < nx; x++) {
            out[x + nx * (y + ny * z)] = densityQ(x0 + x, y0 + y, z0 + z);
          }
        }
      }
      return out;
    },
    waterDepthQ: (x, z) => Math.max(0, -Math.round(height(x, z) * ONE)),
    collidersIn: (_box: Box) => shape.colliders ?? [],
  });
}

export const M = 256; // position units per metre
