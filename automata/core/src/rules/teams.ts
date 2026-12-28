// Teams (#27, #29, #46): every player is always in a team; a player on
// their own has a solo team. Team names follow the rules of world names
// (#190). A solo team is named after its player's display name (#108)
// until they rename it. What each role may do (Stage 3 Task 7) is here,
// what joining and leaving change in teamChanges.ts.

import { MAX_NAME_LENGTH } from "../protocol/fields";
import { isValidName } from "../world/names";

export const TEAM_ROLES = ["owner", "admin", "member"] as const;

export type TeamRole = (typeof TEAM_ROLES)[number];

// an invitation lasts this long while both players stay in the world
// (starting value)
export const INVITE_MS = 5 * 60_000;

// bounds TeamView to one frame; #139 sets no limit below a world's maximum
// players, 32 by default
export const MAX_TEAM_MEMBERS = 256;

// invite players who are in the world (#46)
export function mayInvite(role: TeamRole): boolean {
  return role !== "member";
}

// rename the team and appoint admins
export function mayManageTeam(role: TeamRole): boolean {
  return role === "owner";
}

// the owner removes admins and members, admins remove members (#97)
export function mayRemoveMember(actor: TeamRole, target: TeamRole): boolean {
  // the roles are in descending order
  return TEAM_ROLES.indexOf(actor) < TEAM_ROLES.indexOf(target);
}

export function isValidTeamName(value: unknown): value is string {
  return isValidName(value);
}

const NOT_ALLOWED = /[^\p{L}\p{M}\p{N} _.'-]/gu;

// the display name, which the lobby checked with the same rules; one from
// before those rules is cleaned up: characters the rules do not allow
// dropped, spaces collapsed, cut to 32 code points. "Team" if nothing is
// left.
export function soloTeamName(displayName: string): string {
  if (isValid(displayName)) return displayName;
  const cleaned = [
    ...displayName.replace(NOT_ALLOWED, "").replace(/ +/g, " ").trim(),
  ]
    .slice(0, MAX_NAME_LENGTH)
    .join("")
    .trim();
  return isValid(cleaned) ? cleaned : "Team";
}

// isValidTeamName without narrowing a string to never when it fails
function isValid(name: string): boolean {
  return isValidTeamName(name);
}
