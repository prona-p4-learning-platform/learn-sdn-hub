import {
  type Ban,
  type ControlMessage,
  type CreateInvite,
  type CreateWorld,
  DEFAULT_BUILDING_LIMITS,
  DEFAULT_ITEMS_ON_DEATH,
  DEFAULT_MAX_PLAYERS,
  type DeleteWorld,
  DEFAULT_USER_SETTINGS,
  type EnterWorld,
  GENERATOR_VERSION,
  type GetWorld,
  type JoinWithCode,
  type Kick,
  type ListInvites,
  type ListMembers,
  type ListWorlds,
  type Mute,
  MAX_ACTIVE_INVITES,
  MAX_LISTED_WORLDS,
  MEMBERS_PAGE_SIZE,
  type MemberEntry,
  type Message,
  type ProfileData,
  type QuitWorld,
  type ReasonCode,
  type RemoveBuildings,
  type RestoreWorld,
  type Result,
  type RevokeInvite,
  type SaveSettings,
  type SetDisplayName,
  type SetWorldRole,
  type TransferOwnership,
  type Unban,
  type Unmute,
  type UpdateWorldSettings,
  type WorldDetails,
  type WorldRole,
  type WorldSummary,
  isName,
  isValidName,
  presetOf,
  resolveSettings,
  resultWithData,
  userSettings,
  worldRadius,
} from "@learn-sdn-hub/automata-core";

import type { LobbyLimits } from "../config";
import type {
  BanRecord,
  MemberRecord,
  Store,
  WorldChanges,
  WorldRecord,
} from "../store/Store";
import type { EnterOutcome } from "../WorkerPool";
import type { PlayerInfo } from "../worker/messages";
import { newId, randomSeed } from "./ids";
import {
  formatInviteCode,
  isActive,
  newInviteCode,
  normalizeInviteCode,
} from "./invites";
import {
  type Actor,
  RANK,
  isBanned,
  isOwner,
  mayActAgainst,
  memberOf,
  rankIn,
  roleRank,
} from "./permissions";
import { type RateLimiter, redemptionLimiter } from "./rateLimit";
import { KeyedSerial, userKey, worldKey } from "./serial";

// The main menu's requests (spec sections 7, 8.3 and 16): world lists,
// creating, invite codes, entering, members and roles, kick and ban,
// settings, transfer, deletion and restore, display names, and the player's
// own profile with the synced settings (Task 7b). Every request on
// a world runs under that world's key (serial.ts) and checks the caller's
// rank first (permissions.ts). Answers carry reason codes only (#166).
//
// Writes of a world's metadata go through LobbyWorlds.write, which hands
// them to the world's worker while it is loaded (#175).

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// who sends a request: the identity from the proxy's hello (#179)
export interface Caller extends Actor {
  sessionId: number;
}

// the worker pool's side
export interface LobbyWorlds {
  write(
    worldId: string,
    changes: WorldChanges,
    writeHere: () => Promise<void>,
  ): Promise<void>;
  playerCount(worldId: string): number;
}

// the Host's side: the sessions
export interface LobbySessions {
  // the players in the world, the given session not counted
  playersIn(worldId: string, exceptSessionId: number): number;
  // moves the session into the world (leaving its current one)
  enter(
    sessionId: number,
    worldId: string,
    player: PlayerInfo,
  ): Promise<EnterOutcome>;
  // takes the user's session out of the world, with the Notice if given;
  // nothing if it is not there (#187)
  remove(userId: string, worldId: string, notice: ReasonCode | null): void;
  // every session in the world, with the Notice (#187)
  removeAll(worldId: string, notice: ReasonCode): void;
}

export interface LobbyOptions {
  store: Store;
  worlds: LobbyWorlds;
  sessions: LobbySessions;
  limits: LobbyLimits;
  serial?: KeyedSerial; // shared with the purge job
  now?: () => Date;
  redemptions?: RateLimiter;
}

