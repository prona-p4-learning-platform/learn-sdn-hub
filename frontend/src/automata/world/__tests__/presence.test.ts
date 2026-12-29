import {
  AUTOMATA_PROTOCOL_VERSION,
  type ItemId,
} from "@learn-sdn-hub/automata-core";
import { describe, expect, it } from "vitest";

import type { WorldMessage } from "../../net/GameConnection";
import {
  INTERPOLATION_DELAY_MS,
  Presence,
  YAW_STEPS,
  fromWireMetres,
  toWireMetres,
  yawFromWire,
  yawToWire,
} from "../presence";

const welcome: Extract<WorldMessage, { type: "Welcome" }> = {
  type: "Welcome",
  protocolVersion: AUTOMATA_PROTOCOL_VERSION,
  worldId: "w1",
  playerId: 1,
  tick: 0,
  settings: {
    seed: 1,
    worldSize: 1,
    relief: 1,
    biomeSize: 1,
    deposits: 1,
    surfaceResources: 1,
  },
  generatorVersion: 1,
  dayTimeMs: 0,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  teamId: 1,
  devCommands: false,
};

function states(
  ...entries: {
    playerId: number;
    x: number;
    yaw?: number;
    flags?: number;
    held?: ItemId;
  }[]
): WorldMessage {
  return {
    type: "PlayerStates",
    tick: 0,
    entries: entries.map(
      ({ playerId, x, yaw = 0, flags = 0, held = null }) => ({
        playerId,
        flags,
        x: toWireMetres(x),
        y: 0,
        z: 0,
        yaw,
        held,
      }),
    ),
  };
}

function joined(playerId: number, displayName: string): WorldMessage {
  return { type: "PlayerJoined", playerId, displayName };
}

describe("Presence", () => {
  it("skips the own player from Welcome (PlayerStates lists everyone)", () => {
    const presence = new Presence();
    presence.receive(welcome, 0);
    presence.receive(joined(1, "Me"), 0); // even if the server announced us
    presence.receive(joined(2, "Ada"), 0);
    presence.receive(states({ playerId: 1, x: 5 }, { playerId: 2, x: 3 }), 0);
    expect(presence.sample(1000)).toEqual([
      {
        playerId: 2,
        displayName: "Ada",
        flags: 0,
        held: null,
        x: 3,
        y: 0,
        z: 0,
        yaw: 0,
      },
    ]);
  });

  it("gives the latest state's flags and item in hand at once (#208, #256)", () => {
    const presence = new Presence();
    presence.receive(welcome, 0);
    presence.receive(joined(2, "Ada"), 0);
    presence.receive(states({ playerId: 2, x: 0 }), 0);
    presence.receive(
      states({ playerId: 2, x: 1, flags: 1, held: "stoneAxe" }),
      100,
    );
    expect(presence.sample(0)[0]).toMatchObject({ flags: 1, held: "stoneAxe" });
  });

  it("interpolates between the states around now minus the delay", () => {
    const presence = new Presence();
    presence.receive(welcome, 0);
    presence.receive(joined(2, "Ada"), 0);
    presence.receive(states({ playerId: 2, x: 0 }), 1000);
    presence.receive(states({ playerId: 2, x: 10 }), 1100);
    const [ada] = presence.sample(1050 + INTERPOLATION_DELAY_MS);
    expect(ada.x).toBeCloseTo(5);
  });

  it("holds the newest state instead of guessing ahead", () => {
    const presence = new Presence();
    presence.receive(welcome, 0);
    presence.receive(joined(2, "Ada"), 0);
    presence.receive(states({ playerId: 2, x: 0 }), 1000);
    presence.receive(states({ playerId: 2, x: 10 }), 1100);
    expect(presence.sample(5000)[0].x).toBe(10);
  });

  it("turns the short way across north", () => {
    const presence = new Presence();
    presence.receive(welcome, 0);
    presence.receive(joined(2, "Ada"), 0);
    presence.receive(states({ playerId: 2, x: 0, yaw: YAW_STEPS - 1000 }), 0);
    presence.receive(states({ playerId: 2, x: 0, yaw: 1000 }), 100);
    const { yaw } = presence.sample(50 + INTERPOLATION_DELAY_MS)[0];
    const heading = ((yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    expect(Math.min(heading, 2 * Math.PI - heading)).toBeLessThan(0.001);
  });

  it("forgets players that left and starts over on a new Welcome", () => {
    const presence = new Presence();
    presence.receive(welcome, 0);
    presence.receive(joined(2, "Ada"), 0);
    presence.receive(joined(3, "Bo"), 0);
    presence.receive(states({ playerId: 2, x: 1 }, { playerId: 3, x: 2 }), 0);
    presence.receive({ type: "PlayerLeft", playerId: 2 }, 0);
    expect(presence.sample(1000).map((p) => p.displayName)).toEqual(["Bo"]);

    presence.receive({ ...welcome, playerId: 9 }, 0);
    expect(presence.playerId).toBe(9);
    expect(presence.sample(1000)).toEqual([]);
  });

  it("names everyone in the world, near or far, as they come and go (Task 7)", () => {
    const presence = new Presence();
    presence.receive(welcome, 0);
    let changes = 0;
    presence.subscribe(() => changes++);
    presence.receive(joined(3, "Zoë"), 0);
    presence.receive(joined(2, "Ada"), 0);
    presence.receive(states({ playerId: 2, x: 1 }), 0);
    expect(presence.names()).toEqual([
      { playerId: 2, displayName: "Ada" },
      { playerId: 3, displayName: "Zoë" },
    ]);
    expect(changes).toBe(2); // not with their moves
    expect(presence.nameOf(3)).toBe("Zoë");
    expect(presence.nameOf(1)).toBeNull(); // the player's own
    presence.receive({ type: "PlayerLeft", playerId: 2 }, 0);
    expect(presence.names()).toHaveLength(1);
    expect(changes).toBe(3);
  });

  it("converts positions and headings to the wire and back", () => {
    expect(toWireMetres(1.5)).toBe(384);
    expect(fromWireMetres(-384)).toBe(-1.5);
    expect(yawToWire(Math.PI / 2)).toBe(16_384);
    expect(yawToWire(-Math.PI / 2)).toBe(49_152);
    expect(yawToWire(2 * Math.PI)).toBe(0);
    expect(yawFromWire(32_768)).toBeCloseTo(Math.PI);
  });

  it("stops drawing a player the server no longer lists (Stage 3 Task 2)", () => {
    const presence = new Presence();
    presence.receive(welcome, 0);
    presence.receive(joined(2, "Ada"), 0);
    presence.receive(joined(3, "Ben"), 0);
    presence.receive(states({ playerId: 2, x: 1 }, { playerId: 3, x: 2 }), 0);
    presence.receive(states({ playerId: 3, x: 2 }), 100);
    const later = 100 + INTERPOLATION_DELAY_MS;
    expect(presence.sample(later).map((p) => p.playerId)).toEqual([3]);
    presence.receive(states({ playerId: 2, x: 5 }, { playerId: 3, x: 2 }), 200);
    expect(
      presence.sample(200 + INTERPOLATION_DELAY_MS).map((p) => p.playerId),
    ).toEqual([2, 3]);
  });
});
