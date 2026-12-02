import type { WorldRole } from "@learn-sdn-hub/automata-core";

import type { MemberRecord, WorldRecord } from "../store/Store";

// Who may do what in a world (#46, #82, #185). A caller's rank comes from
// their membership; platform admins (role "admin" in the platform JWT)
// outrank everyone in every world, member or not.
//
// - players play; world admins also create, list and revoke invite codes,
//   list members, kick, ban and unban;
// - world admins act against players, the owner against admins and players,
//   platform admins against everyone, the owner included (kick, ban);
// - settings, roles, transfer, deletion and restore are the owner's alone,
//   also for platform admins, who use the admin tab (Stage 6) for those.

export const RANK = {
  none: 0,
  player: 1,
  admin: 2,
  owner: 3,
  platformAdmin: 4,
} as const;

export type Rank = (typeof RANK)[keyof typeof RANK];

export interface Actor {
  userId: string;
  platformAdmin: boolean;
}

export function roleRank(role: WorldRole): Rank {
  return RANK[role];
}

export function memberOf(
  world: WorldRecord,
  userId: string,
): MemberRecord | undefined {
  return world.members.find((member) => member.userId === userId);
}

export function rankIn(world: WorldRecord, actor: Actor): Rank {
  if (actor.platformAdmin) return RANK.platformAdmin;
  const member = memberOf(world, actor.userId);
  return member ? roleRank(member.role) : RANK.none;
}

export function isOwner(world: WorldRecord, actor: Actor): boolean {
  return world.ownerId === actor.userId;
}

// kick, ban and unban: at least a world admin, and above the target
export function mayActAgainst(actor: Rank, target: Rank): boolean {
  return actor >= RANK.admin && actor > target;
}

export function isBanned(world: WorldRecord, userId: string): boolean {
  return world.bans.some((ban) => ban.userId === userId);
}
