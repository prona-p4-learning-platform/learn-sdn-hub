// The world server's rank rules (automata/server/src/lobby/permissions.ts,
// #46, #82, #185), so the dialogs offer only what the server allows. The
// server checks every request anyway; these only decide what is shown.

import type { WorldRole } from "@learn-sdn-hub/automata-core";

// who looks at a world: their role and member id if they are a member
export interface Viewer {
  role?: WorldRole;
  memberId?: string;
  platformAdmin: boolean;
}

const ROLE_RANK: { readonly [R in WorldRole]: number } = {
  player: 1,
  admin: 2,
  owner: 3,
};
const PLATFORM_ADMIN_RANK = 4;

function rankOf(viewer: Viewer): number {
  if (viewer.platformAdmin) return PLATFORM_ADMIN_RANK;
  return viewer.role ? ROLE_RANK[viewer.role] : 0;
}

// invite codes and the member list: world admins, the owner, platform admins
export function canManageMembers(viewer: Viewer): boolean {
  return rankOf(viewer) >= ROLE_RANK.admin;
}

// kick, ban and unban: at least a world admin, and above the target (for a
// banned user, the role they had); never oneself
export function mayActAgainst(
  viewer: Viewer,
  target: { memberId: string; role: WorldRole },
): boolean {
  const rank = rankOf(viewer);
  return (
    target.memberId !== viewer.memberId &&
    rank >= ROLE_RANK.admin &&
    rank > ROLE_RANK[target.role]
  );
}

// settings, roles, transfer, deletion and restore: the owner's alone, also
// for platform admins, who use the admin tab (Stage 6) for those (#185)
export function isOwner(viewer: Viewer): boolean {
  return viewer.role === "owner";
}

export type WorldAction = "settings" | "members" | "invites" | "quit";

// what a world's menu offers the viewer (#46, #185, #186, #188): settings
// (details, editable for the owner) for members and platform admins,
// members and invite codes from world admin up, quitting for members but
// the owner. A deleted world only lets members dismiss it by quitting; the
// owner restores it instead.
export function worldActions(viewer: Viewer, deleted = false): WorldAction[] {
  const member = viewer.role !== undefined;
  if (deleted) return member && !isOwner(viewer) ? ["quit"] : [];
  const actions: WorldAction[] = [];
  if (member || viewer.platformAdmin) actions.push("settings");
  if (canManageMembers(viewer)) actions.push("members", "invites");
  if (member && !isOwner(viewer)) actions.push("quit");
  return actions;
}
