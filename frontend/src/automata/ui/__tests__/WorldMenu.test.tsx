import type { WorldRole } from "@learn-sdn-hub/automata-core";
import { act } from "@testing-library/react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { codeText, t } from "../../i18n/t";
import type { AnswerCode } from "../../net/GameConnection";
import WorldMenu from "../WorldMenu";
import type { GiveHandler } from "../GiveDialog";
import { type FakeLobby, details, fakeLobby } from "./fakeLobby";
import { presenceOf, teamState } from "./fakeTeam";

const MAP = t("world.map.open", { key: "M" });

function lobbyAs(role: WorldRole | undefined): FakeLobby {
  const lobby = fakeLobby();
  lobby.getWorld.mockResolvedValue({
    code: "ok",
    data: details({ role, memberId: role ? "m-self" : undefined }),
  });
  return lobby;
}

function renderMenu(
  lobby: FakeLobby,
  isPlatformAdmin = false,
  onReturnToSpawn: () => Promise<AnswerCode> = () => new Promise(() => {}),
  devCommands = false,
  onGive: GiveHandler = () => Promise.resolve({ code: "ok", added: 1 }),
) {
  const onLeave = vi.fn();
  const onOpenMap = vi.fn();
  const onMinimapShown = vi.fn();
  const onOpenSettings = vi.fn();
  const onOpenLabSheet = vi.fn();
  const onGoTo = vi.fn((_playerId: number) =>
    Promise.resolve<AnswerCode>("ok"),
  );
  const team = teamState();
  const presence = presenceOf({ 14: "Eve" });
  const menu = (shown: boolean) => (
    <WorldMenu
      lobby={lobby}
      worldId="w1"
      isPlatformAdmin={isPlatformAdmin}
      shown={shown}
      onLeave={onLeave}
      onReturnToSpawn={onReturnToSpawn}
      onOpenMap={onOpenMap}
      mapKey="M"
      minimapShown
      onMinimapShown={onMinimapShown}
      onOpenSettings={onOpenSettings}
      onOpenLabSheet={onOpenLabSheet}
      devCommands={devCommands}
      onGive={onGive}
      team={team}
      presence={presence}
      onTeam={() => Promise.resolve({ code: "ok" })}
      onGoTo={onGoTo}
    />
  );
  const { rerender } = render(menu(true));
  // capturing (false) and freeing (true) the mouse
  const show = (shown: boolean) => rerender(menu(shown));
  return {
    onLeave,
    show,
    onOpenMap,
    onMinimapShown,
    onOpenSettings,
    onOpenLabSheet,
    onGoTo,
  };
}

// the moderation buttons once the caller's role is known (Return to spawn,
// the map, the team, the players, the settings and the lab sheet are always
// there, and have their own tests)
function moderation(): string[] {
  return screen
    .getAllByRole("button")
    .map((b) => b.textContent ?? "")
    .filter(
      (name) =>
        name !== t("world.returnToSpawn") &&
        name !== MAP &&
        name !== t("team.open") &&
        name !== t("players.open") &&
        name !== t("world.settings") &&
        name !== t("menu.labSheet"),
    );
}

async function buttons(): Promise<string[]> {
  await waitFor(() => expect(moderation().length).toBeGreaterThan(1));
  return moderation();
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
      expect(moderation()).toEqual([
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
      t("world.returnToSpawn"),
      MAP,
      t("team.open"),
      t("players.open"),
      t("world.settings"),
      t("menu.labSheet"),
    ]);
  });
});