// the requests the lobby answers; LeaveWorld is the Host's, in-world
// control (ReturnToSpawn, the map markers, Inventory, Build, Container,
// Gather, Craft, Team, Chat, Player) the world worker's
export type LobbyRequest = Exclude<
  ControlMessage,
  {
    type:
      | "Hello"
      | "Notice"
      | "Result"
      | "WorldList"
      | "LeaveWorld"
      | "ReturnToSpawn"
      | "AddMapMarker"
      | "RemoveMapMarker"
      | "MapMarkers"
      | "Inventory"
      | "Build"
      | "Container"
      | "Gather"
      | "Craft"
      | "Unlocks"
      | "Team"
      | "TeamView"
      | "Chat"
      | "ChatMessage"
      | "Player";
  }
>;

function result(requestId: number, code: ReasonCode): Result {
  return { type: "Result", requestId, code };
}

function without<T>(list: readonly T[], drop: T): T[] {
  return list.filter((entry) => entry !== drop);
}

export class Lobby {
  private readonly store: Store;
  private readonly worlds: LobbyWorlds;
  private readonly sessions: LobbySessions;
  private readonly limits: LobbyLimits;
  private readonly serial: KeyedSerial;
  private readonly now: () => Date;
  private readonly redemptions: RateLimiter;

  constructor(options: LobbyOptions) {
    this.store = options.store;
    this.worlds = options.worlds;
    this.sessions = options.sessions;
    this.limits = options.limits;
    this.serial = options.serial ?? new KeyedSerial();
    this.now = options.now ?? (() => new Date());
    this.redemptions =
      options.redemptions ?? redemptionLimiter(() => this.now().getTime());
  }

  // the answer to a request: a WorldList for ListWorlds, else a Result.
  // Rejects if the store fails (the Host answers server.unavailable).
  handle(caller: Caller, request: LobbyRequest): Promise<Message> {
    switch (request.type) {
      case "ListWorlds":
        return this.listWorlds(caller, request);
      case "CreateWorld":
        return this.createWorld(caller, request);
      case "JoinWithCode":
        return this.joinWithCode(caller, request);
      case "SetDisplayName":
        return this.setDisplayName(caller, request);
      case "GetProfile":
        return this.getProfile(caller, request.requestId);
      case "SaveSettings":
        return this.saveSettings(caller, request);
      case "EnterWorld":
        return this.onWorld(request, (w) =>
          this.enterWorld(caller, request, w),
        );
      case "GetWorld":
        return this.onWorld(request, (w) => this.getWorld(caller, request, w));
      case "UpdateWorldSettings":
        return this.onWorld(request, (w) =>
          this.updateSettings(caller, request, w),
        );
      case "CreateInvite":
        return this.onWorld(request, (w) =>
          this.createInvite(caller, request, w),
        );
      case "RevokeInvite":
        return this.onWorld(request, (w) =>
          this.revokeInvite(caller, request, w),
        );
      case "ListInvites":
        return this.onWorld(request, (w) =>
          this.listInvites(caller, request, w),
        );
      case "ListMembers":
        return this.onWorld(request, (w) =>
          this.listMembers(caller, request, w),
        );
      case "SetWorldRole":
        return this.onWorld(request, (w) => this.setRole(caller, request, w));
      case "Kick":
      case "Ban":
        return this.onWorld(request, (w) => this.remove(caller, request, w));
      case "Unban":
        return this.onWorld(request, (w) => this.unban(caller, request, w));
      case "RemoveBuildings":
        return this.onWorld(request, (w) =>
          this.removeBuildings(caller, request, w),
        );
      case "Mute":
      case "Unmute":
        return this.onWorld(request, (w) => this.setMuted(caller, request, w));
      case "TransferOwnership":
        return this.onWorld(request, (w) => this.transfer(caller, request, w));
      case "DeleteWorld":
        return this.onWorld(request, (w) =>
          this.deleteWorld(caller, request, w),
        );
      case "RestoreWorld":
        return this.onWorld(request, (w) =>
          this.restoreWorld(caller, request, w),
        );
      case "QuitWorld":
        return this.onWorld(request, (w) => this.quitWorld(caller, request, w));
    }
  }

