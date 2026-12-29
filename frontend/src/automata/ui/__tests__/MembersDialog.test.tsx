import type { MemberEntry, WorldRole } from "@learn-sdn-hub/automata-core";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { t } from "../../i18n/t";
import MembersDialog from "../MembersDialog";
import { type FakeLobby, details, fakeLobby } from "./fakeLobby";

const since = Date.UTC(2026, 11, 1);

const members: MemberEntry[] = [
  { memberId: "m-owner", role: "owner", since, displayName: "Olga" },
  { memberId: "m-admin", role: "admin", since, displayName: "Ada" },
  {
    memberId: "m-player",
    role: "player",
    since,
    displayName: "Pia",
    username: "pia.student",
  },
  { memberId: "m-banned", role: "player", since, banned: true },
];

function lobbyAs(role: WorldRole | undefined, memberId?: string): FakeLobby {
  const lobby = fakeLobby();
  lobby.getWorld.mockResolvedValue({
    code: "ok",
    data: details({ role, memberId }),
  });
  lobby.listMembers.mockResolvedValue({
    code: "ok",
    data: { members, total: members.length },
  });
  return lobby;
}

function renderDialog(lobby: FakeLobby, isPlatformAdmin = false): void {
  render(
    <MembersDialog
      open
      lobby={lobby}
      world={{ worldId: "w1", name: "Ölmühle" }}
      isPlatformAdmin={isPlatformAdmin}
      onClose={() => {}}
    />,
  );
}

// the action buttons of one entry, by its display name
async function actions(name: string): Promise<string[]> {
  const entry = await screen.findByRole("listitem", { name });
  return within(entry)
    .queryAllByRole("button")
    .map((button) => button.textContent ?? "");
}

const noName = t("members.noDisplayName");

describe("MembersDialog rank rules (#46, #82, #185)", () => {
  it("lets the owner act on admins and players, with roles and transfer", async () => {
    renderDialog(lobbyAs("owner", "m-owner"));
    expect(await actions("Olga")).toEqual([]);
    expect(await actions("Ada")).toEqual([
      t("members.makePlayer"),
      t("members.transfer"),
      t("members.mute"),
      t("members.kick"),
      t("members.ban"),
    ]);
    expect(await actions("Pia")).toEqual([
      t("members.makeAdmin"),
      t("members.mute"),
      t("members.kick"),
      t("members.ban"),
    ]);
    expect(await actions(noName)).toEqual([
      t("members.unban"),
      t("members.clear"),
    ]);
  });

  it("lets a world admin act on players only", async () => {
    // an admin listed on another page, so Ada is a fellow admin
    renderDialog(lobbyAs("admin", "m-other-admin"));
    expect(await actions("Olga")).toEqual([]);
    expect(await actions("Ada")).toEqual([]);
    expect(await actions("Pia")).toEqual([
      t("members.mute"),
      t("members.kick"),
      t("members.ban"),
    ]);
    expect(await actions(noName)).toEqual([
      t("members.unban"),
      t("members.clear"),
    ]);
  });

  it("lets a platform admin kick and ban the owner, but not change roles", async () => {
    renderDialog(lobbyAs(undefined), true);
    expect(await actions("Olga")).toEqual([
      t("members.mute"),
      t("members.kick"),
      t("members.ban"),
    ]);
    expect(await actions("Ada")).toEqual([
      t("members.mute"),
      t("members.kick"),
      t("members.ban"),
    ]);
  });

  it("offers nothing against oneself, also to a platform admin", async () => {
    renderDialog(lobbyAs("admin", "m-admin"), true);
    expect(await actions("Ada")).toEqual([]);
    expect(await actions("Pia")).toEqual([
      t("members.mute"),
      t("members.kick"),
      t("members.ban"),
    ]);
  });

  it("shows usernames only when the server sends them (#108)", async () => {
    renderDialog(lobbyAs("owner", "m-owner"));
    const pia = await screen.findByRole("listitem", { name: "Pia" });
    expect(within(pia).getByText(/pia\.student/)).toBeTruthy();
  });
});

