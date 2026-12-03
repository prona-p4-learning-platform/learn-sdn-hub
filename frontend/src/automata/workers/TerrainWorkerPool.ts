// A pool of terrain workers (spec section 10): min(4, cores - 1), at least
// one. Jobs wait in a queue and the most urgent (lowest priority number)
// goes to the next free worker; a job that is no longer wanted is dropped
// before it starts. Each job has a key, so asking again for the same
// thing only updates its priority.

import type { WorldSettings } from "@learn-sdn-hub/automata-core";

import type {
  FromTerrainWorker,
  TerrainRequest,
  TerrainResult,
  ToTerrainWorker,
} from "./messages";

export interface WorkerLike {
  postMessage(message: ToTerrainWorker): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<FromTerrainWorker>) => void,
  ): void;
  terminate(): void;
}

interface Job {
  key: string;
  request: TerrainRequest;
  priority: number;
  resolve: (result: TerrainResult | null) => void;
}

export function workerCount(
  cores = navigator.hardwareConcurrency || 2,
): number {
  return Math.max(1, Math.min(4, cores - 1));
}

export class TerrainWorkerPool {
  private readonly queue = new Map<string, Job>();
  private readonly running = new Map<number, Job>(); // by request id
  private readonly idle: WorkerLike[] = [];
  private readonly workers: WorkerLike[] = [];
  private nextId = 1;
  private stopped = false;
  readonly ready: Promise<string[]>;

  constructor(
    settings: WorldSettings,
    generatorVersion: number,
    selfTest: boolean,
    spawn: () => WorkerLike,
    count = workerCount(),
  ) {
    const readies: Promise<string[]>[] = [];
    for (let i = 0; i < count; i++) {
      const worker = spawn();
      this.workers.push(worker);
      readies.push(
        new Promise((resolve) => {
          worker.addEventListener("message", (event) => {
            const message = event.data;
            if (message.op === "ready") {
              this.idle.push(worker);
              resolve(message.selfTest);
              this.pump();
              return;
            }
            this.finish(worker, message);
          });
        }),
      );
      // only the first worker runs the self-test
      worker.postMessage({
        op: "init",
        settings,
        generatorVersion,
        selfTest: selfTest && i === 0,
      });
    }
    this.ready = Promise.all(readies).then((lists) => lists.flat());
  }

  // asks for a result; resolves with null if the job is dropped
  request(
    key: string,
    request: TerrainRequest,
    priority: number,
  ): Promise<TerrainResult | null> {
    const queued = this.queue.get(key);
    if (queued) {
      queued.priority = priority;
      return new Promise((resolve) => {
        const earlier = queued.resolve;
        queued.resolve = (result) => {
          earlier(result);
          resolve(result);
        };
      });
    }
    return new Promise((resolve) => {
      this.queue.set(key, { key, request, priority, resolve });
      this.pump();
    });
  }

  // drops queued jobs the caller no longer wants
  retain(wanted: (key: string) => boolean): void {
    for (const [key, job] of this.queue) {
      if (!wanted(key)) {
        this.queue.delete(key);
        job.resolve(null);
      }
    }
  }

  get pending(): number {
    return this.queue.size + this.running.size;
  }

  destroy(): void {
    this.stopped = true;
    for (const worker of this.workers) worker.terminate();
    for (const job of [...this.queue.values(), ...this.running.values()]) {
      job.resolve(null);
    }
    this.queue.clear();
    this.running.clear();
  }

  private pump(): void {
    while (!this.stopped && this.idle.length > 0 && this.queue.size > 0) {
      let next: Job | null = null;
      for (const job of this.queue.values()) {
        if (next === null || job.priority < next.priority) next = job;
      }
      const worker = this.idle.pop();
      if (next === null || worker === undefined) return;
      this.queue.delete(next.key);
      const id = this.nextId++;
      this.running.set(id, next);
      worker.postMessage({ id, ...next.request });
    }
  }

  private finish(worker: WorkerLike, message: FromTerrainWorker): void {
    if (message.op === "ready") return;
    const job = this.running.get(message.id);
    this.running.delete(message.id);
    this.idle.push(worker);
    if (job) {
      if (message.op === "error") {
        console.error(`[automata] terrain worker: ${message.message}`);
        job.resolve(null);
      } else {
        const { id: _id, ...result } = message;
        job.resolve(result);
      }
    }
    this.pump();
  }
}