  // --- helpers ---------------------------------------------------------------

  // runs a request on one world under its key; world.notFound if it does
  // not exist
  private onWorld(
    request: { requestId: number; worldId: string },
    operation: (world: WorldRecord) => Promise<Message>,
  ): Promise<Message> {
    return this.serial.run(worldKey(request.worldId), async () => {
      const world = await this.store.getWorld(request.worldId);
      return world === null
        ? result(request.requestId, "world.notFound")
        : operation(world);
    });
  }

  private write(world: WorldRecord, changes: WorldChanges): Promise<void> {
    return this.worlds.write(world.worldId, changes, () =>
      this.store.updateWorld(world.worldId, changes),
    );
  }

  private newMember(userId: string, role: WorldRole): MemberRecord {
    const now = this.now();
    return {
      memberId: newId(),
      userId,
      role,
      joinedAt: now,
      appointedAt: role === "admin" ? now : null,
    };
  }

  private graceMs(): number {
    return this.limits.deleteGraceDays * DAY_MS;
  }

  // a deleted world past its grace period waits only for the purge job
  private purgeDue(world: WorldRecord): boolean {
    return (
      world.deletedAt !== null &&
      world.deletedAt.getTime() < this.now().getTime() - this.graceMs()
    );
  }

  private purgeAt(world: WorldRecord): number | undefined {
    return world.deletedAt === null
      ? undefined
      : world.deletedAt.getTime() + this.graceMs();
  }

  // the worlds the user owns that are not deleted (#44)
  private async ownedWorlds(userId: string): Promise<number> {
    const worlds = await this.store.worldsOfMember(userId);
    return worlds.filter((w) => w.ownerId === userId && w.deletedAt === null)
      .length;
  }

  private summary(world: WorldRecord, role?: WorldRole): WorldSummary {
    const summary: WorldSummary = {
      worldId: world.worldId,
      name: world.name,
      playerCount: this.worlds.playerCount(world.worldId),
      maxPlayers: world.maxPlayers,
      preset: presetOf(world.settings),
    };
    if (role !== undefined) summary.role = role;
    const purgeAt = this.purgeAt(world);
    if (purgeAt !== undefined) summary.purgeAt = purgeAt;
    return summary;
  }

  // --- lists (#42, #188, #191) -----------------------------------------------

  private async listWorlds(
    caller: Caller,
    { requestId, scope }: ListWorlds,
  ): Promise<Message> {
    let worlds: WorldSummary[];
    if (scope === "mine") {
      const records = (await this.store.worldsOfMember(caller.userId)).filter(
        (world) => !this.purgeDue(world),
      );
      const owned = (w: WorldRecord): number =>
        w.ownerId === caller.userId ? 0 : 1;
      records.sort(
        (a, b) =>
          owned(a) - owned(b) ||
          b.lastActiveAt.getTime() - a.lastActiveAt.getTime(),
      );
      worlds = records.map((world) =>
        this.summary(world, memberOf(world, caller.userId)?.role),
      );
    } else {
      worlds = (await this.store.publicWorlds())
        .map((world) => ({ world, summary: this.summary(world) }))
        .sort(
          (a, b) =>
            b.summary.playerCount - a.summary.playerCount ||
            b.world.lastActiveAt.getTime() - a.world.lastActiveAt.getTime(),
        )
        .map(({ summary }) => summary);
    }
    return {
      type: "WorldList",
      requestId,
      scope,
      worlds: worlds.slice(0, MAX_LISTED_WORLDS),
    };
  }

  // --- creating (#23, #44, #45, review B5) -------------------------------------