describe("MembersDialog actions", () => {
  it("kicks after confirming and reloads the list", async () => {
    const lobby = lobbyAs("owner", "m-owner");
    renderDialog(lobby);
    const pia = await screen.findByRole("listitem", { name: "Pia" });
    fireEvent.click(
      within(pia).getByRole("button", { name: t("members.kick") }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: t("common.confirm") }),
    );
    await waitFor(() =>
      expect(lobby.kick).toHaveBeenCalledWith("w1", "m-player"),
    );
    await waitFor(() => expect(lobby.listMembers).toHaveBeenCalledTimes(2));
  });

  it("mutes at once, shows it, and lifts it again (#107, #250)", async () => {
    const lobby = lobbyAs("owner", "m-owner");
    renderDialog(lobby);
    const button = async (name: string) =>
      within(await screen.findByRole("listitem", { name: "Pia" })).getByRole(
        "button",
        { name },
      );
    const listed = (muted: boolean) =>
      lobby.listMembers.mockResolvedValue({
        code: "ok",
        data: {
          members: [{ ...members[2], ...(muted ? { muted } : {}) }],
          total: 1,
        },
      });
    const mute = await button(t("members.mute"));
    listed(true);
    fireEvent.click(mute);
    expect(await screen.findByText(t("members.muted"))).toBeTruthy();
    expect(lobby.mute).toHaveBeenCalledWith("w1", "m-player");

    const unmute = await button(t("members.unmute"));
    listed(false);
    fireEvent.click(unmute);
    await waitFor(() =>
      expect(screen.queryByText(t("members.muted"))).toBeNull(),
    );
    expect(lobby.unmute).toHaveBeenCalledWith("w1", "m-player");
  });

  it("offers to remove what a player built right after the ban (#82)", async () => {
    const lobby = lobbyAs("owner", "m-owner");
    renderDialog(lobby);
    const pia = await screen.findByRole("listitem", { name: "Pia" });
    fireEvent.click(
      within(pia).getByRole("button", { name: t("members.ban") }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: t("common.confirm") }),
    );
    expect(
      await screen.findByText(t("members.clearConfirm", { name: "Pia" })),
    ).toBeTruthy();
    expect(lobby.ban).toHaveBeenCalledWith("w1", "m-player");
    expect(lobby.removeBuildings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t("common.confirm") }));
    await waitFor(() =>
      expect(lobby.removeBuildings).toHaveBeenCalledWith("w1", "m-player"),
    );
  });

  it("removes them later from the list, once", async () => {
    const lobby = lobbyAs("owner", "m-owner");
    renderDialog(lobby);
    const entry = await screen.findByRole("listitem", { name: noName });
    fireEvent.click(
      within(entry).getByRole("button", { name: t("members.clear") }),
    );
    lobby.listMembers.mockResolvedValue({
      code: "ok",
      data: { members: [{ ...members[3], cleared: true }], total: 1 },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: t("common.confirm") }),
    );
    expect(await screen.findByText(t("members.cleared"))).toBeTruthy();
    expect(lobby.removeBuildings).toHaveBeenCalledWith("w1", "m-banned");
    expect(await actions(noName)).toEqual([t("members.unban")]);
  });

  it("shows the server's refusal", async () => {
    const lobby = lobbyAs("owner", "m-owner");
    lobby.transferOwnership.mockResolvedValue({ code: "world.limit" });
    renderDialog(lobby);
    const ada = await screen.findByRole("listitem", { name: "Ada" });
    fireEvent.click(
      within(ada).getByRole("button", { name: t("members.transfer") }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: t("common.confirm") }),
    );
    expect(await screen.findByText(t("reason.world.limit"))).toBeTruthy();
  });

  it("loads the next page from the offset (#191)", async () => {
    const lobby = lobbyAs("owner", "m-owner");
    lobby.listMembers.mockResolvedValueOnce({
      code: "ok",
      data: { members: members.slice(0, 2), total: 4 },
    });
    lobby.listMembers.mockResolvedValueOnce({
      code: "ok",
      data: { members: members.slice(2), total: 4 },
    });
    renderDialog(lobby);
    expect(
      await screen.findByText(t("members.count", { shown: 2, total: 4 })),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("members.more") }));
    expect(await screen.findByRole("listitem", { name: "Pia" })).toBeTruthy();
    expect(lobby.listMembers).toHaveBeenLastCalledWith("w1", 2);
  });
});
