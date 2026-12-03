import type { WorldRole } from "@learn-sdn-hub/automata-core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import WorldMenu from "../WorldMenu";
import { type FakeLobby, details, fakeLobby } from "./fakeLobby";

function lobbyAs(role: WorldRole | undefined): FakeLobby {
  const lobby = fakeLobby();
  lobby.getWorld.mockResolvedValue({
    code: "ok",
    data: details({ role, memberId: role ? "m-self" : undefined }),
  });
  return lobby;
}

function renderMenu(lobby: FakeLobby, isPlatformAdmin = false) {
  const onLeave = vi.fn();
  const menu = (shown: boolean) => (
    <WorldMenu
      lobby={lobby}
      worldId="w1"
      isPlatformAdmin={isPlatformAdmin}
      shown={shown}
      onLeave={onLeave}
    />
  );
  const { rerender } = render(menu(true));
  // capturing (false) and freeing (true) the mouse
  const show = (shown: boolean) => rerender(menu(shown));
  return { onLeave, show };
}

// the buttons once the caller's role is known
async function buttons(): Promise<string[]> {
  await waitFor(() =>
    expect(screen.getAllByRole("button").length).toBeGreaterThan(1),
  );
  return screen.getAllByRole("button").map((b) => b.textContent ?? "");
}

describe("WorldMenu: moderation inside a world (#195)", () => {
  it("offers the owner settings, members and invite codes", async () => {
    renderMenu(lobbyAs("owner"));
    expect(await buttons()).toEqual([
      t("world.leave"),
      t("menu.settings"),
      t("menu.members"),
      t("menu.invites"),
    ]);
  });

  it("offers a world admin details, members and invite codes", async () => {
    renderMenu(lobbyAs("admin"));
    expect(await buttons()).toEqual([
      t("world.leave"),
      t("menu.details"),
      t("menu.members"),
      t("menu.invites"),
    ]);
  });

  it("offers a player the details only", async () => {
    renderMenu(lobbyAs("player"));
    expect(await buttons()).toEqual([t("world.leave"), t("menu.details")]);
  });

  it("gives platform admins members and invite codes without membership (#185)", async () => {
    renderMenu(lobbyAs(undefined), true);
    expect(await buttons()).toEqual([
      t("world.leave"),
      t("menu.details"),
      t("menu.members"),
      t("menu.invites"),
    ]);
  });

  it("opens the members dialog for this world", async () => {
    const lobby = lobbyAs("owner");
    renderMenu(lobby);
    await buttons();
    fireEvent.click(screen.getByRole("button", { name: t("menu.members") }));
    expect(
      await screen.findByText(t("members.title", { name: "Ölmühle" })),
    ).toBeTruthy();
    expect(lobby.listMembers).toHaveBeenCalledWith("w1", 0);
  });

  it("reads the role again each time the mouse is freed (#201)", async () => {
    const lobby = lobbyAs("player");
    const { show } = renderMenu(lobby);
    expect(await buttons()).toEqual([t("world.leave"), t("menu.details")]);

    // the owner makes this player a world admin during the stay
    lobby.getWorld.mockResolvedValue({
      code: "ok",
      data: details({ role: "admin", memberId: "m-self" }),
    });
    show(false);
    expect(lobby.getWorld).toHaveBeenCalledTimes(1); // not while captured
    show(true);
    await waitFor(() =>
      expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
        t("world.leave"),
        t("menu.details"),
        t("menu.members"),
        t("menu.invites"),
      ]),
    );
    expect(lobby.getWorld).toHaveBeenCalledTimes(2);
  });

  it("leaves the world", () => {
    const { onLeave } = renderMenu(lobbyAs("player"));
    fireEvent.click(screen.getByRole("button", { name: t("world.leave") }));
    expect(onLeave).toHaveBeenCalled();
  });

  it("still lets the player leave when the details cannot be loaded", async () => {
    const lobby = fakeLobby();
    lobby.getWorld.mockResolvedValue({ code: "client.timeout" });
    renderMenu(lobby);
    await waitFor(() => expect(lobby.getWorld).toHaveBeenCalled());
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      t("world.leave"),
    ]);
  });
});