  private async createWorld(
    caller: Caller,
    { requestId, name, visibility, settings }: CreateWorld,
  ): Promise<Message> {
    if (!isValidName(name)) return result(requestId, "name.invalid");
    const resolved = resolveSettings(settings, randomSeed);
    if (worldRadius(resolved) > this.limits.maxWorldRadius) {
      return result(requestId, "settings.limit");
    }

    return this.serial.run(userKey(caller.userId), async () => {
      if (
        (await this.ownedWorlds(caller.userId)) >= this.limits.maxWorldsPerUser
      ) {
        return result(requestId, "world.limit");
      }
      const cap = this.limits.maxBuildingsPerWorld;
      const now = this.now();
      const world: WorldRecord = {
        worldId: newId(),
        name,
        ownerId: caller.userId,
        visibility,
        createdAt: now,
        lastActiveAt: now,
        settings: resolved,
        generatorVersion: GENERATOR_VERSION,
        maxPlayers: Math.min(
          DEFAULT_MAX_PLAYERS,
          this.limits.maxPlayersPerWorld,
        ),
        buildingLimits: {
          perPlayer: Math.min(DEFAULT_BUILDING_LIMITS.perPlayer, cap),
          perTeam: Math.min(DEFAULT_BUILDING_LIMITS.perTeam, cap),
          perWorld: Math.min(DEFAULT_BUILDING_LIMITS.perWorld, cap),
        },
        itemsOnDeath: DEFAULT_ITEMS_ON_DEATH,
        members: [this.newMember(caller.userId, "owner")],
        invites: [],
        bans: [],
        deletedAt: null,
      };
      // a new world is not loaded: the main thread writes it (#175)
      await this.store.insertWorld(world);
      return resultWithData(requestId, "ok", { worldId: world.worldId });
    });
  }

  // --- invite codes (#22, #26, #46, #191) --------------------------------------

  private async joinWithCode(
    caller: Caller,
    { requestId, code }: JoinWithCode,
  ): Promise<Message> {
    if (!this.redemptions.take(caller.userId)) {
      return result(requestId, "rate.limited");
    }
    const normalized = normalizeInviteCode(code);
    const found = normalized && (await this.store.worldByInvite(normalized));
    if (!normalized || !found) return result(requestId, "invite.invalid");

    return this.onWorld(
      { requestId, worldId: found.worldId },
      async (world) => {
        const invite = world.invites.find((i) => i.code === normalized);
        if (!invite || invite.revoked)
          return result(requestId, "invite.invalid");
        if (invite.expiresAt <= this.now()) {
          return result(requestId, "invite.expired");
        }
        if (world.deletedAt !== null) return result(requestId, "world.deleted");
        if (isBanned(world, caller.userId)) {
          return result(requestId, "world.banned");
        }
        // a member stays one, with their role
        if (!memberOf(world, caller.userId)) {
          await this.write(world, {
            members: [
              ...world.members,
              this.newMember(caller.userId, "player"),
            ],
          });
        }
        return resultWithData(requestId, "ok", { worldId: world.worldId });
      },
    );
  }

  private async createInvite(
    caller: Caller,
    { requestId, expiresInHours }: CreateInvite,
    world: WorldRecord,
  ): Promise<Message> {
    if (rankIn(world, caller) < RANK.admin) {
      return result(requestId, "permission.denied");
    }
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    const now = this.now();
    const active = world.invites.filter((invite) => isActive(invite, now));
    if (active.length >= MAX_ACTIVE_INVITES) {
      return result(requestId, "invite.limit");
    }

    // 65 random bits make a clash all but impossible; check anyway
    let code = newInviteCode();
    while ((await this.store.worldByInvite(code)) !== null) {
      code = newInviteCode();
    }
    const expiresAt = new Date(now.getTime() + expiresInHours * HOUR_MS);
    await this.write(world, {
      invites: [
        ...world.invites,
        {
          code,
          createdBy: caller.userId,
          createdAt: now,
          expiresAt,
          revoked: false,
        },
      ],
    });
    return resultWithData(requestId, "ok", {
      code: formatInviteCode(code),
      expiresAt: expiresAt.getTime(),
    });
  }

