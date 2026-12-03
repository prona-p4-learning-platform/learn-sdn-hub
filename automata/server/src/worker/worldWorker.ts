import {
  type MessagePort,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";
import {
  ProtocolError,
  decodeMessage,
  isClientMessage,
} from "@learn-sdn-hub/automata-core";
import { MongoClient } from "mongodb";

import { WorldRuntime } from "../world/WorldRuntime";
import type { Store, WorldChanges } from "../store/Store";
import { MongoStore } from "../store/MongoStore";
import { PortStore } from "../store/PortStore";
import type { FromWorker, ToWorker } from "./messages";

// A world worker thread (spec section 8.1): runs the WorldRuntimes the main
// thread loads into it and owns every write of those worlds (#175). Workers
// run TypeScript through ts-node/register/transpile-only (#165).

export interface WorkerOutput {
  postMessage(message: FromWorker, transfer?: ArrayBuffer[]): void;
}

// what WorkerPool's threadSpawner passes: a MongoDB URL for the worker's own
// client, or the port to the main thread's MemoryStore
export interface WorldWorkerData {
  automataWorldWorker: true;
  mongodbUrl?: string;
  storePort?: MessagePort;
}

export class WorldWorker {
  private readonly runtimes = new Map<string, WorldRuntime>();

  constructor(
    private readonly output: WorkerOutput,
    private readonly store: Store,
  ) {}

  handle(message: ToWorker): void {
    switch (message.op) {
      case "load":
        void this.load(message.worldId);
        break;
      case "unload":
        void this.unload(message.worldId);
        break;
      case "join":
        this.runtimes
          .get(message.worldId)
          ?.join(message.sessionId, message.player);
        break;
      case "leave":
        this.runtimes.get(message.worldId)?.leave(message.sessionId);
        break;
      case "frame":
        this.frame(message.worldId, message.sessionId, message.frame);
        break;
      case "update":
        void this.update(message.worldId, message.updateId, message.changes);
        break;
    }
  }

  // stops every runtime without writing; for a worker that is terminated
  stop(): void {
    for (const runtime of this.runtimes.values()) runtime.stop();
    this.runtimes.clear();
  }

  private post(message: FromWorker, transfer?: ArrayBuffer[]): void {
    this.output.postMessage(message, transfer);
  }

  private async load(worldId: string): Promise<void> {
    if (this.runtimes.has(worldId)) {
      this.post({ op: "loaded", worldId, outcome: "ok" });
      return;
    }

    let runtime: WorldRuntime;
    try {
      const record = await this.store.getWorld(worldId);
      if (record === null) {
        this.post({ op: "loaded", worldId, outcome: "world.notFound" });
        return;
      }
      // generates the world's plan and spawn; throws for a generator
      // version this server does not know (B5)
      runtime = new WorldRuntime(record, (sessionIds, frame) =>
        this.post(
          { op: "send", worldId, sessionIds, frame },
          [frame.buffer], // encodeMessage's own buffer, not shared
        ),
      );
    } catch (err) {
      console.error(
        `[automata] world ${worldId}: loading failed:`,
        err instanceof Error ? err.message : err,
      );
      this.post({ op: "loaded", worldId, outcome: "server.unavailable" });
      return;
    }
    this.runtimes.set(worldId, runtime);
    runtime.start();
    this.post({ op: "loaded", worldId, outcome: "ok" });
  }

  // the worker's last write for the world (#175); the main thread takes the
  // metadata back once it receives "unloaded"
  private async unload(worldId: string): Promise<void> {
    const runtime = this.runtimes.get(worldId);
    if (runtime) {
      runtime.stop();
      this.runtimes.delete(worldId);

      const lastActiveAt = runtime.lastActiveAt();
      if (lastActiveAt !== null) {
        try {
          await this.store.updateWorld(worldId, { lastActiveAt });
        } catch (err) {
          console.error(
            `[automata] world ${worldId}: saving on unload failed:`,
            err instanceof Error ? err.message : err,
          );
        }
      }
    }
    this.post({ op: "unloaded", worldId });
  }

  // a lobby change of a loaded world's metadata, which this worker writes
  // (#175). Stage 1's runtime keeps no metadata; later stages apply the
  // changes to their running world here as well.
  private async update(
    worldId: string,
    updateId: number,
    changes: WorldChanges,
  ): Promise<void> {
    let ok = true;
    try {
      await this.store.updateWorld(worldId, changes);
    } catch (err) {
      ok = false;
      console.error(
        `[automata] world ${worldId}: writing a lobby change failed:`,
        err instanceof Error ? err.message : err,
      );
    }
    this.post({ op: "updated", worldId, updateId, ok });
  }

  // in-world frames arrive undecoded; anything but a client's Move (the
  // only in-world message of Stage 1) breaks the protocol
  private frame(worldId: string, sessionId: number, frame: Uint8Array): void {
    const runtime = this.runtimes.get(worldId);
    if (!runtime) return;

    try {
      const message = decodeMessage(frame);
      if (message.type !== "Move" || !isClientMessage(message)) {
        throw new ProtocolError(
          `${message.type} is no in-world client message`,
        );
      }
      runtime.move(sessionId, message);
    } catch (err) {
      if (!(err instanceof ProtocolError)) throw err;
      this.post({ op: "malformed", worldId, sessionId });
    }
  }
}

function isWorldWorkerData(data: unknown): data is WorldWorkerData {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as Partial<WorldWorkerData>).automataWorldWorker === true
  );
}

// entry point when started as a worker thread by threadSpawner; importing
// this module anywhere else starts nothing
if (!isMainThread && parentPort !== null && isWorldWorkerData(workerData)) {
  const port = parentPort;
  const { mongodbUrl, storePort } = workerData;
  let store: Store;
  if (mongodbUrl !== undefined)
    store = new MongoStore(new MongoClient(mongodbUrl));
  else if (storePort !== undefined) store = new PortStore(storePort);
  else throw new Error("world worker started without a store");

  const worker = new WorldWorker(port, store);
  port.on("message", (message: ToWorker) => worker.handle(message));
}
