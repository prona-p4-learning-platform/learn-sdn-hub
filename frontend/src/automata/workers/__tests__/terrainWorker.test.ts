import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, createTerrain } from "@learn-sdn-hub/automata-core";

import { TerrainHandler } from "../handler";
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