  private async revokeInvite(
    caller: Caller,
    { requestId, code }: RevokeInvite,
    world: WorldRecord,
  ): Promise<Message> {
    if (rankIn(world, caller) < RANK.admin) {
      return result(requestId, "permission.denied");
    }
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    const normalized = normalizeInviteCode(code);
    const invite = world.invites.find((i) => i.code === normalized);
    if (!invite || invite.revoked) return result(requestId, "invite.invalid");

    await this.write(world, {
      invites: world.invites.map((i) =>
        i === invite ? { ...i, revoked: true } : i,
      ),
    });
    return result(requestId, "ok");
  }

  private listInvites(
    caller: Caller,
    { requestId }: ListInvites,
    world: WorldRecord,
  ): Promise<Message> {
    if (rankIn(world, caller) < RANK.admin) {
      return Promise.resolve(result(requestId, "permission.denied"));
    }
    const now = this.now();
    const invites = world.invites
      .filter((invite) => isActive(invite, now))
      .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
      .map((invite) => ({
        code: formatInviteCode(invite.code),
        expiresAt: invite.expiresAt.getTime(),
      }));
    return Promise.resolve(resultWithData(requestId, "ok", { invites }));
  }

  // --- entering (GDD section 4, #42, #182, #184) -------------------------------

  private async enterWorld(
    caller: Caller,
    { requestId, worldId }: EnterWorld,
    world: WorldRecord,
  ): Promise<Message> {
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    // #182: never a username in place of a display name (#108)
    const profile = await this.store.getProfile(caller.userId);
    if (profile === null || !isName(profile.displayName)) {
      return result(requestId, "displayName.required");
    }

    const member = memberOf(world, caller.userId);
    const banned = isBanned(world, caller.userId);
    // platform admins enter every world, also full ones and despite a ban;
    // they join public worlds like everyone, but not private ones (#184)
    if (!caller.platformAdmin) {
      if (banned) return result(requestId, "world.banned");
      if (!member && world.visibility === "private") {
        return result(requestId, "permission.denied");
      }
      if (
        this.sessions.playersIn(worldId, caller.sessionId) >= world.maxPlayers
      ) {
        return result(requestId, "world.full");
      }
    }
    // entering a public world makes the user a member (#184)
    if (!member && !banned && world.visibility === "public") {
      await this.write(world, {
        members: [...world.members, this.newMember(caller.userId, "player")],
      });
    }

    const outcome = await this.sessions.enter(caller.sessionId, worldId, {
      userId: caller.userId,
      displayName: profile.displayName,
      platformAdmin: caller.platformAdmin,
    });
    return result(requestId, outcome);
  }

  private getWorld(
    caller: Caller,
    { requestId }: GetWorld,
    world: WorldRecord,
  ): Promise<Message> {
    if (rankIn(world, caller) < RANK.player) {
      return Promise.resolve(result(requestId, "permission.denied"));
    }
    const details: WorldDetails = {
      worldId: world.worldId,
      name: world.name,
      visibility: world.visibility,
      preset: presetOf(world.settings),
      settings: world.settings,
      generatorVersion: world.generatorVersion,
      maxPlayers: world.maxPlayers,
      buildingLimits: world.buildingLimits,
      itemsOnDeath: world.itemsOnDeath,
      worldChat: world.worldChat ?? true,
      playerCount: this.worlds.playerCount(world.worldId),
    };
    const member = memberOf(world, caller.userId);
    if (member) {
      details.role = member.role;
      details.memberId = member.memberId;
    }
    const purgeAt = this.purgeAt(world);
    if (purgeAt !== undefined) details.purgeAt = purgeAt;
    return Promise.resolve(resultWithData(requestId, "ok", details));
  }

  // --- settings (#87, #139, #146) ----------------------------------------------

