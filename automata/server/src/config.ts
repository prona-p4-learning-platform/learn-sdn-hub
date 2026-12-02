import { availableParallelism } from "node:os";

// The world server's environment (spec section 17). Stage 1 Task 6 adds the
// lobby's limits.
export interface ServerConfig {
  internalToken: string; // AUTOMATA_INTERNAL_TOKEN, shared with the backend
  port: number; // AUTOMATA_PORT
  mongodbUrl: string | undefined; // MONGODB_URL; unset → in memory
  workers: number; // AUTOMATA_WORKERS
  idleUnloadMinutes: number; // AUTOMATA_IDLE_UNLOAD_MINUTES
  maxLoadedWorlds: number; // AUTOMATA_MAX_LOADED_WORLDS
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

type Env = Readonly<Record<string, string | undefined>>;

function value(env: Env, name: string): string | undefined {
  const raw = env[name]?.trim();
  return raw ? raw : undefined;
}

function integer(
  env: Env,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = value(env, name);
  if (raw === undefined) return fallback;

  const parsed = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!(parsed >= min && parsed <= max)) {
    throw new ConfigError(
      `${name} must be a whole number from ${min} to ${max}, got "${raw}"`,
    );
  }
  return parsed;
}

// fails fast: main exits before it listens if anything is wrong; messages
// name the variable, never the token's value
export function loadConfig(
  env: Env = process.env,
  cpus: number = availableParallelism(),
): ServerConfig {
  const internalToken = value(env, "AUTOMATA_INTERNAL_TOKEN");
  if (internalToken === undefined) {
    throw new ConfigError(
      "AUTOMATA_INTERNAL_TOKEN is not set; set it to the secret the backend uses",
    );
  }

  return {
    internalToken,
    port: integer(env, "AUTOMATA_PORT", 3002, 1, 65535),
    mongodbUrl: value(env, "MONGODB_URL"),
    workers: integer(env, "AUTOMATA_WORKERS", Math.max(1, cpus - 1), 1, 1024),
    idleUnloadMinutes: integer(
      env,
      "AUTOMATA_IDLE_UNLOAD_MINUTES",
      10,
      1,
      7 * 24 * 60,
    ),
    maxLoadedWorlds: integer(env, "AUTOMATA_MAX_LOADED_WORLDS", 50, 1, 100_000),
  };
}
