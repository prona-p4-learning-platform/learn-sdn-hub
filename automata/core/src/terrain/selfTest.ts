// A self-test of generation (Stage 2 review focus, server/client
// agreement): a dozen values of one world, pinned here and by the golden
// tests. The client's terrain worker runs it at startup in development
// builds and reports any mismatch, so a browser that generates a
// different world shows up at once. Values of generator version 1.

import { fractal3Q, noise2Q } from "./noise";
import { createTerrain } from "./terrain";

const SETTINGS = {
  seed: 42,
  worldSize: 1,
  relief: 1,
  biomeSize: 1,
  deposits: 1,
  surfaceResources: 1,
};

// what the checks compute, as text, against what they must give
export function terrainSelfTest(): string[] {
  const terrain = createTerrain(SETTINGS, 1);
  const chamber = terrain.caves.planned[1].chambers[0];
  const objects = terrain.objectsIn(1, -1);
  const checks: [string, unknown, unknown][] = [
    ["spawn", terrain.spawn, { x: -5376, y: 2052, z: 13312, yaw: 4096 }],
    ["height 0,0", terrain.surfaceHeightQ(0, 0), 524_288],
    ["height 777,-1300", terrain.surfaceHeightQ(777, -1300), 291_062],
    ["height -2500,2500", terrain.surfaceHeightQ(-2500, 2500), 2_914_670],
    ["height 4100,50", terrain.surfaceHeightQ(4100, 50), 551_948],
    ["chamber", [chamber.x, chamber.floorY, chamber.z], [1157, -94, 245]],
    [
      "chamber density",
      terrain.densityQ(chamber.x, chamber.floorY + 1, chamber.z),
      -65_536,
    ],
    ["density 123,4,-321", terrain.densityQ(123, 4, -321), 386_951],
    ["noise2Q", noise2Q(7, 123_456, -654_321), 1012],
    [
      "fractal3Q",
      fractal3Q(9, 1000, -20, 3000, { wavelength: 64, octaves: 3 }),
      -2040,
    ],
    ["deposits 1,-1", terrain.depositsIn(1, -1).length, 1],
    [
      "objects 1,-1",
      [objects.length, objects[0]?.id, objects[0]?.groundQ],
      [13, "tree:1:-1:0", 560_618],
    ],
  ];
  return checks.flatMap(([name, actual, expected]) =>
    JSON.stringify(actual) === JSON.stringify(expected)
      ? []
      : [
          `${name}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
        ],
  );
}