  private async updateSettings(
    caller: Caller,
    { requestId, changes }: UpdateWorldSettings,
    world: WorldRecord,
  ): Promise<Message> {
    if (!isOwner(world, caller)) return result(requestId, "permission.denied");
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    if (changes.name !== undefined && !isValidName(changes.name)) {
      return result(requestId, "name.invalid");
    }
    const limits = { ...world.buildingLimits, ...changes.buildingLimits };
    if (
      (changes.maxPlayers ?? 0) > this.limits.maxPlayersPerWorld ||
      Object.values(changes.buildingLimits ?? {}).some(
        (limit) => limit > this.limits.maxBuildingsPerWorld,
      )
    ) {
      return result(requestId, "settings.limit");
    }

    // lowering a limit removes nobody and nothing (#87)
    await this.write(world, {
      name: changes.name,
      visibility: changes.visibility,
      maxPlayers: changes.maxPlayers,
      buildingLimits: changes.buildingLimits ? limits : undefined,
      itemsOnDeath: changes.itemsOnDeath,
      worldChat: changes.worldChat,
    });
    return result(requestId, "ok");
  }

  // --- members (#46, #82, #108, #177, #185, #191) ------------------------------

  private async listMembers(
    caller: Caller,
    { requestId, offset = 0 }: ListMembers,
    world: WorldRecord,
  ): Promise<Message> {
    if (rankIn(world, caller) < RANK.admin) {
      return result(requestId, "permission.denied");
    }

    const order = (m: MemberRecord): number =>
      m.role === "owner" ? 0 : m.role === "admin" ? 1 : 2;
    const since = (m: MemberRecord): number =>
      (m.role === "admin"
        ? (m.appointedAt ?? m.joinedAt)
        : m.joinedAt
      ).getTime();
    const members = [...world.members].sort(
      (a, b) => order(a) - order(b) || since(a) - since(b),
    );
    const banned = world.bans
      .filter((ban) => !memberOf(world, ban.userId))
      .sort((a, b) => b.bannedAt.getTime() - a.bannedAt.getTime());
    const all: (MemberRecord | BanRecord)[] = [...members, ...banned];
    const page = all.slice(offset, offset + MEMBERS_PAGE_SIZE);

    const profiles = new Map(
      (await this.store.getProfiles(page.map((entry) => entry.userId))).map(
        (profile) => [profile.userId, profile.displayName],
      ),
    );
    // usernames only to the owner and admins of a private world and to
    // platform admins (#108); the user id is the username (#179)
    const showUsernames =
      caller.platformAdmin || world.visibility === "private";

    const entries = page.map((entry): MemberEntry => {
      const isBan = "bannedAt" in entry;
      const ban = world.bans.find((b) => b.userId === entry.userId);
      const memberEntry: MemberEntry = {
        memberId: entry.memberId,
        role: entry.role,
        since: isBan ? entry.bannedAt.getTime() : entry.joinedAt.getTime(),
      };
      if (ban !== undefined) {
        memberEntry.banned = true;
        const cleared = world.cleared?.find((c) => c.userId === entry.userId);
        if (cleared && cleared.at >= ban.bannedAt) memberEntry.cleared = true;
      }
      if (world.mutes?.some((mute) => mute.userId === entry.userId)) {
        memberEntry.muted = true;
      }
      // a profile may hold settings only (Task 7b)
      const displayName = profiles.get(entry.userId);
      if (isName(displayName)) memberEntry.displayName = displayName;
      if (showUsernames) memberEntry.username = entry.userId;
      return memberEntry;
    });
    return resultWithData(requestId, "ok", {
      members: entries,
      total: all.length,
    });
  }

  private async setRole(
    caller: Caller,
    { requestId, memberId, role }: SetWorldRole,
    world: WorldRecord,
  ): Promise<Message> {
    if (!isOwner(world, caller)) return result(requestId, "permission.denied");
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    const target = world.members.find((m) => m.memberId === memberId);
    if (!target) return result(requestId, "member.notFound");
    // the owner's role changes only by transfer
    if (target.role === "owner") return result(requestId, "permission.denied");
    if (target.role === role) return result(requestId, "ok");

    await this.write(world, {
      members: world.members.map((m) =>
        m === target
          ? { ...m, role, appointedAt: role === "admin" ? this.now() : null }
          : m,
      ),
    });
    return result(requestId, "ok");
  }

