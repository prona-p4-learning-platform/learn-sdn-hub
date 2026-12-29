import { describe, expect, it } from "vitest";

import { PingState } from "../pings";

// the team's pings (Stage 3 Task 9, #107, #252)

const names: Record<number, string> = { 2: "Bob", 3: "Carol" };
const state = () => new PingState((playerId) => names[playerId] ?? null);
const ping = (playerId: number, x = 256) =>
  ({ type: "Ping", playerId, x, y: -512, z: 1024 }) as const;

describe("PingState", () => {
  it("shows a ping for 10 s, in metres, with the sender's name", () => {
    const pings = state();
    pings.receive(ping(2), 1000);
    expect(pings.at(1000)).toEqual([
      { playerId: 2, name: "Bob", x: 1, y: -2, z: 4, until: 11_000 },
    ]);
    expect(pings.at(10_999)).toHaveLength(1);
    expect(pings.at(11_000)).toEqual([]);
  });

  it("has no name for the player's own", () => {
    const pings = state();
    pings.receive(ping(1), 0);
    expect(pings.at(0)[0].name).toBeNull();
  });

  it("shows only the newest of each player", () => {
    const pings = state();
    pings.receive(ping(2), 0);
    pings.receive(ping(3), 1000);
    pings.receive(ping(2, 512), 2000);
    expect(pings.at(2000).map(({ playerId, x }) => [playerId, x])).toEqual([
      [3, 1],
      [2, 2],
    ]);
  });
});
