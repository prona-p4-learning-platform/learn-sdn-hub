import {
  type ControlMessage,
  MAX_FRAME_BYTES,
  MAX_SHOWN_INVITED,
  MAX_SHOWN_INVITES,
  Tag,
  type TeamView,
  controlGuards,
  decodeMessage,
  encodeMessage,
  isClientMessage,
  isServerMessage,
  isWorldControlTag,
} from "../../src/protocol";
import { INVITE_MS, MAX_TEAM_MEMBERS } from "../../src/rules/teams";

// teams on the wire (Stage 3 Task 7): members go by a number the world
// server gives them per load, never by user id (#108)

describe("Team", () => {
  it.each([
    { op: "rename", name: "Die Schmiede" },
    { op: "invite", playerId: 3 },
    { op: "accept", teamId: 7 },
    { op: "accept", teamId: 7, confirm: true },
    { op: "decline", teamId: 7 },
    { op: "leave" },
    { op: "leave", successor: 2, confirm: true },
    { op: "remove", memberId: 2 },
    { op: "setRole", memberId: 2, role: "admin" },
    { op: "setRole", memberId: 2, role: "member" },
  ])("passes %j and drops unknown fields", (op) => {
    const request = { requestId: 1, ...op };
    const message = { type: "Team", ...request } as ControlMessage;
    expect(controlGuards.Team({ ...request, extra: 1 })).toEqual(message);
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
    expect(isClientMessage(message)).toBe(true);
    expect(isServerMessage(message)).toBe(false);
  });

  it.each([
    {},
    { op: "create", name: "A" }, // inviting is enough (#242)
    { op: "rename" },
    { op: "rename", name: "" },
    { op: "rename", name: "x".repeat(33) },
    { op: "invite", playerId: -1 },
    { op: "accept" },
    { op: "accept", teamId: 0 },
    { op: "accept", teamId: 7, confirm: false },
    { op: "leave", successor: "bob" },
    { op: "leave", confirm: 1 },
    { op: "remove" },
    { op: "setRole", memberId: 2, role: "owner" }, // only by leaving (#33)
    { op: "setRole", memberId: 2 },
  ])("refuses %j", (op) => {
    expect(controlGuards.Team({ requestId: 1, ...op })).toBeNull();
  });

  it("goes to the world's worker on tag 0x39", () => {
    expect(Tag.Team).toBe(0x39);
    expect(isWorldControlTag(Tag.Team)).toBe(true);
  });
});

describe("TeamView", () => {
  const view: TeamView = {
    type: "TeamView",
    teamId: 7,
    name: "Die Schmiede",
    solo: false,
    you: 2,
    members: [
      { memberId: 1, name: "Zoë", role: "owner", playerId: 12 },
      { memberId: 2, name: "Bob", role: "admin", playerId: 13 },
      { memberId: 5, name: "Carol", role: "member" }, // away
    ],
    invited: [{ playerId: 14, expiresInMs: INVITE_MS }],
    invites: [{ teamId: 9, team: "Hütte", from: "Dave", expiresInMs: 1 }],
    notes: [{ code: "team.joined", name: "Carol" }],
  };

  it("round-trips on tag 0x3d, from the server only", () => {
    expect(Tag.TeamView).toBe(0x3d);
    expect(decodeMessage(encodeMessage(view))).toEqual(view);
    const quiet = { ...view, invited: [], invites: [], notes: [] };
    expect(decodeMessage(encodeMessage(quiet))).toEqual(quiet);
    expect(isServerMessage(view)).toBe(true);
    expect(isClientMessage(view)).toBe(false);
  });

  it.each([
    ["no team", { teamId: 0 }],
    ["a name that is none", { name: "" }],
    ["no members", { members: [] }],
    ["you not among them", { you: 3 }],
    ["an unknown role", { members: [{ ...view.members[1], role: "boss" }] }],
    ["a member twice", { members: [view.members[1], view.members[1]] }],
    [
      "an invitation without end",
      { invites: [{ teamId: 9, team: "H", from: "D" }] },
    ],
    [
      "one that lasts too long",
      { invited: [{ playerId: 1, expiresInMs: INVITE_MS + 1 }] },
    ],
    ["an unknown note", { notes: [{ code: "team.gossip", name: "Bob" }] }],
  ])("refuses %s", (_, change) => {
    const { type: _type, ...payload } = view;
    expect(controlGuards.TeamView({ ...payload, ...change })).toBeNull();
  });

  it("fits one frame at its largest", () => {
    const name = "𠀀".repeat(32); // 4 bytes each
    const id = 0xffff_ff00;
    const largest: TeamView = {
      ...view,
      name,
      you: id,
      members: Array.from({ length: MAX_TEAM_MEMBERS }, (_, i) => ({
        memberId: id + i,
        name,
        role: "member" as const,
        playerId: id,
      })),
      invited: Array.from({ length: MAX_SHOWN_INVITED }, () => ({
        playerId: id,
        expiresInMs: INVITE_MS,
      })),
      invites: Array.from({ length: MAX_SHOWN_INVITES }, () => ({
        teamId: id,
        team: name,
        from: name,
        expiresInMs: INVITE_MS,
      })),
    };
    const frame = encodeMessage(largest);
    expect(frame.length).toBeLessThanOrEqual(MAX_FRAME_BYTES);
    expect(decodeMessage(frame)).toEqual(largest);
  });
});
