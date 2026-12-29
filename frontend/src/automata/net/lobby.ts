// Typed lobby requests over a GameConnection. Every call resolves, never
// rejects: with the server's reason code, or a client code when the
// connection failed. Result data is checked with core's guards
// (lobbyData.ts); data that fails its guard counts as protocol.malformed.

import {
  type ControlMessage,
  type InviteEntry,
  type InvitesData,
  type MembersData,
  type ProfileData,
  type UserSettings,
  type Visibility,
  type WorldDetails,
  type WorldIdData,
  type WorldListScope,
  type WorldSettingsChanges,
  type WorldSettingsInput,
  type WorldSummary,
  inviteEntry,
  invitesData,
  membersData,
  profileData,
  worldDetails,
  worldIdData,
} from "@learn-sdn-hub/automata-core";

import type { AnswerCode, Reply, RequestMessage } from "./GameConnection";

export interface Answer<T = never> {
  code: AnswerCode;
  data?: T; // only with code "ok"
}

export interface WorldsAnswer {
  code: AnswerCode;
  worlds: WorldSummary[];
}

export interface LobbyClient {
  listWorlds(scope: WorldListScope): Promise<WorldsAnswer>;
  createWorld(
    name: string,
    visibility: Visibility,
    settings: WorldSettingsInput,
  ): Promise<Answer<WorldIdData>>;
  joinWithCode(code: string): Promise<Answer<WorldIdData>>;
  getWorld(worldId: string): Promise<Answer<WorldDetails>>;
  updateWorldSettings(
    worldId: string,
    changes: WorldSettingsChanges,
  ): Promise<Answer>;
  createInvite(
    worldId: string,
    expiresInHours: number,
  ): Promise<Answer<InviteEntry>>;
  revokeInvite(worldId: string, code: string): Promise<Answer>;
  listInvites(worldId: string): Promise<Answer<InvitesData>>;
  listMembers(worldId: string, offset: number): Promise<Answer<MembersData>>;
  setWorldRole(
    worldId: string,
    memberId: string,
    role: "admin" | "player",
  ): Promise<Answer>;
  kick(worldId: string, memberId: string): Promise<Answer>;
  ban(worldId: string, memberId: string): Promise<Answer>;
  unban(worldId: string, memberId: string): Promise<Answer>;
  // who writes and pings nowhere in the world (#107, #250)
  mute(worldId: string, memberId: string): Promise<Answer>;
  unmute(worldId: string, memberId: string): Promise<Answer>;
  // what a banned user built for their solo team (#82)
  removeBuildings(worldId: string, memberId: string): Promise<Answer>;
  transferOwnership(worldId: string, memberId: string): Promise<Answer>;
  deleteWorld(worldId: string, confirmName: string): Promise<Answer>;
  restoreWorld(worldId: string): Promise<Answer>;
  quitWorld(worldId: string): Promise<Answer>;
  setDisplayName(name: string): Promise<Answer>;
  // the stored display name, if any, and the synced settings (Task 7b)
  getProfile(): Promise<Answer<ProfileData>>;
  saveSettings(settings: UserSettings): Promise<Answer>;
}

export interface Requester {
  request(message: RequestMessage): Promise<Reply>;
}

function codeOf(reply: Reply): AnswerCode {
  return reply.type === "WorldList" ? "protocol.malformed" : reply.code;
}

export function createLobbyClient(connection: Requester): LobbyClient {
  const send = async (message: RequestMessage): Promise<Answer> => ({
    code: codeOf(await connection.request(message)),
  });

  const withData = async <T>(
    message: RequestMessage,
    guard: (value: unknown) => T | null,
  ): Promise<Answer<T>> => {
    const reply = await connection.request(message);
    if (reply.type !== "Result" || reply.code !== "ok") {
      return { code: codeOf(reply) };
    }
    const data = guard(reply.data);
    return data === null
      ? { code: "protocol.malformed" }
      : { code: "ok", data };
  };

  // the members of one world, addressed by member id (#177)
  const member = (
    type: Extract<
      ControlMessage["type"],
      | "Kick"
      | "Ban"
      | "Unban"
      | "Mute"
      | "Unmute"
      | "RemoveBuildings"
      | "TransferOwnership"
    >,
  ) => {
    return (worldId: string, memberId: string) =>
      send({ type, worldId, memberId });
  };

  return {
    async listWorlds(scope) {
      const reply = await connection.request({ type: "ListWorlds", scope });
      return reply.type === "WorldList"
        ? { code: "ok", worlds: reply.worlds }
        : {
            code: reply.code === "ok" ? "protocol.malformed" : reply.code,
            worlds: [],
          };
    },
    createWorld: (name, visibility, settings) =>
      withData(
        { type: "CreateWorld", name, visibility, settings },
        worldIdData,
      ),
    joinWithCode: (code) =>
      withData({ type: "JoinWithCode", code }, worldIdData),
    getWorld: (worldId) =>
      withData({ type: "GetWorld", worldId }, worldDetails),
    updateWorldSettings: (worldId, changes) =>
      send({ type: "UpdateWorldSettings", worldId, changes }),
    createInvite: (worldId, expiresInHours) =>
      withData({ type: "CreateInvite", worldId, expiresInHours }, inviteEntry),
    revokeInvite: (worldId, code) =>
      send({ type: "RevokeInvite", worldId, code }),
    listInvites: (worldId) =>
      withData({ type: "ListInvites", worldId }, invitesData),
    listMembers: (worldId, offset) =>
      withData(
        offset > 0
          ? { type: "ListMembers", worldId, offset }
          : { type: "ListMembers", worldId },
        membersData,
      ),
    setWorldRole: (worldId, memberId, role) =>
      send({ type: "SetWorldRole", worldId, memberId, role }),
    kick: member("Kick"),
    ban: member("Ban"),
    unban: member("Unban"),
    mute: member("Mute"),
    unmute: member("Unmute"),
    removeBuildings: member("RemoveBuildings"),
    transferOwnership: member("TransferOwnership"),
    deleteWorld: (worldId, confirmName) =>
      send({ type: "DeleteWorld", worldId, confirmName }),
    restoreWorld: (worldId) => send({ type: "RestoreWorld", worldId }),
    quitWorld: (worldId) => send({ type: "QuitWorld", worldId }),
    setDisplayName: (name) => send({ type: "SetDisplayName", name }),
    getProfile: () => withData({ type: "GetProfile" }, profileData),
    saveSettings: (settings) => send({ type: "SaveSettings", settings }),
  };
}