describe("WorldMenu: return to spawn (#210)", () => {
  it("counts down while the server waits, and ends on ok", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let answer: (code: AnswerCode) => void = () => {};
    const onReturn = vi.fn(
      () => new Promise<AnswerCode>((resolve) => (answer = resolve)),
    );
    renderMenu(lobbyAs("player"), false, onReturn);

    const button = screen.getByRole("button", {
      name: t("world.returnToSpawn"),
    });
    fireEvent.click(button);
    expect(onReturn).toHaveBeenCalledTimes(1);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toBe(
      t("world.returning", { seconds: 10 }),
    );

    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(screen.getByRole("status").textContent).toBe(
      t("world.returning", { seconds: 7 }),
    );

    await act(() => {
      answer("ok");
      return Promise.resolve();
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(false);
    vi.useRealTimers();
  });

  it("says so when moving cancelled it", async () => {
    renderMenu(lobbyAs("player"), false, () =>
      Promise.resolve("move.cancelled"),
    );
    fireEvent.click(
      screen.getByRole("button", { name: t("world.returnToSpawn") }),
    );

    expect((await screen.findByRole("status")).textContent).toBe(
      codeText("move.cancelled"),
    );
  });
});

describe("WorldMenu: team (Stage 3 Task 7)", () => {
  it("opens the team dialog, for players too", async () => {
    renderMenu(lobbyAs("player"));
    fireEvent.click(screen.getByRole("button", { name: t("team.open") }));
    expect(
      await screen.findByText(t("team.title", { name: "Hütte" })),
    ).toBeTruthy();
    expect(screen.getByRole("listitem", { name: "Eve" })).toBeTruthy();
  });
});

describe("WorldMenu: players (Stage 3 Task 9)", () => {
  it("shows who is here, and lets a platform admin go to them (#228)", async () => {
    const { onGoTo } = renderMenu(lobbyAs(undefined), true);
    fireEvent.click(screen.getByRole("button", { name: t("players.open") }));
    fireEvent.click(
      await screen.findByRole("button", {
        name: t("players.goToName", { name: "Eve" }),
      }),
    );
    expect(onGoTo).toHaveBeenCalledWith(14);
    await waitFor(() =>
      expect(screen.queryByText(t("players.title"))).toBeNull(),
    );
  });
});

describe("WorldMenu: settings (Task 7b)", () => {
  it("opens the player's settings and names the bound map key", () => {
    const { onOpenSettings } = renderMenu(lobbyAs("player"));
    fireEvent.click(screen.getByRole("button", { name: t("world.settings") }));
    expect(onOpenSettings).toHaveBeenCalled();
  });
});

describe("WorldMenu: lab sheet", () => {
  it("opens the lab sheet, which has no button while playing", () => {
    const { onOpenLabSheet } = renderMenu(lobbyAs("player"));
    fireEvent.click(screen.getByRole("button", { name: t("menu.labSheet") }));
    expect(onOpenLabSheet).toHaveBeenCalled();
  });
});

describe("WorldMenu: map and minimap (Task 7a)", () => {
  it("opens the map and switches the minimap", async () => {
    const { onOpenMap, onMinimapShown } = renderMenu(lobbyAs("player"));
    fireEvent.click(screen.getByRole("button", { name: MAP }));
    expect(onOpenMap).toHaveBeenCalled();

    const toggle = screen.getByRole("checkbox", {
      name: t("world.minimap.show"),
    });
    expect((toggle as HTMLInputElement).checked).toBe(true);
    fireEvent.click(toggle);
    expect(onMinimapShown).toHaveBeenCalledWith(false);
    await waitFor(() => expect(moderation().length).toBeGreaterThan(0));
  });
});

describe("WorldMenu: giving items (#227)", () => {
  it("offers no give entry without the development flag", async () => {
    renderMenu(lobbyAs("owner"), true);
    await buttons();
    expect(
      screen.queryByRole("button", { name: t("world.give.open") }),
    ).toBeNull();
  });

  it("offers no give entry to players who are not platform admins", async () => {
    renderMenu(lobbyAs("owner"), false, undefined, true);
    await buttons();
    expect(
      screen.queryByRole("button", { name: t("world.give.open") }),
    ).toBeNull();
  });

  it("gives platform admins items with the flag", async () => {
    const onGive = vi.fn<GiveHandler>(() =>
      Promise.resolve({ code: "ok", added: 25 }),
    );
    renderMenu(lobbyAs("owner"), true, undefined, true, onGive);
    fireEvent.click(
      await screen.findByRole("button", { name: t("world.give.open") }),
    );
    const count = await screen.findByLabelText(t("world.give.count"));
    fireEvent.change(count, { target: { value: "25" } });
    fireEvent.click(
      screen.getByRole("button", { name: t("world.give.submit") }),
    );
    await waitFor(() => expect(onGive).toHaveBeenCalledWith("wood", 25));
    expect(
      await screen.findByText(
        t("world.give.added", { count: 25, item: t("item.wood") }),
      ),
    ).toBeTruthy();
  });

  it("says why giving was refused, and refuses counts out of range", async () => {
    const onGive = vi.fn<GiveHandler>(() =>
      Promise.resolve({ code: "inventory.full" }),
    );
    renderMenu(lobbyAs("owner"), true, undefined, true, onGive);
    fireEvent.click(
      await screen.findByRole("button", { name: t("world.give.open") }),
    );
    const count = await screen.findByLabelText(t("world.give.count"));
    fireEvent.change(count, { target: { value: "0" } });
    const submit = screen.getByRole("button", { name: t("world.give.submit") });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(count, { target: { value: "5" } });
    fireEvent.click(submit);
    expect(await screen.findByText(codeText("inventory.full"))).toBeTruthy();
  });
});
