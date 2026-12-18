import { AUTOMATA_PROTOCOL_VERSION } from "@learn-sdn-hub/automata-core";

import { ConfigError, type ServerConfig, loadConfig } from "./config";
import { Host } from "./Host";
import { createInternalServer } from "./http";
import { startPurgeJob } from "./jobs/purgeDeleted";
import { KeyedSerial } from "./lobby/serial";
import { WorkerPool, threadSpawner } from "./WorkerPool";
import { MemoryStore } from "./store/MemoryStore";
import { MongoStore } from "./store/MongoStore";
import type { Store } from "./store/Store";

// The Automata world server (spec section 8): the internal endpoint the
// backend's game proxy connects to, the lobby, and the world workers.

function readConfig(): ServerConfig {
  try {
    return loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`[automata] ${err.message}`);
      process.exit(1);
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const config = readConfig();

  let store: Store;
  if (config.mongodbUrl !== undefined) {
    store = await MongoStore.connect(config.mongodbUrl);
  } else {
    console.warn(
      "[automata] MONGODB_URL is not set: worlds are kept in memory and lost on restart",
    );
    store = new MemoryStore();
  }

  const pool = new WorkerPool({
    size: config.workers,
    idleUnloadMs: config.idleUnloadMinutes * 60_000,
    maxLoadedWorlds: config.maxLoadedWorlds,
    spawn: threadSpawner(
      config.mongodbUrl !== undefined
        ? { mongodbUrl: config.mongodbUrl }
        : { store },
      config.devCommands,
    ),
  });
  if (config.devCommands) {
    console.warn(
      "[automata] AUTOMATA_DEV_COMMANDS is set: platform admins can give themselves items and place buildings directly; never in production",
    );
  }
  const serial = new KeyedSerial(); // one key per world, for lobby and purge
  const host = new Host({
    internalToken: config.internalToken,
    store,
    pool,
    limits: config.limits,
    serial,
  });
  const stopPurge = startPurgeJob({
    store,
    serial,
    isLoaded: (worldId) => pool.isLoaded(worldId),
    graceDays: config.limits.deleteGraceDays,
  });
  const server = createInternalServer({
    internalToken: config.internalToken,
    onSession: (socket) => host.accept(socket),
  });

  let stopping = false;
  const stop = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    console.log(`[automata] ${signal}: saving loaded worlds and stopping`);
    stopPurge();
    server.close();
    host.closeAll();
    pool
      .close()
      .then(() => store.close())
      .then(
        () => process.exit(0),
        (err: unknown) => {
          console.error(
            "[automata] stopping failed:",
            err instanceof Error ? err.message : err,
          );
          process.exit(1);
        },
      );
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  server.listen(config.port, () =>
    console.log(
      `[automata] world server on port ${config.port}: protocol ${AUTOMATA_PROTOCOL_VERSION}, ` +
        `up to ${config.workers} worker(s), ${config.mongodbUrl !== undefined ? "MongoDB" : "in-memory"} store`,
    ),
  );
}

main().catch((err: unknown) => {
  console.error(
    "[automata] failed to start:",
    err instanceof Error ? err.message : err,
  );
  process.exit(1);
});
