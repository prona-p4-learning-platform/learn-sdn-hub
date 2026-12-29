// The team's pings (Stage 3 Task 9, #107, #252): shown for 10 s in the world,
// on the map and on the minimap, the newest of each player. The renderer and
// the map ask for them when they draw. Times are the receiver's clock
// (performance.now).

import { PING_SHOWN_MS, type Ping } from "@learn-sdn-hub/automata-core";

import { fromWireMetres } from "./presence";

export interface ShownPing {
  playerId: number;
  name: string | null; // null: the player's own
  x: number; // metres
  y: number;
  z: number;
  until: number;
}

export class PingState {
  private shown: ShownPing[] = [];

  // nameOf: the display name of another player in the world
  constructor(private readonly nameOf: (playerId: number) => string | null) {}

  receive({ playerId, x, y, z }: Ping, now: number): void {
    this.shown = [
      ...this.at(now).filter((ping) => ping.playerId !== playerId),
      {
        playerId,
        name: this.nameOf(playerId),
        x: fromWireMetres(x),
        y: fromWireMetres(y),
        z: fromWireMetres(z),
        until: now + PING_SHOWN_MS,
      },
    ];
  }

  at(now: number): ShownPing[] {
    return this.shown.filter(({ until }) => until > now);
  }
}
