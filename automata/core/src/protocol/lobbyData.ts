// The data of lobby Results. Result's own guard only checks that data is an
// object, since it does not know the request; the client checks the data
// with the guard of the request it sent. Lists are bounded so every answer
// fits one 64 KiB frame (#191).

import { type PresetLabel, isPresetLabel } from "../world/presets";
import { type WorldSettings, isWorldSettings } from "../world/settings";
import { type UserSettings, userSettings } from "../world/userSettings";
import type { ReasonCode } from "./codes";
import {
  type BuildingLimits,
  type ItemsOnDeath,
  type JsonValue,
  type Result,
  type Visibility,
  type WorldRole,
  buildingLimits,
  isItemsOnDeath,
  isTime,
  isVisibility,
  isWorldRole,
} from "./control";
import {
  U16_MAX,
  U32_MAX,
  isId,
  isInteger,
  isInviteCode,
  isName,
  isRecord,
  isText,
} from "./fields";

export const MAX_LISTED_WORLDS = 100; // per WorldList (#191)
export const MEMBERS_PAGE_SIZE = 100; // per ListMembers answer (#191)
export const MAX_ACTIVE_INVITES = 50; // per world (#191)
export const MAX_USERNAME_LENGTH = 256; // as the proxy's hello allows (#179)

// CreateWorld and JoinWithCode
export interface WorldIdData {
  worldId: string;
}

// CreateInvite; a list of them for ListInvites (active codes only)
export interface InviteEntry {
  code: string; // shown with dashes, e.g. K7QF-2M9X-HT4PA
  expiresAt: number; // ms since the epoch
}

export interface InvitesData {
  invites: InviteEntry[];
}

// one entry of ListMembers: a member, or a banned user (banned: true, role
// as it was when banned). since is the join time, or for a banned user the
// ban time. username only for the owner and admins of a private world and
// for platform admins (#108); displayName missing if the user has none.
// cleared: what a banned user built for their solo team was removed since
// the ban (RemoveBuildings, #82). muted: they write nothing in this world's
// chat (Mute, #250).
export interface MemberEntry {
  memberId: string;
  role: WorldRole;
  since: number;
  banned?: true;
  cleared?: true;
  muted?: true;
  displayName?: string;
  username?: string;
}

// owner, admins, players, then banned users; total counts all of them
export interface MembersData {
  members: MemberEntry[];
  total: number;
}

// GetWorld, for members and platform admins. role and memberId are the
// caller's, if they are a member.
export interface WorldDetails {
  worldId: string;
  name: string;
  visibility: Visibility;
  preset: PresetLabel;
  settings: WorldSettings;
  generatorVersion: number;
  maxPlayers: number;
  buildingLimits: Required<BuildingLimits>;
  itemsOnDeath: ItemsOnDeath;
  worldChat: boolean; // whether players may write to the whole world (#107)
  playerCount: number;
  role?: WorldRole;
  memberId?: string;
  purgeAt?: number;
}

// GetProfile (Task 7b); displayName missing if the user has none yet
export interface ProfileData {
  displayName?: string;
  settings: UserSettings;
}

export type LobbyData =
  | WorldIdData
  | InviteEntry
  | InvitesData
  | MembersData
  | WorldDetails
  | ProfileData;

// a Result carrying lobby data; the data types are plain JSON by
// construction, the cast only bridges their optional fields
export function resultWithData(
  requestId: number,
  code: ReasonCode,
  data: LobbyData,
): Result {
  return {
    type: "Result",
    requestId,
    code,
    data: data as unknown as { [key: string]: JsonValue },
  };
}

// --- guards for the client -----------------------------------------------------

export function worldIdData(value: unknown): WorldIdData | null {
  return isRecord(value) && isId(value.worldId)
    ? { worldId: value.worldId }
    : null;
}

export function inviteEntry(value: unknown): InviteEntry | null {
  return isRecord(value) && isInviteCode(value.code) && isTime(value.expiresAt)
    ? { code: value.code, expiresAt: value.expiresAt }
    : null;
}

