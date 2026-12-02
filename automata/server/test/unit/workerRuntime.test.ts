import { Worker } from "node:worker_threads";
import { join } from "node:path";

import { AUTOMATA_PROTOCOL_VERSION } from "@learn-sdn-hub/automata-core";

// world workers run TypeScript through ts-node's transpile-only hook and
// import core as TypeScript source (#165)
describe("worker runtime", () => {
  it("starts a TypeScript worker that imports core", async () => {
    const worker = new Worker(
      join(__dirname, "fixtures", "coreVersionWorker.ts"),
      { execArgv: ["--require", "ts-node/register/transpile-only"] },
    );

    try {
      const message = await new Promise<unknown>((resolve, reject) => {
        worker.once("message", resolve);
        worker.once("error", reject);
      });

      expect(message).toEqual({ protocolVersion: AUTOMATA_PROTOCOL_VERSION });
    } finally {
      await worker.terminate();
    }
  });
});
