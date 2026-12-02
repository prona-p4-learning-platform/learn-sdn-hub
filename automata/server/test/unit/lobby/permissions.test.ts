import {
  RANK,
  type Rank,
  isOwner,
  mayActAgainst,
  rankIn,
} from "../../../src/lobby/permissions";
import { member, worldRecord } from "../../fixtures";

// #46, #82, #185: world admins act against players, the owner against
// admins, platform admins against the owner

describe("permissions", () => {
  const world = worldRecord("w1", "owner", {
    members: [
      member("owner", "owner"),
      member("admin", "admin"),
      member("player"),
    ],
  });

  it("ranks callers by membership; platform admins above all, member or not", () => {
    expect(rankIn(world, { userId: "owner", platformAdmin: false })).toBe(
      RANK.owner,
    );
    expect(rankIn(world, { userId: "admin", platformAdmin: false })).toBe(
      RANK.admin,
    );
    expect(rankIn(world, { userId: "player", platformAdmin: false })).toBe(
      RANK.player,
    );
    expect(rankIn(world, { userId: "nobody", platformAdmin: false })).toBe(
      RANK.none,
    );
    expect(rankIn(world, { userId: "nobody", platformAdmin: true })).toBe(
      RANK.platformAdmin,
    );
    expect(rankIn(world, { userId: "player", platformAdmin: true })).toBe(
      RANK.platformAdmin,
    );
  });

  it("knows the owner by user id only; a platform admin is not the owner", () => {
    expect(isOwner(world, { userId: "owner", platformAdmin: false })).toBe(
      true,
    );
    expect(isOwner(world, { userId: "root", platformAdmin: true })).toBe(false);
  });

  const ranks: [string, Rank][] = [
    ["none", RANK.none],
    ["player", RANK.player],
    ["admin", RANK.admin],
    ["owner", RANK.owner],
    ["platform admin", RANK.platformAdmin],
  ];
  const allowed = new Set([
    "admin>none",
    "admin>player",
    "owner>none",
    "owner>player",
    "owner>admin",
    "platform admin>none",
    "platform admin>player",
    "platform admin>admin",
    "platform admin>owner",
  ]);

  it.each(
    ranks.flatMap(([a, actor]) =>
      ranks.map(([t, target]) => [a, t, actor, target] as const),
    ),
  )("%s acting against %s", (a, t, actor, target) => {
    expect(mayActAgainst(actor, target)).toBe(allowed.has(`${a}>${t}`));
  });
});
