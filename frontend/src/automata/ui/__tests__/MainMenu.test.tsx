import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import MainMenu, { type MainMenuProps } from "../MainMenu";
import { type FakeLobby, fakeLobby, summary } from "./fakeLobby";

function renderMenu(
  lobby: FakeLobby,
  props: Partial<MainMenuProps> = {},
): { onEnter: ReturnType<typeof vi.fn> } {
  const onEnter = vi.fn();
  render(
    <MainMenu
      lobby={lobby}
      isPlatformAdmin={false}
      canEnter={true}
      onEnter={onEnter}
      onOpenDisplayName={() => {}}
      onOpenSettings={() => {}}
      {...props}
    />,
  );
  return { onEnter };
}

async function row(name: string): Promise<HTMLElement> {
  return screen.findByRole("listitem", { name });
}

async function openActions(name: string): Promise<string[]> {
  fireEvent.click(
    await screen.findByRole("button", {
      name: t("menu.worldActions", { name }),
    }),
  );
  const items = await screen.findAllByRole("menuitem");
  return items.map((item) => item.textContent ?? "");
}

describe("MainMenu", () => {
  it("opens the player's settings (Task 7b)", () => {
    const onOpenSettings = vi.fn();
    renderMenu(fakeLobby(), { onOpenSettings });
    fireEvent.click(
      screen.getByRole("button", { name: t("menu.userSettings") }),
    );
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it("shows the four entries (GDD section 4)", async () => {
    renderMenu(fakeLobby());
    expect(screen.getByRole("tab", { name: t("menu.myWorlds") })).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: t("menu.publicWorlds") }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: t("menu.joinWithCode") }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: t("menu.createWorld") }),
    ).toBeTruthy();
    expect(await screen.findByText(t("menu.noWorldsMine"))).toBeTruthy();
  });

  it("lists my worlds with name, players and preset", async () => {
    const lobby = fakeLobby();
    lobby.listWorlds.mockResolvedValue({
      code: "ok",
      worlds: [summary({ preset: "scarce", role: "player" })],
    });
    renderMenu(lobby);

    const world = await row("Ölmühle");
    expect(within(world).getByText("Ölmühle")).toBeTruthy();
    expect(
      within(world).getByText(t("menu.players", { count: 3, max: 32 })),
    ).toBeTruthy();
    expect(within(world).getByText(t("preset.scarce"))).toBeTruthy();
    expect(lobby.listWorlds).toHaveBeenCalledWith("mine");
  });

  it("lists public worlds on their tab", async () => {
    const lobby = fakeLobby();
    lobby.listWorlds.mockImplementation((scope) =>
      Promise.resolve({
        code: "ok",
        worlds:
          scope === "public"
            ? [
                summary({
                  worldId: "p1",
                  name: "Open Plains",
                  preset: "custom",
                }),
              ]
            : [],
      }),
    );
    renderMenu(lobby);
    fireEvent.click(screen.getByRole("tab", { name: t("menu.publicWorlds") }));

    const world = await row("Open Plains");
    expect(within(world).getByText(t("preset.custom"))).toBeTruthy();
    expect(lobby.listWorlds).toHaveBeenCalledWith("public");
  });

  it("calls onEnter with the world's id", async () => {
    const lobby = fakeLobby();
    lobby.listWorlds.mockResolvedValue({
      code: "ok",
      worlds: [summary({ worldId: "w7", role: "player" })],
    });
    const { onEnter } = renderMenu(lobby);
    fireEvent.click(
      within(await row("Ölmühle")).getByRole("button", {
        name: t("menu.enter"),
      }),
    );
    expect(onEnter).toHaveBeenCalledWith("w7");
  });

  it("disables entering without WebGPU", async () => {
    const lobby = fakeLobby();
    lobby.listWorlds.mockResolvedValue({
      code: "ok",
      worlds: [summary({ role: "player" })],
    });
    const { onEnter } = renderMenu(lobby, { canEnter: false });
    const enter = within(await row("Ölmühle")).getByRole("button", {
      name: t("menu.enter"),
    });
    expect((enter as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(enter);
    expect(onEnter).not.toHaveBeenCalled();
  });

  it("offers settings, members and invites by role", async () => {
    const lobby = fakeLobby();
    lobby.listWorlds.mockResolvedValue({
      code: "ok",
      worlds: [
        summary({ worldId: "a", name: "Owned", role: "owner" }),
        summary({ worldId: "b", name: "Moderated", role: "admin" }),
        summary({ worldId: "c", name: "Played", role: "player" }),
      ],
    });
    renderMenu(lobby);

    expect(await openActions("Owned")).toEqual([
      t("menu.settings"),
      t("menu.members"),
      t("menu.invites"),
    ]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    expect(await openActions("Moderated")).toEqual([
      t("menu.details"),
      t("menu.members"),
      t("menu.invites"),
      t("menu.quit"),
    ]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    expect(await openActions("Played")).toEqual([
      t("menu.details"),
      t("menu.quit"),
    ]);
  });

  it("gives platform admins members and invites in public worlds (#185)", async () => {
    const lobby = fakeLobby();
    lobby.listWorlds.mockImplementation((scope) =>
      Promise.resolve({
        code: "ok",
        worlds: scope === "public" ? [summary({ name: "Open Plains" })] : [],
      }),
    );
    renderMenu(lobby, { isPlatformAdmin: true });
    fireEvent.click(screen.getByRole("tab", { name: t("menu.publicWorlds") }));
    expect(await openActions("Open Plains")).toEqual([
      t("menu.details"),
      t("menu.members"),
      t("menu.invites"),
    ]);
  });

  it("offers no actions to a player in a public world", async () => {
    const lobby = fakeLobby();
    lobby.listWorlds.mockImplementation((scope) =>
      Promise.resolve({
        code: "ok",
        worlds: scope === "public" ? [summary({ name: "Open Plains" })] : [],
      }),
    );
    renderMenu(lobby);
    fireEvent.click(screen.getByRole("tab", { name: t("menu.publicWorlds") }));
    await row("Open Plains");
    expect(
      screen.queryByRole("button", {
        name: t("menu.worldActions", { name: "Open Plains" }),
      }),
    ).toBeNull();
  });

  it("shows a deleted world with its purge date and lets the owner restore it (#188)", async () => {
    const lobby = fakeLobby();
    lobby.listWorlds.mockResolvedValue({
      code: "ok",
      worlds: [summary({ role: "owner", purgeAt: Date.UTC(2027, 0, 8) })],
    });
    renderMenu(lobby);
    const world = await row("Ölmühle");
    expect(
      within(world).queryByRole("button", { name: t("menu.enter") }),
    ).toBeNull();
    fireEvent.click(
      within(world).getByRole("button", { name: t("menu.restore") }),
    );
    await waitFor(() => expect(lobby.restoreWorld).toHaveBeenCalledWith("w1"));
    await waitFor(() => expect(lobby.listWorlds).toHaveBeenCalledTimes(2));
  });

  it("shows the reason it got, e.g. after a kick (#187)", () => {
    renderMenu(fakeLobby(), { notice: "world.kicked" });
    expect(screen.getByText(t("reason.world.kicked"))).toBeTruthy();
  });

  it("shows the reason when a list cannot be loaded", async () => {
    const lobby = fakeLobby();
    lobby.listWorlds.mockResolvedValue({ code: "client.timeout", worlds: [] });
    renderMenu(lobby);
    expect(await screen.findByText(t("client.timeout"))).toBeTruthy();
  });
});
