import {
  DEFAULT_BUILDING_LIMITS,
  GENERATOR_VERSION,
  type WorldRole,
} from "@learn-sdn-hub/automata-core";

import type { MemberRecord, WorldRecord } from "../src/store/Store";

// world records for tests; shared by unit and integration tests

export const CREATED_AT = new Date("2026-12-01T09:00:00Z");

export function member(
  userId: string,
  role: WorldRole = "player",
  joinedAt: Date = CREATED_AT,
): MemberRecord {
  return {
    memberId: `m-${userId}`,
    userId,
    role,
    joinedAt,
    appointedAt: role === "admin" ? joinedAt : null,
  };
}

// a world owned by ownerId (a member with role owner), with the defaults of
// a new world; overrides replace whole fields
export function worldRecord(
  worldId: string,
  ownerId: string,
  overrides: Partial<WorldRecord> = {},
): WorldRecord {
  return {
    worldId,
    name: `World ${worldId}`,
    ownerId,
    visibility: "private",
    createdAt: CREATED_AT,
    lastActiveAt: CREATED_AT,
    settings: {
      seed: 42,
      worldSize: 1,
      relief: 1,
      biomeSize: 1,
      deposits: 1,
      surfaceResources: 1,
    },
    generatorVersion: GENERATOR_VERSION,
    maxPlayers: 32,
    buildingLimits: { ...DEFAULT_BUILDING_LIMITS },
    itemsOnDeath: "deathCrate",
    members: [member(ownerId, "owner")],
    invites: [],
    bans: [],
    deletedAt: null,
    ...overrides,
  };
}