  // kick removes the membership, ban also blocks the user (#82); the owner
  // keeps both ownership and membership, and only platform admins reach
  // them here (#185)
  private async remove(
    caller: Caller,
    { type, requestId, memberId }: Kick | Ban,
    world: WorldRecord,
  ): Promise<Message> {
    const rank = rankIn(world, caller);
    if (rank < RANK.admin) return result(requestId, "permission.denied");
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    const target = world.members.find((m) => m.memberId === memberId);
    if (!target) return result(requestId, "member.notFound");
    if (!mayActAgainst(rank, roleRank(target.role))) {
      return result(requestId, "permission.denied");
    }

    const isOwnerTarget = target.role === "owner";
    const changes: WorldChanges = {};
    if (!isOwnerTarget) changes.members = without(world.members, target);
    if (type === "Ban" && !isBanned(world, target.userId)) {
      changes.bans = [
        ...world.bans,
        {
          userId: target.userId,
          memberId: target.memberId,
          role: target.role,
          bannedAt: this.now(),
        },
      ];
    }
    if (Object.keys(changes).length > 0) await this.write(world, changes);

    this.sessions.remove(
      target.userId,
      world.worldId,
      type === "Ban" ? "world.banned" : "world.kicked",
    );
    return result(requestId, "ok");
  }

  // lifts the ban only: the user comes back with a code or, for a public
  // world, from the list
  private async unban(
    caller: Caller,
    { requestId, memberId }: Unban,
    world: WorldRecord,
  ): Promise<Message> {
    const rank = rankIn(world, caller);
    if (rank < RANK.admin) return result(requestId, "permission.denied");
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    const ban = world.bans.find((b) => b.memberId === memberId);
    if (!ban) return result(requestId, "member.notFound");
    if (!mayActAgainst(rank, roleRank(ban.role))) {
      return result(requestId, "permission.denied");
    }

    await this.write(world, { bans: without(world.bans, ban) });
    return result(requestId, "ok");
  }

  // "remove everything this player built" (#82): for a banned user, by
  // whoever could unban them. The world's worker removes it, at once or
  // when the world next loads (WorldRuntime.applyCleared).
  private async removeBuildings(
    caller: Caller,
    { requestId, memberId }: RemoveBuildings,
    world: WorldRecord,
  ): Promise<Message> {
    const rank = rankIn(world, caller);
    if (rank < RANK.admin) return result(requestId, "permission.denied");
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    const ban = world.bans.find((b) => b.memberId === memberId);
    if (!ban) return result(requestId, "member.notFound");
    if (!mayActAgainst(rank, roleRank(ban.role))) {
      return result(requestId, "permission.denied");
    }

    const others = (world.cleared ?? []).filter((c) => c.userId !== ban.userId);
    await this.write(world, {
      cleared: [...others, { userId: ban.userId, at: this.now() }],
    });
    return result(requestId, "ok");
  }

  // a mute lasts until it is lifted, also over leaving the world and coming
  // back (#250); both by the ranks of kick and ban, so nobody lifts their own
  private async setMuted(
    caller: Caller,
    { type, requestId, memberId }: Mute | Unmute,
    world: WorldRecord,
  ): Promise<Message> {
    const rank = rankIn(world, caller);
    if (rank < RANK.admin) return result(requestId, "permission.denied");
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    const target = world.members.find((m) => m.memberId === memberId);
    if (!target) return result(requestId, "member.notFound");
    if (!mayActAgainst(rank, roleRank(target.role))) {
      return result(requestId, "permission.denied");
    }

    const { userId } = target;
    const mutes = world.mutes ?? [];
    const others = mutes.filter((mute) => mute.userId !== userId);
    const muted = others.length < mutes.length;
    if (type === "Mute" && !muted) {
      await this.write(world, {
        mutes: [...others, { userId, mutedAt: this.now() }],
      });
    } else if (type === "Unmute" && muted) {
      await this.write(world, { mutes: others });
    }
    return result(requestId, "ok");
  }

