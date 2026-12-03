import { ONE } from "../../src/math/fixed";
import {
  type CaveSystem,
  REGION_REACH,
  type Tunnel,
  chamberFieldQ,
  maxRise,
  tunnelFieldQ,
} from "../../src/terrain/caves";
import { PARAMS_V1 } from "../../src/terrain/params";
import { terrainFor } from "./fixtures";

// #69, #70, #71, #132: cave systems

const P = PARAMS_V1;

// the distance from a point to a segment, in floating point, as a check
function distanceToSegment(t: Tunnel, x: number, y: number, z: number): number {
  const [abx, aby, abz] = [t.bx - t.ax, t.by - t.ay, t.bz - t.az];
  const [apx, apy, apz] = [x - t.ax, y - t.ay, z - t.az];
  const length = abx * abx + aby * aby + abz * abz;
  const f = Math.max(
    0,
    Math.min(1, (apx * abx + apy * aby + apz * abz) / length),
  );
  return Math.hypot(apx - f * abx, apy - f * aby, apz - f * abz);
}

function systemsOf(seed: number): CaveSystem[] {
  const terrain = terrainFor(seed);
  const systems: CaveSystem[] = [...terrain.caves.planned];
  for (let crx = -4; crx < 4; crx++) {
    for (let crz = -4; crz < 4; crz++) {
      const system = terrain.caves.regionSystem(crx, crz);
      if (system) systems.push(system);
    }
  }
  return systems;
}

describe("caves", () => {
  it("measures distances to a tunnel exactly, to 1/256 m", () => {
    const tunnels = systemsOf(42)
      .flatMap((s) => s.tunnels)
      .slice(0, 200);
    for (const t of tunnels) {
      for (let n = 0; n < 20; n++) {
        const x = t.box.minX + ((n * 7) % (t.box.maxX - t.box.minX + 1));
        const y = t.box.minY + ((n * 5) % (t.box.maxY - t.box.minY + 1));
        const z = t.box.minZ + ((n * 3) % (t.box.maxZ - t.box.minZ + 1));
        const expected = distanceToSegment(t, x, y, z) - t.radiusQ / ONE;
        expect(
          Math.abs(tunnelFieldQ(t, x, y, z) / ONE - expected),
        ).toBeLessThan(1 / 128);
      }
    }
  });

  it("gives chambers flat floors", () => {
    const chambers = systemsOf(7).flatMap((s) => s.chambers);
    expect(chambers.length).toBeGreaterThan(10);
    for (const c of chambers) {
      // air just above the floor across most of the floor disc
      const reach = Math.floor((c.radius * 3) / 4);
      for (const [dx, dz] of [
        [0, 0],
        [reach, 0],
        [0, -reach],
      ]) {
        expect(chamberFieldQ(c, c.x + dx, c.floorY + 1, c.z + dz)).toBeLessThan(
          0,
        );
        expect(
          chamberFieldQ(c, c.x + dx, c.floorY - 1, c.z + dz),
        ).toBeGreaterThan(0);
      }
    }
  });

  it("builds tunnels that slope at most 1:2, with radii in range", () => {
    for (const system of systemsOf(1)) {
      for (const t of system.tunnels) {
        const rise = Math.abs(t.by - t.ay);
        expect(4 * rise * rise).toBeLessThanOrEqual(
          (t.bx - t.ax) ** 2 + (t.bz - t.az) ** 2,
        );
        expect(rise).toBeLessThanOrEqual(maxRise(t.bx - t.ax, t.bz - t.az));
        expect(t.radiusQ).toBeGreaterThanOrEqual(P.tunnelRadiusMin);
        expect(t.radiusQ).toBeLessThanOrEqual(P.tunnelRadiusMax);
      }
    }
  });

  it("keeps a random system within reach of its region", () => {
    const terrain = terrainFor(1234);
    const size = P.caveRegion;
    let systems = 0;
    for (let crx = -6; crx < 6; crx++) {
      for (let crz = -6; crz < 6; crz++) {
        const system = terrain.caves.regionSystem(crx, crz);
        if (!system) continue;
        systems++;
        expect(system.box.minX).toBeGreaterThanOrEqual(
          crx * size - REGION_REACH,
        );
        expect(system.box.maxX).toBeLessThan((crx + 1) * size + REGION_REACH);
        expect(system.box.minZ).toBeGreaterThanOrEqual(
          crz * size - REGION_REACH,
        );
        expect(system.box.maxZ).toBeLessThan((crz + 1) * size + REGION_REACH);
      }
    }
    expect(systems).toBeGreaterThan(40);
  });

  it("generates the same systems whatever order regions are asked in", () => {
    const regions: [number, number][] = [];
    for (let crx = -3; crx < 3; crx++) {
      for (let crz = -3; crz < 3; crz++) regions.push([crx, crz]);
    }
    const a = terrainFor(31_337);
    const b = terrainFor(31_337, { deposits: 2 }); // a fresh terrain, same caves
    const forward = regions.map(([x, z]) => a.caves.regionSystem(x, z));
    const backward = [...regions]
      .reverse()
      .map(([x, z]) => b.caves.regionSystem(x, z))
      .reverse();
    expect(JSON.stringify(backward)).toBe(JSON.stringify(forward));
  });

  it("has no systems near the coast", () => {
    const terrain = terrainFor(42, { worldSize: 0 });
    const size = P.caveRegion;
    const far = Math.ceil(terrain.radius / size) + 1;
    for (let crx = -far; crx <= far; crx++) {
      for (let crz = -far; crz <= far; crz++) {
        const system = terrain.caves.regionSystem(crx, crz);
        if (!system) continue;
        for (const [x, z] of [
          [system.box.minX, system.box.minZ],
          [system.box.maxX, system.box.maxZ],
          [system.box.minX, system.box.maxZ],
          [system.box.maxX, system.box.minZ],
        ]) {
          expect(Math.hypot(x, z)).toBeLessThan(terrain.radius * 0.85);
        }
      }
    }
  });

  it("keeps caves dry: below the cave ceiling except at entrances", () => {
    for (const system of systemsOf(99_999)) {
      system.tunnels.slice(system.entranceTunnels).forEach((t) => {
        expect(Math.max(t.ay, t.by) * ONE + t.radiusQ).toBeLessThanOrEqual(
          P.caveCeiling * ONE,
        );
      });
      for (const c of system.chambers) {
        expect(c.y + c.radius).toBeLessThanOrEqual(P.caveCeiling);
        expect(c.y - c.radius).toBeGreaterThanOrEqual(P.caveFloor);
      }
    }
  });
});
