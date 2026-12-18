import type { MessagePort } from "node:worker_threads";

import type {
  EntityRecord,
  PlayerRecord,
  ProfileChanges,
  ProfileRecord,
  Store,
  TeamProgressRecord,
  TeamRecord,
  WorldChanges,
  WorldObjectRecord,
  WorldRecord,
} from "./Store";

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
  | { id: number; method: "removeWorld"; worldId: string }
  | { id: number; method: "worldsOfMember"; userId: string }
  | { id: number; method: "publicWorlds" }
  | { id: number; method: "worldByInvite"; code: string }
  | { id: number; method: "deletedBefore"; cutoff: Date }
  | { id: number; method: "getProfile"; userId: string }
  | { id: number; method: "getProfiles"; userIds: readonly string[] }
  | { id: number; method: "putProfile"; profile: ProfileRecord }
  | {
      id: number;
      method: "updateProfile";
      userId: string;
      changes: ProfileChanges;
    }
  | { id: number; method: "getPlayer"; worldId: string; userId: string }
  | { id: number; method: "putPlayer"; player: PlayerRecord }
  | { id: number; method: "teamsOfWorld"; worldId: string }
  | { id: number; method: "putTeam"; team: TeamRecord }
  | { id: number; method: "progressOfWorld"; worldId: string }
  | { id: number; method: "putTeamProgress"; progress: TeamProgressRecord }
  | { id: number; method: "entitiesOfWorld"; worldId: string }
  | { id: number; method: "putEntity"; entity: EntityRecord }
  | { id: number; method: "removeEntity"; worldId: string; entityId: number }
  | { id: number; method: "worldObjectsOfWorld"; worldId: string }
  | { id: number; method: "putWorldObject"; object: WorldObjectRecord }
  | {
      id: number;
      method: "removeWorldObject";
      worldId: string;
      objectId: string;
    };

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
    case "removeWorld":
      return store.removeWorld(call.worldId);
    case "worldsOfMember":
      return store.worldsOfMember(call.userId);
    case "publicWorlds":
      return store.publicWorlds();
    case "worldByInvite":
      return store.worldByInvite(call.code);
    case "deletedBefore":
      return store.deletedBefore(call.cutoff);
    case "getProfile":
      return store.getProfile(call.userId);
    case "getProfiles":
      return store.getProfiles(call.userIds);
    case "putProfile":
      return store.putProfile(call.profile);
    case "updateProfile":
      return store.updateProfile(call.userId, call.changes);
    case "getPlayer":
      return store.getPlayer(call.worldId, call.userId);
    case "putPlayer":
      return store.putPlayer(call.player);
    case "teamsOfWorld":
      return store.teamsOfWorld(call.worldId);
    case "putTeam":
      return store.putTeam(call.team);
    case "progressOfWorld":
      return store.progressOfWorld(call.worldId);
    case "putTeamProgress":
      return store.putTeamProgress(call.progress);
    case "entitiesOfWorld":
      return store.entitiesOfWorld(call.worldId);
    case "putEntity":
      return store.putEntity(call.entity);
    case "removeEntity":
      return store.removeEntity(call.worldId, call.entityId);
    case "worldObjectsOfWorld":
      return store.worldObjectsOfWorld(call.worldId);
    case "putWorldObject":
      return store.putWorldObject(call.object);
    case "removeWorldObject":
      return store.removeWorldObject(call.worldId, call.objectId);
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

  async removeWorld(worldId: string): Promise<void> {
    await this.call({ method: "removeWorld", worldId });
  }

  worldsOfMember(userId: string): Promise<WorldRecord[]> {
    return this.call({ method: "worldsOfMember", userId }) as Promise<
      WorldRecord[]
    >;
  }

  publicWorlds(): Promise<WorldRecord[]> {
    return this.call({ method: "publicWorlds" }) as Promise<WorldRecord[]>;
  }

  worldByInvite(code: string): Promise<WorldRecord | null> {
    return this.call({
      method: "worldByInvite",
      code,
    }) as Promise<WorldRecord | null>;
  }

  deletedBefore(cutoff: Date): Promise<string[]> {
    return this.call({ method: "deletedBefore", cutoff }) as Promise<string[]>;
  }

  getProfile(userId: string): Promise<ProfileRecord | null> {
    return this.call({
      method: "getProfile",
      userId,
    }) as Promise<ProfileRecord | null>;
  }

  getProfiles(userIds: readonly string[]): Promise<ProfileRecord[]> {
    return this.call({ method: "getProfiles", userIds }) as Promise<
      ProfileRecord[]
    >;
  }

  async putProfile(profile: ProfileRecord): Promise<void> {
    await this.call({ method: "putProfile", profile });
  }

  async updateProfile(userId: string, changes: ProfileChanges): Promise<void> {
    await this.call({ method: "updateProfile", userId, changes });
  }

  getPlayer(worldId: string, userId: string): Promise<PlayerRecord | null> {
    return this.call({
      method: "getPlayer",
      worldId,
      userId,
    }) as Promise<PlayerRecord | null>;
  }

  async putPlayer(player: PlayerRecord): Promise<void> {
    await this.call({ method: "putPlayer", player });
  }

  teamsOfWorld(worldId: string): Promise<TeamRecord[]> {
    return this.call({ method: "teamsOfWorld", worldId }) as Promise<
      TeamRecord[]
    >;
  }

  async putTeam(team: TeamRecord): Promise<void> {
    await this.call({ method: "putTeam", team });
  }

  progressOfWorld(worldId: string): Promise<TeamProgressRecord[]> {
    return this.call({ method: "progressOfWorld", worldId }) as Promise<
      TeamProgressRecord[]
    >;
  }

  async putTeamProgress(progress: TeamProgressRecord): Promise<void> {
    await this.call({ method: "putTeamProgress", progress });
  }

  entitiesOfWorld(worldId: string): Promise<EntityRecord[]> {
    return this.call({ method: "entitiesOfWorld", worldId }) as Promise<
      EntityRecord[]
    >;
  }

  async putEntity(entity: EntityRecord): Promise<void> {
    await this.call({ method: "putEntity", entity });
  }

  async removeEntity(worldId: string, entityId: number): Promise<void> {
    await this.call({ method: "removeEntity", worldId, entityId });
  }

  worldObjectsOfWorld(worldId: string): Promise<WorldObjectRecord[]> {
    return this.call({ method: "worldObjectsOfWorld", worldId }) as Promise<
      WorldObjectRecord[]
    >;
  }

  async putWorldObject(object: WorldObjectRecord): Promise<void> {
    await this.call({ method: "putWorldObject", object });
  }

  async removeWorldObject(worldId: string, objectId: string): Promise<void> {
    await this.call({ method: "removeWorldObject", worldId, objectId });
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
