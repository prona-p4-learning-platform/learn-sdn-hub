import { availableParallelism } from "node:os";
import { U16_MAX, U32_MAX, WORLD_RADII } from "@learn-sdn-hub/automata-core";

// The world server's environment (spec section 17).
export interface ServerConfig {
  internalToken: string; // AUTOMATA_INTERNAL_TOKEN, shared with the backend
  port: number; // AUTOMATA_PORT
  mongodbUrl: string | undefined; // MONGODB_URL; unset → in memory
  workers: number; // AUTOMATA_WORKERS
  idleUnloadMinutes: number; // AUTOMATA_IDLE_UNLOAD_MINUTES
  maxLoadedWorlds: number; // AUTOMATA_MAX_LOADED_WORLDS
  devCommands: boolean; // AUTOMATA_DEV_COMMANDS (#227), off by default
  limits: LobbyLimits;
}

// the lobby's caps (#23, #44, #87, #139)
export interface LobbyLimits {
  maxWorldsPerUser: number; // AUTOMATA_MAX_WORLDS_PER_USER
  maxWorldRadius: number; // AUTOMATA_MAX_WORLD_RADIUS, in metres
  maxPlayersPerWorld: number; // AUTOMATA_MAX_PLAYERS_PER_WORLD
  maxBuildingsPerWorld: number; // AUTOMATA_MAX_BUILDINGS_PER_WORLD
  deleteGraceDays: number; // AUTOMATA_DELETE_GRACE_DAYS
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

// 1 or true turns a flag on, 0 or false (or unset) leaves it off
function flag(env: Env, name: string): boolean {
  const raw = value(env, name);
  if (raw === undefined || raw === "0" || raw === "false") return false;
  if (raw === "1" || raw === "true") return true;
  throw new ConfigError(`${name} must be 1 or 0, got "${raw}"`);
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
    devCommands: flag(env, "AUTOMATA_DEV_COMMANDS"),
    limits: {
      maxWorldsPerUser: integer(
        env,
        "AUTOMATA_MAX_WORLDS_PER_USER",
        3,
        1,
        1000,
      ),
      // from the smallest to the largest world size (#95)
      maxWorldRadius: integer(
        env,
        "AUTOMATA_MAX_WORLD_RADIUS",
        WORLD_RADII[WORLD_RADII.length - 1],
        WORLD_RADII[0],
        WORLD_RADII[WORLD_RADII.length - 1],
      ),
      // the protocol carries player counts as u16
      maxPlayersPerWorld: integer(
        env,
        "AUTOMATA_MAX_PLAYERS_PER_WORLD",
        64,
        1,
        U16_MAX,
      ),
      maxBuildingsPerWorld: integer(
        env,
        "AUTOMATA_MAX_BUILDINGS_PER_WORLD",
        20_000,
        1,
        U32_MAX,
      ),
      deleteGraceDays: integer(env, "AUTOMATA_DELETE_GRACE_DAYS", 7, 0, 365),
    },
  };
}
