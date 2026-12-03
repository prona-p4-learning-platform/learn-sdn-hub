// Messages between the main thread (WorkerPool) and a world worker over the
// worker's MessagePort (spec section 8.1). The main thread decides when a
// world loads and unloads; the worker runs and writes the loaded worlds
// (#175), including the lobby's changes of a loaded world's metadata
// (update/updated). Frames are protocol frames, passed as transferred bytes.

import type { WorldChanges } from "../store/Store";

export interface PlayerInfo {
  userId: string; // platform user id (#179); never sent to other players
  displayName: string;
  platformAdmin: boolean; // may fly (#212)
}

export type LoadOutcome = "ok" | "world.notFound" | "server.unavailable";

export type ToWorker =
  | { op: "load"; worldId: string }
  | { op: "unload"; worldId: string }
  | { op: "join"; worldId: string; sessionId: number; player: PlayerInfo }
  | { op: "leave"; worldId: string; sessionId: number }
  | { op: "frame"; worldId: string; sessionId: number; frame: Uint8Array }
  | {
      op: "update";
      worldId: string;
      updateId: number;
      changes: WorldChanges;
    };

export type FromWorker =
  | { op: "loaded"; worldId: string; outcome: LoadOutcome }
  | { op: "unloaded"; worldId: string }
  | {
      op: "send";
      worldId: string;
      sessionIds: number[];
      frame: Uint8Array;
    }
  | { op: "malformed"; worldId: string; sessionId: number }
  | { op: "updated"; worldId: string; updateId: number; ok: boolean };
