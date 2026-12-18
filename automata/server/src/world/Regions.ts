import {
  REGION_SIZE,
  type RegionCoords,
  SUBSCRIPTION_DISTANCE,
  regionCoords,
  regionKey,
  regionWithin,
} from "@learn-sdn-hub/automata-core";

// Region subscriptions of a loaded world (Stage 3 Task 2): which regions
// each session wants (SubscribeRegions), which of them already had their
// snapshot and get changes ("live"), and which wait for it, nearest first.
// Snapshots go out paced, SNAPSHOT_BYTES_PER_TICK per session and tick, so
// a client entering a busy area never fills the proxy's buffer (1 MiB);
// a snapshot is built when it is sent, so changes before it need not be.

// how far beyond SUBSCRIPTION_DISTANCE a region may lie from the server's
// idea of the player's position: the client keeps regions a region longer
// than it asks for them, and its position runs ahead of the server's
export const SUBSCRIPTION_SLACK = 128; // metres
export const SNAPSHOT_BYTES_PER_TICK = 32 * 1024; // _starting value_

interface Subscriber {
  wanted: Set<number>;
  queue: number[]; // wanted, snapshot not yet sent; nearest first
  live: Set<number>; // wanted, snapshot sent
}

export class Regions {
  private readonly sessions = new Map<number, Subscriber>();
  private readonly listeners = new Map<number, Set<number>>(); // by region

  // replaces a session's regions with those given that lie within reach
  // of (x, z), metres; regions new to it wait for their snapshot
  subscribe(
    sessionId: number,
    regions: readonly RegionCoords[],
    x: number,
    z: number,
  ): void {
    let subscriber = this.sessions.get(sessionId);
    if (subscriber === undefined) {
      subscriber = { wanted: new Set(), queue: [], live: new Set() };
      this.sessions.set(sessionId, subscriber);
    }
    const reach = SUBSCRIPTION_DISTANCE + SUBSCRIPTION_SLACK;
    const wanted = new Set<number>();
    for (const { rx, rz } of regions) {
      if (regionWithin(rx, rz, x, z, reach)) wanted.add(regionKey(rx, rz));
    }
    for (const key of subscriber.wanted) {
      if (wanted.has(key)) continue;
      if (subscriber.live.delete(key)) this.unlisten(key, sessionId);
    }
    const queued = new Set(subscriber.queue.filter((key) => wanted.has(key)));
    for (const key of wanted) {
      if (!subscriber.wanted.has(key)) queued.add(key);
    }
    subscriber.wanted = wanted;
    subscriber.queue = [...queued].sort(
      (a, b) => distance(a, x, z) - distance(b, x, z) || a - b,
    );
  }

  // the session left the world
  drop(sessionId: number): void {
    const subscriber = this.sessions.get(sessionId);
    if (subscriber === undefined) return;
    for (const key of subscriber.live) this.unlisten(key, sessionId);
    this.sessions.delete(sessionId);
  }

  // sends queued snapshots of a session, nearest first: the first always,
  // more while the bytes sent stay under the budget; send returns the
  // bytes it sent. Each region sent turns live.
  drain(
    sessionId: number,
    send: (key: number) => number,
    budget = SNAPSHOT_BYTES_PER_TICK,
  ): void {
    const subscriber = this.sessions.get(sessionId);
    if (subscriber === undefined) return;
    let used = 0;
    while (subscriber.queue.length > 0 && used < budget) {
      const key = subscriber.queue.shift() as number;
      used += send(key);
      subscriber.live.add(key);
      let sessions = this.listeners.get(key);
      if (sessions === undefined) {
        sessions = new Set();
        this.listeners.set(key, sessions);
      }
      sessions.add(sessionId);
    }
  }

  // the sessions that get a region's changes: those it is live for
  listenersOf(key: number): number[] {
    return [...(this.listeners.get(key) ?? [])];
  }

  // does the session want the region (snapshot sent or not)?
  wants(sessionId: number, key: number): boolean {
    return this.sessions.get(sessionId)?.wanted.has(key) ?? false;
  }

  // queued snapshots of a session (tests and numbers)
  queued(sessionId: number): number {
    return this.sessions.get(sessionId)?.queue.length ?? 0;
  }

  private unlisten(key: number, sessionId: number): void {
    const sessions = this.listeners.get(key);
    sessions?.delete(sessionId);
    if (sessions?.size === 0) this.listeners.delete(key);
  }
}

// from (x, z) to a region's centre, squared metres
function distance(key: number, x: number, z: number): number {
  const [rx, rz] = regionCoords(key);
  const dx = (rx + 0.5) * REGION_SIZE - x;
  const dz = (rz + 0.5) * REGION_SIZE - z;
  return dx * dx + dz * dz;
}
