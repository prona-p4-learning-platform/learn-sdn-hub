import { meshChunk } from "../../src/mesh/chunkMesh";
import {
  classifyChunk,
  columnSummary,
  sampleChunk,
} from "../../src/terrain/chunk";
import { terrainFor } from "../terrain/fixtures";

// the chunk budget (spec section 21): at most 5 ms per chunk in a worker,
// measured in the browser in Task 5. Here only a regression guard (50 ms;
// jest runs about four times slower than plain Node, CI slower still)
// over the mixed chunks near the spawn of a fresh world, with the numbers
// printed for the review comment.

it("samples and meshes a chunk within the regression guard", () => {
  const terrain = terrainFor(2_024, { relief: 2 });
  const times: number[] = [];
  for (let cx = -4; cx < 4; cx++) {
    for (let cz = -4; cz < 4; cz++) {
      const summary = columnSummary(terrain, cx, cz);
      for (let cy = -5; cy < 6; cy++) {
        if (classifyChunk(summary, cy) !== "mixed") continue;
        const start = performance.now();
        meshChunk(terrain, cx, cy, cz, sampleChunk(terrain, cx, cy, cz));
        times.push(performance.now() - start);
      }
    }
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((sum, t) => sum + t, 0) / times.length;
  const p95 = times[Math.floor(times.length * 0.95)];
  console.log(
    `chunks: ${times.length} mixed, mean ${mean.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${times[times.length - 1].toFixed(2)} ms`,
  );
  expect(mean).toBeLessThan(50);
});
