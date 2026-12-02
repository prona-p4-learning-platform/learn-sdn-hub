import type { MessagePort } from "node:worker_threads";

import type { ProfileRecord, Store, WorldChanges, WorldRecord } from "./Store";

// Without MongoDB, worlds live in the main thread's MemoryStore, which a
// worker thread cannot see. PortStore gives the worker a Store whose calls
// cross a MessagePort to serveStore in the main thread. The worker still
// decides every write of its loaded worlds (#175); the main thread only
// carries them out.

type Call =
  | { id: number; method: "getWorld"; worldId: string }
  | { id: number; method: "insertWorld"; world: WorldRecord }
  | {
      id: number;
      method: "updateWorld";
      worldId: string;
      changes: WorldChanges;
    }
  | { id: number; method: "getProfile"; userId: string }
  | { id: number; method: "putProfile"; profile: ProfileRecord };

// Omit applied to each member of a union
type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;
type CallWithoutId = WithoutId<Call>;

type Reply = { id: number; value: unknown } | { id: number; error: string };

function perform(store: Store, call: Call): Promise<unknown> {
  switch (call.method) {
    case "getWorld":
      return store.getWorld(call.worldId);
    case "insertWorld":
      return store.insertWorld(call.world);
    case "updateWorld":
      return store.updateWorld(call.worldId, call.changes);
    case "getProfile":
      return store.getProfile(call.userId);
    case "putProfile":
      return store.putProfile(call.profile);
  }
}

// main thread: answers the calls of one worker
export function serveStore(port: MessagePort, store: Store): void {
  port.on("message", (call: Call) => {
    perform(store, call).then(
      (value) => port.postMessage({ id: call.id, value } satisfies Reply),
      (err: unknown) =>
        port.postMessage({
          id: call.id,
          error: err instanceof Error ? err.message : String(err),
        } satisfies Reply),
    );
  });
}

// worker thread
export class PortStore implements Store {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();

  constructor(private readonly port: MessagePort) {
    port.on("message", (reply: Reply) => {
      const call = this.pending.get(reply.id);
      if (!call) return;
      this.pending.delete(reply.id);
      if ("error" in reply) call.reject(new Error(reply.error));
      else call.resolve(reply.value);
    });
  }

  private call(call: CallWithoutId): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.port.postMessage({ ...call, id });
    });
  }

  getWorld(worldId: string): Promise<WorldRecord | null> {
    return this.call({
      method: "getWorld",
      worldId,
    }) as Promise<WorldRecord | null>;
  }

  async insertWorld(world: WorldRecord): Promise<void> {
    await this.call({ method: "insertWorld", world });
  }

  async updateWorld(worldId: string, changes: WorldChanges): Promise<void> {
    await this.call({ method: "updateWorld", worldId, changes });
  }

  getProfile(userId: string): Promise<ProfileRecord | null> {
    return this.call({
      method: "getProfile",
      userId,
    }) as Promise<ProfileRecord | null>;
  }

  async putProfile(profile: ProfileRecord): Promise<void> {
    await this.call({ method: "putProfile", profile });
  }

  close(): Promise<void> {
    this.port.close();
    for (const { reject } of this.pending.values()) {
      reject(new Error("store closed"));
    }
    this.pending.clear();
    return Promise.resolve();
  }
}
