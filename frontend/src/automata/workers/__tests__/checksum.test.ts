import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, createTerrain } from "@learn-sdn-hub/automata-core";

import { resultChecksum } from "../checksum";
import { TerrainHandler } from "../handler";

// the checksum the two-user check compares (Stage 2 Task 8)

function handlerFor(seed: number): TerrainHandler {
  const handler = new TerrainHandler();
  handler.init({
    op: "init",
    settings: { seed, ...DEFAULT_SETTINGS },
    generatorVersion: 1,
    selfTest: false,
  });
  return handler;
}

describe("resultChecksum", () => {
  it("is the same for the same chunk from two handlers, timing aside", () => {
    const request = { op: "chunk", cx: 0, cy: 0, cz: 0 } as const;
    const a = handlerFor(42).handle(request).reply;
    const b = handlerFor(42).handle(request).reply;
    expect(resultChecksum(a)).toBe(resultChecksum(b));
    expect(resultChecksum(a)).toMatch(/^[0-9a-f]{8}$/);
  });

  it("differs between seeds and between regions", () => {
    // the first region near the spawn that holds objects (the clearings
    // around the centre and the spawn are empty)
    const terrain = createTerrain({ seed: 42, ...DEFAULT_SETTINGS }, 1);
    const rx0 = terrain.regionOf(Math.floor(terrain.spawn.x / 256));
    const rz0 = terrain.regionOf(Math.floor(terrain.spawn.z / 256));
    const handler = handlerFor(42);
    const near = [-2, -1, 0, 1, 2].flatMap((dx) =>
      [-2, -1, 0, 1, 2].map(
        (dz) => ({ op: "region", rx: rx0 + dx, rz: rz0 + dz }) as const,
      ),
    );
    const region = near.find((r) => {
      const reply = handler.handle(r).reply;
      return reply.op === "region" && reply.region.objects.length > 0;
    });
    if (region === undefined) throw new Error("no objects near the spawn");
    const a = resultChecksum(handler.handle(region).reply);
    expect(resultChecksum(handlerFor(43).handle(region).reply)).not.toBe(a);
    expect(
      resultChecksum(handlerFor(42).handle({ ...region, rx: 1 }).reply),
    ).not.toBe(a);
  });

  it("sees a single changed byte and the order of array items", () => {
    const bytes = new Float32Array([1, 2, 3]);
    const changed = new Float32Array([1, 2, 3.5]);
    expect(resultChecksum({ positions: bytes })).not.toBe(
      resultChecksum({ positions: changed }),
    );
    expect(resultChecksum([1, 2])).not.toBe(resultChecksum([2, 1]));
    expect(resultChecksum({ a: 1, b: 2 })).toBe(resultChecksum({ b: 2, a: 1 }));
  });
});