export function invitesData(value: unknown): InvitesData | null {
  if (
    !isRecord(value) ||
    !Array.isArray(value.invites) ||
    value.invites.length > MAX_ACTIVE_INVITES
  ) {
    return null;
  }
  const invites: InviteEntry[] = [];
  for (const entry of value.invites) {
    const invite = inviteEntry(entry);
    if (!invite) return null;
    invites.push(invite);
  }
  return { invites };
}

function memberEntry(value: unknown): MemberEntry | null {
  if (
    !isRecord(value) ||
    !isId(value.memberId) ||
    !isWorldRole(value.role) ||
    !isTime(value.since) ||
    (value.banned !== undefined && value.banned !== true) ||
    (value.cleared !== undefined && value.cleared !== true) ||
    (value.muted !== undefined && value.muted !== true) ||
    (value.displayName !== undefined && !isName(value.displayName)) ||
    (value.username !== undefined &&
      !isText(value.username, MAX_USERNAME_LENGTH))
  ) {
    return null;
  }
  const entry: MemberEntry = {
    memberId: value.memberId,
    role: value.role,
    since: value.since,
  };
  if (value.banned === true) entry.banned = true;
  if (value.cleared === true) entry.cleared = true;
  if (value.muted === true) entry.muted = true;
  if (isName(value.displayName)) entry.displayName = value.displayName;
  if (isText(value.username, MAX_USERNAME_LENGTH)) {
    entry.username = value.username;
  }
  return entry;
}

export function membersData(value: unknown): MembersData | null {
  if (
    !isRecord(value) ||
    !Array.isArray(value.members) ||
    value.members.length > MEMBERS_PAGE_SIZE ||
    !isInteger(value.total, 0, U32_MAX)
  ) {
    return null;
  }
  const members: MemberEntry[] = [];
  for (const entry of value.members) {
    const member = memberEntry(entry);
    if (!member) return null;
    members.push(member);
  }
  return { members, total: value.total };
}

export function profileData(value: unknown): ProfileData | null {
  if (
    !isRecord(value) ||
    (value.displayName !== undefined && !isName(value.displayName))
  ) {
    return null;
  }
  const settings = userSettings(value.settings);
  if (!settings) return null;
  const profile: ProfileData = { settings };
  if (isName(value.displayName)) profile.displayName = value.displayName;
  return profile;
}

export function worldDetails(value: unknown): WorldDetails | null {
  if (
    !isRecord(value) ||
    !isId(value.worldId) ||
    !isName(value.name) ||
    !isVisibility(value.visibility) ||
    !isPresetLabel(value.preset) ||
    !isWorldSettings(value.settings) ||
    !isInteger(value.generatorVersion, 1, U16_MAX) ||
    !isInteger(value.maxPlayers, 1, U16_MAX) ||
    !isItemsOnDeath(value.itemsOnDeath) ||
    typeof value.worldChat !== "boolean" ||
    !isInteger(value.playerCount, 0, U16_MAX) ||
    (value.role !== undefined && !isWorldRole(value.role)) ||
    (value.memberId !== undefined && !isId(value.memberId)) ||
    (value.purgeAt !== undefined && !isTime(value.purgeAt))
  ) {
    return null;
  }
  const limits = buildingLimits(value.buildingLimits);
  if (
    limits?.perPlayer === undefined ||
    limits.perTeam === undefined ||
    limits.perWorld === undefined
  ) {
    return null;
  }

  const details: WorldDetails = {
    worldId: value.worldId,
    name: value.name,
    visibility: value.visibility,
    preset: value.preset,
    settings: { ...value.settings },
    generatorVersion: value.generatorVersion,
    maxPlayers: value.maxPlayers,
    buildingLimits: {
      perPlayer: limits.perPlayer,
      perTeam: limits.perTeam,
      perWorld: limits.perWorld,
    },
    itemsOnDeath: value.itemsOnDeath,
    worldChat: value.worldChat,
    playerCount: value.playerCount,
  };
  if (isWorldRole(value.role)) details.role = value.role;
  if (isId(value.memberId)) details.memberId = value.memberId;
  if (isTime(value.purgeAt)) details.purgeAt = value.purgeAt;
  return details;
}
