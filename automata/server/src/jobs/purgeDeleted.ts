import { KeyedSerial, worldKey } from "../lobby/serial";
import type { Store } from "../store/Store";

// Deletes worlds for good once their grace period is over (#44, spec
// section 8.2): at the start and then once a day. A purge runs under the
// world's key, like the lobby's requests, so it cannot cross a RestoreWorld;
// a world that is still loaded waits for the next run, since its worker
// owns its writes (#175). Later stages delete the world's other collections
// (players, entities, …) here as well.

export const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface PurgeOptions {
  store: Store;
  serial: KeyedSerial;
  isLoaded: (worldId: string) => boolean;
  graceDays: number;
  now?: () => Date;
}

// one run; the ids of the worlds it deleted
export async function purgeDeleted(options: PurgeOptions): Promise<string[]> {
  const { store, serial, isLoaded, graceDays } = options;
  const now = options.now ?? (() => new Date());
  const cutoff = new Date(now().getTime() - graceDays * PURGE_INTERVAL_MS);

  const purged: string[] = [];
  for (const worldId of await store.deletedBefore(cutoff)) {
    await serial.run(worldKey(worldId), async () => {
      const world = await store.getWorld(worldId);
      // restored, or deleted again since, in the meantime
      if (world?.deletedAt == null || world.deletedAt >= cutoff) return;
      if (isLoaded(worldId)) return;
      await store.removeWorld(worldId);
      purged.push(worldId);
    });
  }
  return purged;
}

// runs purgeDeleted now and then every interval; returns the stop function
export function startPurgeJob(
  options: PurgeOptions,
  intervalMs: number = PURGE_INTERVAL_MS,
): () => void {
  const run = (): void => {
    purgeDeleted(options).then(
      (purged) => {
        if (purged.length > 0) {
          console.log(`[automata] purged ${purged.length} deleted world(s)`);
        }
      },
      (err: unknown) =>
        console.error(
          "[automata] purging deleted worlds failed:",
          err instanceof Error ? err.message : err,
        ),
    );
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