  // a member ends their own membership; the owner transfers first (#186)
  private async quitWorld(
    caller: Caller,
    { requestId }: QuitWorld,
    world: WorldRecord,
  ): Promise<Message> {
    const member = memberOf(world, caller.userId);
    if (!member) return result(requestId, "member.notFound");
    if (member.role === "owner") return result(requestId, "permission.denied");

    await this.write(world, { members: without(world.members, member) });
    this.sessions.remove(caller.userId, world.worldId, null);
    return result(requestId, "ok");
  }

  // --- transfer, deletion, restore (#44, #82) ----------------------------------

  private async transfer(
    caller: Caller,
    { requestId, memberId }: TransferOwnership,
    world: WorldRecord,
  ): Promise<Message> {
    if (!isOwner(world, caller)) return result(requestId, "permission.denied");
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    const target = world.members.find((m) => m.memberId === memberId);
    if (!target) return result(requestId, "member.notFound");
    if (target.role !== "admin") return result(requestId, "member.notAdmin");

    return this.serial.run(userKey(target.userId), async () => {
      if (
        (await this.ownedWorlds(target.userId)) >= this.limits.maxWorldsPerUser
      ) {
        return result(requestId, "world.limit");
      }
      // the former owner stays as a world admin
      const now = this.now();
      await this.write(world, {
        ownerId: target.userId,
        members: world.members.map((m) => {
          if (m === target) return { ...m, role: "owner", appointedAt: null };
          if (m.role === "owner")
            return { ...m, role: "admin", appointedAt: now };
          return m;
        }),
      });
      return result(requestId, "ok");
    });
  }

  private async deleteWorld(
    caller: Caller,
    { requestId, confirmName }: DeleteWorld,
    world: WorldRecord,
  ): Promise<Message> {
    if (!isOwner(world, caller)) return result(requestId, "permission.denied");
    if (world.deletedAt !== null) return result(requestId, "world.deleted");
    if (confirmName !== world.name) {
      return result(requestId, "confirm.mismatch");
    }

    await this.write(world, { deletedAt: this.now() });
    this.sessions.removeAll(world.worldId, "world.deleted");
    return result(requestId, "ok");
  }

  private async restoreWorld(
    caller: Caller,
    { requestId }: RestoreWorld,
    world: WorldRecord,
  ): Promise<Message> {
    if (!isOwner(world, caller)) return result(requestId, "permission.denied");
    if (world.deletedAt === null) return result(requestId, "ok");
    if (this.purgeDue(world)) return result(requestId, "world.notFound");

    return this.serial.run(userKey(caller.userId), async () => {
      if (
        (await this.ownedWorlds(caller.userId)) >= this.limits.maxWorldsPerUser
      ) {
        return result(requestId, "world.limit");
      }
      await this.write(world, { deletedAt: null });
      return result(requestId, "ok");
    });
  }

  // --- display names (#108, #190) ----------------------------------------------

  private async setDisplayName(
    caller: Caller,
    { requestId, name }: SetDisplayName,
  ): Promise<Message> {
    if (!isValidName(name)) return result(requestId, "name.invalid");
    await this.store.updateProfile(caller.userId, { displayName: name });
    return result(requestId, "ok");
  }

  // --- the player's profile and settings (#138, Task 7b) ----------------------

  // stored settings that fail core's guard (an older or damaged record)
  // read as the defaults
  private async getProfile(
    caller: Caller,
    requestId: number,
  ): Promise<Message> {
    const profile = await this.store.getProfile(caller.userId);
    const data: ProfileData = {
      settings: userSettings(profile?.settings) ?? {
        ...DEFAULT_USER_SETTINGS,
        keys: { ...DEFAULT_USER_SETTINGS.keys },
      },
    };
    if (isName(profile?.displayName)) data.displayName = profile.displayName;
    return resultWithData(requestId, "ok", data);
  }

  // the guard has checked and completed the settings
  private async saveSettings(
    caller: Caller,
    { requestId, settings }: SaveSettings,
  ): Promise<Message> {
    await this.store.updateProfile(caller.userId, { settings });
    return result(requestId, "ok");
  }
}
