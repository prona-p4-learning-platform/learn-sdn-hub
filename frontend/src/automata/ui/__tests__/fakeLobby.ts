import {
  type WorldDetails,
  type WorldSummary,
  DEFAULT_BUILDING_LIMITS,
  DEFAULT_USER_SETTINGS,
} from "@learn-sdn-hub/automata-core";
import { type Mock, vi } from "vitest";

import type { LobbyClient } from "../../net/lobby";

export type FakeLobby = { [K in keyof LobbyClient]: Mock<LobbyClient[K]> };

// every request answers ok (lists: empty) unless the test says otherwise
export function fakeLobby(): FakeLobby {
  const ok = () => vi.fn().mockResolvedValue({ code: "ok" });
  return {
    listWorlds: vi.fn().mockResolvedValue({ code: "ok", worlds: [] }),
    createWorld: vi.fn().mockResolvedValue({
      code: "ok",
      data: { worldId: "new-world" },
    }),
    joinWithCode: vi.fn().mockResolvedValue({
      code: "ok",
      data: { worldId: "joined-world" },
    }),
    getWorld: vi.fn().mockResolvedValue({ code: "ok", data: details() }),
    updateWorldSettings: ok(),
    createInvite: vi.fn().mockResolvedValue({
      code: "ok",
      data: { code: "K7QF-2M9X-HT4PA", expiresAt: Date.UTC(2027, 0, 1) },
    }),
    revokeInvite: ok(),
    listInvites: vi.fn().mockResolvedValue({
      code: "ok",
      data: { invites: [] },
    }),
    listMembers: vi.fn().mockResolvedValue({
      code: "ok",
      data: { members: [], total: 0 },
    }),
    setWorldRole: ok(),
    kick: ok(),
    ban: ok(),
    unban: ok(),
    removeBuildings: ok(),
    mute: ok(),
    unmute: ok(),
    transferOwnership: ok(),
    deleteWorld: ok(),
    restoreWorld: ok(),
    quitWorld: ok(),
    setDisplayName: ok(),
    getProfile: vi.fn().mockResolvedValue({
      code: "ok",
      data: {
        settings: {
          ...DEFAULT_USER_SETTINGS,
          keys: { ...DEFAULT_USER_SETTINGS.keys },
        },
      },
    }),
    saveSettings: ok(),
  };
}

export function summary(overrides: Partial<WorldSummary> = {}): WorldSummary {
  return {
    worldId: "w1",
    name: "Ölmühle",
    playerCount: 3,
    maxPlayers: 32,
    preset: "standard",
    ...overrides,
  };
}

export function details(overrides: Partial<WorldDetails> = {}): WorldDetails {
  return {
    worldId: "w1",
    name: "Ölmühle",
    visibility: "private",
    preset: "standard",
    settings: {
      seed: 42,
      worldSize: 1,
      relief: 1,
      biomeSize: 1,
      deposits: 1,
      surfaceResources: 1,
    },
    generatorVersion: 1,
    maxPlayers: 32,
    buildingLimits: { ...DEFAULT_BUILDING_LIMITS },
    itemsOnDeath: "deathCrate",
    worldChat: true,
    playerCount: 0,
    role: "owner",
    memberId: "m-owner",
    ...overrides,
  };
}
