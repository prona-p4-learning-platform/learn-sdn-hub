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
import type {
  EntityRecord,
  PlayerRecord,
  Store,
  TeamProgressRecord,
  TeamRecord,
  WorldChanges,
  WorldObjectRecord,
} from "../store/Store";
import type { PlayerInfo } from "./messages";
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
// client, or the port to the main thread's MemoryStore, and the
// development flag
export interface WorldWorkerData {
  automataWorldWorker: true;
  mongodbUrl?: string;
  storePort?: MessagePort;
  devCommands?: boolean;
}

export interface WorldWorkerOptions {
  devCommands?: boolean; // AUTOMATA_DEV_COMMANDS (#227)
}

export class WorldWorker {
  private readonly runtimes = new Map<string, WorldRuntime>();
  // joins waiting for the player's record, by session id; a leave before
  // the record arrives cancels the join
  private readonly joining = new Map<number, string>();
  // the last write of each record, by world and player or team, so a
  // quick re-entry reads what the last leave wrote
  private readonly writes = new Map<string, Promise<void>>();

  constructor(
    private readonly output: WorkerOutput,
    private readonly store: Store,
    private readonly options: WorldWorkerOptions = {},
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
        void this.join(message.worldId, message.sessionId, message.player);
        break;
      case "leave":
        this.leave(message.worldId, message.sessionId);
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

  // waits for every record write started so far (for tests and shutdown)
  async settled(): Promise<void> {
    await Promise.all(this.writes.values());
  }

  private post(message: FromWorker, transfer?: ArrayBuffer[]): void {
    this.output.postMessage(message, transfer);
  }

  // the player starts where they left (#204); without a record, or if it
  // cannot be read, at the spawn
  private async join(
    worldId: string,
    sessionId: number,
    player: PlayerInfo,
  ): Promise<void> {
    if (!this.runtimes.has(worldId)) return;
    this.joining.set(sessionId, worldId);
    let stored: PlayerRecord | null = null;
    try {
      await this.writes.get(playerKey(worldId, player.userId));
      stored = await this.store.getPlayer(worldId, player.userId);
    } catch (err) {
      console.error(
        `[automata] world ${worldId}: reading a player failed:`,
        err instanceof Error ? err.message : err,
      );
    }
    if (this.joining.get(sessionId) !== worldId) return; // left meanwhile
    this.joining.delete(sessionId);
    this.runtimes.get(worldId)?.join(sessionId, player, stored);
  }

  private leave(worldId: string, sessionId: number): void {
    if (this.joining.get(sessionId) === worldId) {
      this.joining.delete(sessionId);
      return;
    }
    const record = this.runtimes.get(worldId)?.leave(sessionId);
    if (record) this.savePlayer(record);
  }

  private savePlayer(record: PlayerRecord): void {
    this.chain(
      playerKey(record.worldId, record.userId),
      record.worldId,
      "a player",
      () => this.store.putPlayer(record),
    );
  }

  private saveTeam(team: TeamRecord): void {
    this.chain(
      `${team.worldId}\nteam\n${team.teamId}`,
      team.worldId,
      "a team",
      () => this.store.putTeam(team),
    );
  }

  private saveProgress(progress: TeamProgressRecord): void {
    this.chain(
      `${progress.worldId}\nprogress\n${progress.teamId}`,
      progress.worldId,
      "a team's progress",
      () => this.store.putTeamProgress(progress),
    );
  }

  private saveEntity(entity: EntityRecord): void {
    this.chain(
      `${entity.worldId}\nentity\n${entity.entityId}`,
      entity.worldId,
      "an entity",
      () => this.store.putEntity(entity),
    );
  }

  private deleteEntity(worldId: string, entityId: number): void {
    this.chain(`${worldId}\nentity\n${entityId}`, worldId, "an entity", () =>
      this.store.removeEntity(worldId, entityId),
    );
  }

  private saveWorldObject(object: WorldObjectRecord): void {
    this.chain(
      `${object.worldId}\nobject\n${object.objectId}`,
      object.worldId,
      "an object",
      () => this.store.putWorldObject(object),
    );
  }

  // chained per record, so writes land in order
  private chain(
    key: string,
    worldId: string,
    what: string,
    put: () => Promise<void>,
  ): void {
    const earlier = this.writes.get(key) ?? Promise.resolve();
    const write = earlier
      .then(put)
      .catch((err: unknown) =>
        console.error(
          `[automata] world ${worldId}: saving ${what} failed:`,
          err instanceof Error ? err.message : err,
        ),
      )
      .finally(() => {
        if (this.writes.get(key) === write) this.writes.delete(key);
      });
    this.writes.set(key, write);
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
      const [teams, progress, entities, worldObjects] = await Promise.all([
        this.store.teamsOfWorld(worldId),
        this.store.progressOfWorld(worldId),
        this.store.entitiesOfWorld(worldId),
        this.store.worldObjectsOfWorld(worldId),
      ]);
      // generates the world's plan and spawn; throws for a generator
      // version this server does not know (B5)
      runtime = new WorldRuntime(
        record,
        (sessionIds, frame) =>
          this.post(
            { op: "send", worldId, sessionIds, frame },
            [frame.buffer], // encodeMessage's own buffer, not shared
          ),
        Date.now,
        // a changed record of a player still in the world: every 30 s, and
        // within 2 s of an inventory change (the batch)
        (player) => this.savePlayer(player),
        {
          devCommands: this.options.devCommands ?? false,
          teams,
          progress,
          saveTeam: (team) => this.saveTeam(team),
          saveProgress: (entry) => this.saveProgress(entry),
          entities,
          worldObjects,
          saveEntity: (entity) => this.saveEntity(entity),
          deleteEntity: (id, entityId) => this.deleteEntity(id, entityId),
          saveWorldObject: (object) => this.saveWorldObject(object),
        },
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
      for (const [sessionId, joiningWorld] of this.joining) {
        if (joiningWorld === worldId) this.joining.delete(sessionId);
      }

      runtime.flush(); // the batch: teams, progress, inventories, entities
      for (const record of runtime.playerRecords()) this.savePlayer(record);
      await Promise.all(
        [...this.writes.entries()]
          .filter(([key]) => key.startsWith(`${worldId}\n`))
          .map(([, write]) => write),
      );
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
  // (#175) and the running world applies at once (Stage 3 Task 4: its
  // owner and building limits; Task 7: bans and cleared buildings; Task 8:
  // items on death; Task 9: mutes and the world chat)
  private async update(
    worldId: string,
    updateId: number,
    changes: WorldChanges,
  ): Promise<void> {
    this.runtimes.get(worldId)?.updateWorld(changes);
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

  // in-world frames arrive undecoded: a client's Move, SubscribeRegions
  // or in-world control (ReturnToSpawn, the map markers, Inventory,
  // Build, Container, Gather, Craft, Team, Chat, Player); anything else breaks
  // the protocol
  private frame(worldId: string, sessionId: number, frame: Uint8Array): void {
    const runtime = this.runtimes.get(worldId);
    if (!runtime) return;

    try {
      const message = decodeMessage(frame);
      if (!isClientMessage(message)) {
        throw new ProtocolError(`${message.type} comes from the server`);
      }
      if (message.type === "Move") runtime.move(sessionId, message);
      else if (message.type === "ReturnToSpawn") {
        runtime.returnToSpawn(sessionId, message);
      } else if (message.type === "AddMapMarker") {
        runtime.addMarker(sessionId, message);
      } else if (message.type === "RemoveMapMarker") {
        runtime.removeMarker(sessionId, message);
      } else if (message.type === "Inventory") {
        runtime.inventory(sessionId, message);
      } else if (message.type === "SubscribeRegions") {
        runtime.subscribe(sessionId, message);
      } else if (message.type === "Build") {
        runtime.build(sessionId, message);
      } else if (message.type === "Container") {
        runtime.container(sessionId, message);
      } else if (message.type === "Gather") {
        runtime.gather(sessionId, message);
      } else if (message.type === "Craft") {
        runtime.craft(sessionId, message);
      } else if (message.type === "Team") {
        runtime.team(sessionId, message);
      } else if (message.type === "Chat") {
        runtime.chat(sessionId, message);
      } else if (message.type === "Player") {
        runtime.playerAction(sessionId, message);
      } else {
        throw new ProtocolError(
          `${message.type} is no in-world client message`,
        );
      }
    } catch (err) {
      if (!(err instanceof ProtocolError)) throw err;
      this.post({ op: "malformed", worldId, sessionId });
    }
  }
}

// ids never contain a line break (isId, user fields)
function playerKey(worldId: string, userId: string): string {
  return `${worldId}\n${userId}`;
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
  const { mongodbUrl, storePort, devCommands } = workerData;
  let store: Store;
  if (mongodbUrl !== undefined)
    store = new MongoStore(new MongoClient(mongodbUrl));
  else if (storePort !== undefined) store = new PortStore(storePort);
  else throw new Error("world worker started without a store");

  const worker = new WorldWorker(port, store, { devCommands });
  port.on("message", (message: ToWorker) => worker.handle(message));
}
