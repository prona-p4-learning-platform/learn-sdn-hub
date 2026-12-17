import { join } from "node:path";
import { type MessagePort, MessageChannel, Worker } from "node:worker_threads";

import { serveStore } from "./store/PortStore";
import type { Store, WorldChanges } from "./store/Store";
import type {
  FromWorker,
  LoadOutcome,
  PlayerInfo,
  ToWorker,
} from "./worker/messages";
import type { WorldWorkerData } from "./worker/worldWorker";

// The main thread's side of the world workers (spec sections 8.1, 8.2).
// It decides where and when worlds load and unload: a world loads into the
// least-loaded worker when someone enters it, and unloads after the idle
// timeout without players. Workers start when a world first needs them.
// While a world is loaded, its worker owns every write for it (#175).
// At the loaded-world cap, the world that has been empty longest unloads
// early to make room; if none is empty, entering answers server.busy (#183).
// Lobby changes of a world's metadata go to its worker while it is loaded,
// else the main thread writes them; a load waits for such a write (write).

export interface WorkerLike {
  post(message: ToWorker, transfer?: ArrayBuffer[]): void;
  onMessage(listener: (message: FromWorker) => void): void;
  onExit(listener: (exitCode: number) => void): void;
  terminate(): Promise<void>;
}

// where worker output goes (the Host)
export interface PoolSink {
  deliver(
    worldId: string,
    sessionIds: readonly number[],
    frame: Uint8Array,
  ): void;
  malformed(worldId: string, sessionId: number): void;
  // the sessions of a world whose worker died
  lost(worldId: string, sessionIds: readonly number[]): void;
}

export interface PoolOptions {
  size: number; // AUTOMATA_WORKERS
  idleUnloadMs: number; // AUTOMATA_IDLE_UNLOAD_MINUTES
  maxLoadedWorlds: number; // AUTOMATA_MAX_LOADED_WORLDS
  spawn: () => WorkerLike;
}

export type EnterOutcome = LoadOutcome | "server.busy";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

interface Slot {
  worker: WorkerLike | undefined; // started on demand, again after a crash
  worlds: Set<string>;
}

interface World {
  worldId: string;
  slot: Slot;
  worker: WorkerLike;
  state: "loading" | "loaded" | "unloading";
  sessions: Set<number>;
  emptySince: number; // when the last session left, for #183
  idleTimer: NodeJS.Timeout | undefined;
  loaded: Deferred<LoadOutcome>;
  unloaded: Deferred<void>;
}

interface PendingUpdate {
  worker: WorkerLike;
  done: Deferred<boolean>;
}

export class WorkerPool {
  private readonly slots: Slot[];
  private readonly worlds = new Map<string, World>();
  // main-thread writes in progress, by world; a load waits for them
  private readonly writing = new Map<string, Promise<unknown>>();
  // updates posted to workers, by updateId
  private readonly updates = new Map<number, PendingUpdate>();
  private nextUpdateId = 1;
  private sink: PoolSink | undefined;
  private closing: Promise<void> | undefined;

  constructor(private readonly options: PoolOptions) {
    this.slots = Array.from({ length: options.size }, () => ({
      worker: undefined,
      worlds: new Set<string>(),
    }));
  }

  connect(sink: PoolSink): void {
    this.sink = sink;
  }

  // in a worker: loading, loaded or unloading
  isLoaded(worldId: string): boolean {
    return this.worlds.has(worldId);
  }

  // loads the world if needed and adds the session's player; "ok" is
  // answered before the worker's Welcome can arrive
  async enter(
    worldId: string,
    sessionId: number,
    player: PlayerInfo,
  ): Promise<EnterOutcome> {
    const outcome = await this.ensureLoaded(worldId);
    const world = this.worlds.get(worldId);
    if (outcome !== "ok" || world === undefined) return outcome;

    clearTimeout(world.idleTimer);
    world.idleTimer = undefined;
    world.sessions.add(sessionId);
    world.worker.post({ op: "join", worldId, sessionId, player });
    return "ok";
  }

  // the sessions in a world (0 if it is not loaded)
  playerCount(worldId: string): number {
    return this.worlds.get(worldId)?.sessions.size ?? 0;
  }

