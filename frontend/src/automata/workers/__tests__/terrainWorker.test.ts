import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  ONE,
  ObjectKind,
  columnSummary,
  createTerrain,
} from "@learn-sdn-hub/automata-core";

import { TerrainHandler, placeObject, summaryOf } from "../handler";
import {
  type WorkerLike,
  TerrainWorkerPool,
  workerCount,
} from "../TerrainWorkerPool";
import type { FromTerrainWorker, ToTerrainWorker } from "../messages";

// the terrain worker's work, called directly (jsdom has no workers), and
// the pool with workers that answer in this thread

const settings = { seed: 42, ...DEFAULT_SETTINGS };

describe("terrain worker", () => {
  const handler = new TerrainHandler();

  it("passes the self-test on init", () => {
    expect(
      handler.init({
        op: "init",
        settings,
        generatorVersion: 1,
        selfTest: true,
      }),
    ).toEqual([]);
  });

  it("answers columns, chunks with transferable buffers, and regions", () => {
    const terrain = createTerrain(settings, 1);
    const [cx, cz] = [
      Math.floor(terrain.spawn.x / 256 / 32),
      Math.floor(terrain.spawn.z / 256 / 32),
    ];
    const column = handler.handle({ op: "column", cx, cz }).reply;
    expect(column.op).toBe("column");
    if (column.op !== "column") return;
    const cy = Math.floor(column.info.minSurface / 32);

    const { reply, transfer } = handler.handle({ op: "chunk", cx, cy, cz });
    expect(reply.op).toBe("chunk");
    if (reply.op !== "chunk") return;
    expect(reply.chunk.indices.length).toBeGreaterThan(0);
    expect(transfer).toContain(reply.chunk.positions.buffer);
    expect(transfer).toHaveLength(6);

    const region = handler.handle({ op: "region", rx: 0, rz: 0 }).reply;
    expect(region.op).toBe("region");
  });

  it("classifies chunks from the column info the main thread sends", () => {
    const terrain = createTerrain(settings, 1);
    // the summary comes back exactly from the info, also with caves and
    // under the sea
    for (let cx = -12; cx <= 12; cx += 3) {
      for (let cz = -12; cz <= 12; cz += 3) {
        const column = handler.handle({ op: "column", cx, cz }).reply;
        if (column.op !== "column") throw new Error("no column");
        expect(summaryOf(column.info)).toEqual(columnSummary(terrain, cx, cz));
      }
    }

    // and a chunk meshed with the info is the chunk meshed without it
    const column = handler.handle({ op: "column", cx: 0, cz: 0 }).reply;
    if (column.op !== "column") throw new Error("no column");
    const cy = Math.floor(column.info.minSurface / 32);
    const plain = handler.handle({ op: "chunk", cx: 0, cy, cz: 0 }).reply;
    const informed = handler.handle({
      op: "chunk",
      cx: 0,
      cy,
      cz: 0,
      column: column.info,
    }).reply;
    if (plain.op !== "chunk" || informed.op !== "chunk") {
      throw new Error("no chunk");
    }
    expect(plain.chunk.indices.length).toBeGreaterThan(0);
    expect({ ...informed.chunk, ms: 0 }).toEqual({ ...plain.chunk, ms: 0 });
  });

  it("gives stones and branches the slope under them, so they lie on it", () => {
    const terrain = createTerrain(settings, 1);
    const height = (x: number, z: number) => terrain.surfaceHeightQ(x, z) / ONE;
    const lying: number[] = [ObjectKind.stone, ObjectKind.branch];
    let sloped = 0;
    let upright = 0;
    // the spawn's surroundings are flat; slopes start a few regions out
    for (let rx = -8; rx <= 8; rx++) {
      for (let rz = -8; rz <= 8; rz++) {
        for (const o of terrain.objectsIn(rx, rz)) {
          const placed = placeObject(terrain, o);
          expect(placed).toMatchObject(o);
          if (lying.includes(o.kind)) {
            const east = height(o.x + 1, o.z) - height(o.x - 1, o.z);
            const south = height(o.x, o.z + 1) - height(o.x, o.z - 1);
            expect(placed.slopeX).toBeCloseTo(east / 2, 6);
            expect(placed.slopeZ).toBeCloseTo(south / 2, 6);
            if (Math.hypot(placed.slopeX, placed.slopeZ) > 0.2) sloped++;
          } else {
            expect([placed.slopeX, placed.slopeZ]).toEqual([0, 0]);
            upright++;
          }
        }
      }
    }
    expect(sloped).toBeGreaterThan(0);
    expect(upright).toBeGreaterThan(0);
  });
});

class FakeWorker implements WorkerLike {
  private readonly handler = new TerrainHandler();
  private listener: ((event: MessageEvent<FromTerrainWorker>) => void) | null =
    null;
  terminated = false;

  postMessage(message: ToTerrainWorker): void {
    queueMicrotask(() => {
      const answer: FromTerrainWorker =
        message.op === "init"
          ? { op: "ready", selfTest: this.handler.init(message) }
          : { id: message.id, ...this.handler.handle(message).reply };
      this.listener?.({ data: answer } as MessageEvent<FromTerrainWorker>);
    });
  }

  addEventListener(
    _type: "message",
    listener: (event: MessageEvent<FromTerrainWorker>) => void,
  ): void {
    this.listener = listener;
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe("terrain worker pool", () => {
  it("uses up to four workers, one less than the cores", () => {
    expect(workerCount(1)).toBe(1);
    expect(workerCount(4)).toBe(3);
    expect(workerCount(16)).toBe(4);
  });

  it("answers requests and drops the unwanted ones", async () => {
    const workers: FakeWorker[] = [];
    const pool = new TerrainWorkerPool(
      settings,
      1,
      false,
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      1,
    );
    const column = pool.request("a", { op: "column", cx: 0, cz: 0 }, 1);
    const dropped = pool.request("b", { op: "column", cx: 5, cz: 5 }, 9);
    pool.retain((key) => key === "a");
    expect((await column)?.op).toBe("column");
    expect(await dropped).toBeNull();
    pool.destroy();
    expect(workers[0].terminated).toBe(true);
  });
});
