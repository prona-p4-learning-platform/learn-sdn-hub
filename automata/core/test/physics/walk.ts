import { ONE } from "../../src/math/fixed";
import {
  type Body,
  NO_INPUT,
  bodyAt,
  stepBody,
} from "../../src/physics/movement";
import { PhysicsWorld } from "../../src/physics/world";
import type { Tunnel } from "../../src/terrain/caves";
import { createTerrain } from "../../src/terrain/terrain";
import { DEFAULT_SETTINGS } from "../../src/world/settings";

// #214: walks every chain of tunnels of a seed's planned cave systems, joint
// by joint, to its end and back, with the physics body on the terrain alone
// (closed vaults block a straight line on purpose)

const M = 256;
const NEAR = 0.7 * M; // how close to a joint counts as there
const MAX_MS = 30_000; // per joint

// consecutive tunnels that share their ends
function chains(tunnels: readonly Tunnel[]): Tunnel[][] {
  const out: Tunnel[][] = [];
  for (const t of tunnels) {
    const last = out[out.length - 1]?.at(-1);
    if (last && last.bx === t.ax && last.by === t.ay && last.bz === t.az) {
      out[out.length - 1].push(t);
    } else {
      out.push([t]);
    }
  }
  return out;
}

function walkTo(
  world: PhysicsWorld,
  body: Body,
  x: number,
  z: number,
  radius: number,
): Body | null {
  let b = body;
  for (let ms = 0; ms < MAX_MS; ms += 50) {
    const dx = x - b.x;
    const dz = z - b.z;
    const length = Math.hypot(dx, dz);
    if (length < NEAR) return b;
    b = stepBody(
      world,
      b,
      {
        ...NO_INPUT,
        wishX: Math.round((dx / length) * ONE),
        wishZ: Math.round((dz / length) * ONE),
      },
      50,
      radius,
    );
  }
  return null;
}

// where the body got stuck, and how many joints it reached
export function walkPlannedCaves(seed: number): {
  stuck: string[];
  walked: number;
} {
  const terrain = createTerrain({ seed, ...DEFAULT_SETTINGS }, 1);
  const world = new PhysicsWorld(
    {
      densityQ: (x, y, z) => terrain.densityQ(x, y, z),
      densityBlock: (x0, y0, z0, nx, ny, nz) =>
        terrain.densityBlock(x0, y0, z0, nx, ny, nz),
      waterDepthQ: (x, z) => terrain.waterDepthQ(x, z),
      collidersIn: () => [],
    },
    1024,
  );
  const radius = terrain.plan.radius * M;
  const stuck: string[] = [];
  let walked = 0;
  for (const [s, system] of terrain.caves.planned.entries()) {
    for (const chain of chains(system.tunnels)) {
      const joints = [
        [chain[0].ax, chain[0].ay, chain[0].az],
        ...chain.map((t) => [t.bx, t.by, t.bz]),
      ].map(([x, y, z]) => [x * M + M / 2, y, z * M + M / 2]);
      const [sx, sy, sz] = joints[0];
      const ground = terrain.findGround(sx, (sy + 2) * M, sz);
      if (ground === null) {
        stuck.push(`system ${s}: no ground at a chain's start`);
        continue;
      }
      let body: Body | null = bodyAt(sx, ground, sz);
      const route = [...joints.slice(1), ...joints.slice(0, -1).reverse()];
      for (const [i, [x, , z]] of route.entries()) {
        body = walkTo(world, body, x, z, radius);
        if (body === null) {
          stuck.push(
            `system ${s}: stuck before joint ${i} of ${route.length} (${x / M}, ${z / M})`,
          );
          break;
        }
        walked++;
      }
      if (body !== null && Math.abs(body.y - ground) >= M) {
        stuck.push(
          `system ${s}: back ${(body.y - ground) / M} m off its start`,
        );
      }
    }
  }
  return { stuck, walked };
}
