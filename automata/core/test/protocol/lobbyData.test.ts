import {
  MEMBERS_PAGE_SIZE,
  type MembersData,
  type WorldDetails,
  decodeMessage,
  encodeMessage,
  invitesData,
  membersData,
  profileData,
  resultWithData,
  worldDetails,
  worldIdData,
} from "../../src/protocol";
import { DEFAULT_USER_SETTINGS } from "../../src/world/userSettings";

// the data of lobby Results, checked by the client per request

const details: WorldDetails = {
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
  buildingLimits: { perPlayer: 2_000, perTeam: 6_000, perWorld: 20_000 },
  itemsOnDeath: "deathCrate",
  worldChat: true,
  playerCount: 2,
  role: "owner",
  memberId: "m1",
};

const members: MembersData = {
  members: [
    {
      memberId: "m1",
      role: "owner",
      since: 1_764_669_600_000,
      displayName: "Ada",
      username: "ada",
    },
    {
      memberId: "m2",
      role: "player",
      since: 1_764_669_600_001,
      muted: true,
    },
    {
      memberId: "m3",
      role: "admin",
      since: 1_764_669_600_002,
      banned: true,
      cleared: true,
      displayName: "Bob",
    },
  ],
  total: 3,
};

describe("lobby result data", () => {
  it("round-trips through a Result", () => {
    const result = resultWithData(7, "ok", details);
    const decoded = decodeMessage(encodeMessage(result));
    expect(decoded).toEqual(result);
    expect(decoded.type === "Result" && worldDetails(decoded.data)).toEqual(
      details,
    );
  });

  it("checks world ids", () => {
    expect(worldIdData({ worldId: "w1" })).toEqual({ worldId: "w1" });
    expect(worldIdData({ worldId: "w 1" })).toBeNull();
  });

  it("checks invite lists", () => {
    const invites = [{ code: "K7QF-2M9X-HT4PA", expiresAt: 1 }];
    expect(invitesData({ invites })).toEqual({ invites });
    expect(invitesData({ invites: [{ code: "K7QF", expiresAt: -1 }] })).toBe(
      null,
    );
    expect(
      invitesData({ invites: Array.from({ length: 51 }, () => invites[0]) }),
    ).toBeNull();
  });

  it("checks member pages", () => {
    expect(membersData(members)).toEqual(members);
    for (const broken of [
      { ...members, total: -1 },
      { members: [{ ...members.members[0], role: "king" }], total: 1 },
      { members: [{ ...members.members[0], banned: false }], total: 1 },
      { members: [{ ...members.members[2], cleared: false }], total: 1 },
      { members: [{ ...members.members[1], muted: false }], total: 1 },
      { members: [{ ...members.members[0], displayName: "" }], total: 1 },
      {
        members: Array.from(
          { length: MEMBERS_PAGE_SIZE + 1 },
          () => members.members[1],
        ),
        total: 101,
      },
    ]) {
      expect(membersData(broken)).toBeNull();
    }
  });

  it("checks a profile (Task 7b)", () => {
    const profile = { displayName: "Ada", settings: DEFAULT_USER_SETTINGS };
    expect(profileData(profile)).toEqual(profile);
    expect(profileData({ settings: DEFAULT_USER_SETTINGS })).toEqual({
      settings: DEFAULT_USER_SETTINGS,
    });
    expect(
      decodeMessage(encodeMessage(resultWithData(3, "ok", profile))),
    ).toEqual(resultWithData(3, "ok", profile));
    for (const broken of [
      { displayName: "Ada" },
      { ...profile, displayName: "" },
      { ...profile, settings: { fieldOfView: 200 } },
    ]) {
      expect(profileData(broken)).toBeNull();
    }
  });

  it("checks world details", () => {
    expect(worldDetails(details)).toEqual(details);
    for (const broken of [
      { ...details, preset: "huge" },
      { ...details, settings: { ...details.settings, worldSize: 3 } },
      { ...details, buildingLimits: { perPlayer: 1 } },
      { ...details, itemsOnDeath: "destroy" },
      { ...details, worldChat: undefined },
      { ...details, maxPlayers: 0 },
      { ...details, purgeAt: "soon" },
    ]) {
      expect(worldDetails(broken)).toBeNull();
    }
  });
});