  // writes a lobby change of a world's metadata where #175 puts it: in the
  // world's worker while the world is loaded, else with writeHere in the
  // main thread, and no load starts until that write is done. Rejects if
  // the write fails.
  async write(
    worldId: string,
    changes: WorldChanges,
    writeHere: () => Promise<void>,
  ): Promise<void> {
    for (;;) {
      const world = this.worlds.get(worldId);
      if (world === undefined) {
        const written = writeHere();
        const settled = written.catch(() => undefined);
        this.writing.set(worldId, settled);
        try {
          await written;
        } finally {
          if (this.writing.get(worldId) === settled) {
            this.writing.delete(worldId);
          }
        }
        return;
      }
      if (world.state === "loading") {
        await world.loaded.promise;
      } else if (world.state === "unloading") {
        await world.unloaded.promise;
      } else {
        if (!(await this.update(world, changes))) {
          throw new Error(
            `world ${worldId}: the worker did not write a change`,
          );
        }
        return;
      }
    }
  }

  leave(worldId: string, sessionId: number): void {
    const world = this.worlds.get(worldId);
    if (world === undefined || !world.sessions.delete(sessionId)) return;

    world.worker.post({ op: "leave", worldId, sessionId });
    if (world.sessions.size === 0) {
      world.emptySince = Date.now();
      this.startIdleTimer(world);
    }
  }

  // an in-world frame of a session in the world, undecoded; copied, since
  // the caller's bytes may be a view into a larger buffer
  forward(worldId: string, sessionId: number, frame: Uint8Array): void {
    const world = this.worlds.get(worldId);
    if (world?.state !== "loaded" || !world.sessions.has(sessionId)) return;

    const copy = new Uint8Array(frame);
    world.worker.post({ op: "frame", worldId, sessionId, frame: copy }, [
      copy.buffer,
    ]);
  }

  // unloads every world (their workers write them) and stops the workers;
  // entering answers server.unavailable from now on
  close(): Promise<void> {
    this.closing ??= this.shutDown();
    return this.closing;
  }

  private async shutDown(): Promise<void> {
    for (const world of this.worlds.values()) clearTimeout(world.idleTimer);
    await Promise.all([...this.worlds.values()].map((w) => w.loaded.promise));

    const remaining = [...this.worlds.values()];
    for (const world of remaining) {
      if (world.state === "loaded") this.unload(world);
    }
    await Promise.all(remaining.map((world) => world.unloaded.promise));
    const workers = this.slots.flatMap((slot) => slot.worker ?? []);
    await Promise.all(workers.map((worker) => worker.terminate()));
  }

  private async ensureLoaded(worldId: string): Promise<EnterOutcome> {
    for (;;) {
      if (this.closing !== undefined) return "server.unavailable";

      const world = this.worlds.get(worldId);
      const writing = this.writing.get(worldId);
      if (world === undefined && writing !== undefined) {
        await writing;
      } else if (world === undefined) {
        if (this.worlds.size >= this.options.maxLoadedWorlds) {
          const empty = this.emptyLongest();
          if (empty === undefined) return "server.busy";
          this.unload(empty);
          await empty.unloaded.promise;
        } else {
          this.load(worldId);
        }
      } else if (world.state === "loaded") {
        return "ok";
      } else if (world.state === "loading") {
        const outcome = await world.loaded.promise;
        if (outcome !== "ok") return outcome;
      } else {
        await world.unloaded.promise;
      }
    }
  }

  private load(worldId: string): void {
    const slot = this.slots.reduce((least, slot) =>
      slot.worlds.size < least.worlds.size ? slot : least,
    );
    const worker = slot.worker ?? this.start(slot);
    const world: World = {
      worldId,
      slot,
      worker,
      state: "loading",
      sessions: new Set(),
      emptySince: Date.now(),
      idleTimer: undefined,
      loaded: deferred(),
      unloaded: deferred(),
    };
    this.worlds.set(worldId, world);
    slot.worlds.add(worldId);
    worker.post({ op: "load", worldId });
  }

  private update(world: World, changes: WorldChanges): Promise<boolean> {
    const updateId = this.nextUpdateId++;
    const done = deferred<boolean>();
    this.updates.set(updateId, { worker: world.worker, done });
    world.worker.post({
      op: "update",
      worldId: world.worldId,
      updateId,
      changes,
    });
    return done.promise;
  }

  private unload(world: World): void {
    world.state = "unloading";
    clearTimeout(world.idleTimer);
    world.idleTimer = undefined;
    world.worker.post({ op: "unload", worldId: world.worldId });
  }

