// The player's own health (Stage 3 Task 8, #143-#147): what the server last
// sent (Health), with the time left until they are back at the spawn run on
// locally from when it arrived, and the cues for the hurt and heal sounds,
// which nothing plays until the sounds exist (#147).

import type { Health } from "@learn-sdn-hub/automata-core";

export type SoundCue = "hurt" | "heal";

// a hazard zone costs a whole HP every 200 ms: one sound a second
const HURT_EVERY_MS = 1000;

const UNHURT: Health = {
  type: "Health",
  health: 100,
  zone: null,
  suit: "none",
  cause: null,
  dead: null,
};

export class HealthState {
  private current: Health = UNHURT;
  private receivedAt = 0;
  private hurtAt = -Infinity; // the last hurt cue
  // grows with every change, for React
  version = 0;
  private readonly listeners = new Set<() => void>();
  private readonly cueListeners = new Set<(cue: SoundCue) => void>();

  get view(): Health {
    return this.current;
  }

  get dead(): boolean {
    return this.current.dead !== null;
  }

  // the milliseconds until the player is back, or null while alive; now:
  // performance.now()
  respawnIn(now: number): number | null {
    const { dead } = this.current;
    if (dead === null) return null;
    return Math.max(0, dead.respawnMs - (now - this.receivedAt));
  }

  // now: performance.now() when it arrived
  receive(message: Health, now: number): void {
    this.current = message;
    this.receivedAt = now;
    this.version++;
    for (const listener of this.listeners) listener();
    if (message.cause === "heal") this.cue("heal");
    else if (message.cause !== null && now - this.hurtAt >= HURT_EVERY_MS) {
      this.hurtAt = now;
      this.cue("hurt");
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // for the sounds: called when the player is hurt or healed
  onCue(listener: (cue: SoundCue) => void): () => void {
    this.cueListeners.add(listener);
    return () => this.cueListeners.delete(listener);
  }

  private cue(cue: SoundCue): void {
    for (const listener of this.cueListeners) listener(cue);
  }
}