  private startIdleTimer(world: World): void {
    clearTimeout(world.idleTimer);
    if (this.closing !== undefined) return;
    world.idleTimer = setTimeout(() => {
      world.idleTimer = undefined;
      if (world.state === "loaded" && world.sessions.size === 0) {
        this.unload(world);
      }
    }, this.options.idleUnloadMs);
  }

  private emptyLongest(): World | undefined {
    let found: World | undefined;
    for (const world of this.worlds.values()) {
      if (world.state !== "loaded" || world.sessions.size > 0) continue;
      if (found === undefined || world.emptySince < found.emptySince) {
        found = world;
      }
    }
    return found;
  }

  private forget(world: World): void {
    clearTimeout(world.idleTimer);
    this.worlds.delete(world.worldId);
    world.slot.worlds.delete(world.worldId);
  }

  private start(slot: Slot): WorkerLike {
    const worker = this.options.spawn();
    slot.worker = worker;
    worker.onMessage((message) => this.receive(worker, message));
    worker.onExit((exitCode) => this.exited(slot, worker, exitCode));
    return worker;
  }

  private receive(worker: WorkerLike, message: FromWorker): void {
    switch (message.op) {
      case "loaded": {
        const world = this.worlds.get(message.worldId);
        if (world?.worker !== worker || world.state !== "loading") return;
        if (message.outcome === "ok") {
          world.state = "loaded";
          this.startIdleTimer(world); // the entering session cancels it
        } else {
          this.forget(world);
        }
        world.loaded.resolve(message.outcome);
        return;
      }
      case "unloaded": {
        const world = this.worlds.get(message.worldId);
        if (world?.worker !== worker || world.state !== "unloading") return;
        this.forget(world);
        world.unloaded.resolve();
        return;
      }
      case "send":
        this.sink?.deliver(message.worldId, message.sessionIds, message.frame);
        return;
      case "malformed":
        this.sink?.malformed(message.worldId, message.sessionId);
        return;
      case "updated": {
        const update = this.updates.get(message.updateId);
        if (update?.worker !== worker) return;
        this.updates.delete(message.updateId);
        update.done.resolve(message.ok);
        return;
      }
    }
  }

  // a worker that dies takes its worlds with it; their sessions are closed
  // and the slot starts a new worker when a world next needs one
  private exited(slot: Slot, worker: WorkerLike, exitCode: number): void {
    if (slot.worker !== worker) return;
    slot.worker = undefined;

    const worldIds = [...slot.worlds];
    if (this.closing === undefined && worldIds.length > 0) {
      console.error(
        `[automata] a world worker exited with code ${exitCode}; ${worldIds.length} world(s) closed`,
      );
    }
    for (const [updateId, update] of this.updates) {
      if (update.worker !== worker) continue;
      this.updates.delete(updateId);
      update.done.resolve(false);
    }
    for (const worldId of worldIds) {
      const world = this.worlds.get(worldId);
      if (world === undefined) continue;
      this.forget(world);
      if (world.sessions.size > 0)
        this.sink?.lost(worldId, [...world.sessions]);
      world.loaded.resolve("server.unavailable");
      world.unloaded.resolve();
    }
  }
}

const WORKER_FILE = join(__dirname, "worker", "worldWorker.ts");

// starts real worker threads (#165). With MongoDB each worker opens its own
// client; without, it reaches the main thread's MemoryStore over a port.
// devCommands is AUTOMATA_DEV_COMMANDS (#227).
export function threadSpawner(
  storage: { mongodbUrl: string } | { store: Store },
  devCommands = false,
): () => WorkerLike {
  return () => {
    const data: WorldWorkerData = { automataWorldWorker: true, devCommands };
    const transferList: MessagePort[] = [];
    let storePort: MessagePort | undefined;
    if ("mongodbUrl" in storage) {
      data.mongodbUrl = storage.mongodbUrl;
    } else {
      const { port1, port2 } = new MessageChannel();
      serveStore(port1, storage.store);
      storePort = port1;
      data.storePort = port2;
      transferList.push(port2);
    }

    const worker = new Worker(WORKER_FILE, {
      workerData: data,
      transferList,
      execArgv: ["--require", "ts-node/register/transpile-only"],
    });
    worker.on("error", (err) =>
      console.error("[automata] world worker failed:", err.message),
    );
    worker.on("exit", () => storePort?.close());

    return {
      post: (message, transfer) => worker.postMessage(message, transfer),
      onMessage: (listener) => worker.on("message", listener),
      onExit: (listener) => worker.on("exit", listener),
      terminate: async () => {
        await worker.terminate();
      },
    };
  };
}
