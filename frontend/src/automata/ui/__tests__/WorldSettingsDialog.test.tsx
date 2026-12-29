import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import WorldSettingsDialog from "../WorldSettingsDialog";
import { type FakeLobby, details, fakeLobby } from "./fakeLobby";

function renderDialog(lobby: FakeLobby) {
  const onChanged = vi.fn();
  render(
    <WorldSettingsDialog
      open
      lobby={lobby}
      worldId="w1"
      onClose={() => {}}
      onChanged={onChanged}
    />,
  );
  return { onChanged };
}

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(label);
}

describe("WorldSettingsDialog (#44, #87, #139, #146)", () => {
  it("shows the fixed generation settings", async () => {
    renderDialog(fakeLobby());
    expect(await screen.findByText("42")).toBeTruthy(); // the seed
    expect(screen.getByText(t("settings.fixed"))).toBeTruthy();
  });

  it("lets the owner change settings and sends only what changed", async () => {
    const lobby = fakeLobby();
    const { onChanged } = renderDialog(lobby);
    await screen.findByText("42");
    fireEvent.change(field(t("settings.maxPlayers")), {
      target: { value: "8" },
    });
    fireEvent.change(field(t("settings.perTeam")), {
      target: { value: "5000" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("common.save") }));

    await waitFor(() =>
      expect(lobby.updateWorldSettings).toHaveBeenCalledWith("w1", {
        maxPlayers: 8,
        buildingLimits: { perTeam: 5000 },
      }),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("switches the world chat off (#107)", async () => {
    const lobby = fakeLobby();
    renderDialog(lobby);
    await screen.findByText("42");
    const chat = field(t("settings.worldChat"));
    expect(chat.value).toBe("on");
    fireEvent.change(chat, { target: { value: "off" } });
    fireEvent.click(screen.getByRole("button", { name: t("common.save") }));
    await waitFor(() =>
      expect(lobby.updateWorldSettings).toHaveBeenCalledWith("w1", {
        worldChat: false,
      }),
    );
  });

  it("refuses a number out of range without sending", async () => {
    const lobby = fakeLobby();
    renderDialog(lobby);
    await screen.findByText("42");
    fireEvent.change(field(t("settings.maxPlayers")), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("common.save") }));
    expect(
      screen.getByText(t("settings.wholeNumber", { min: 1, max: 65535 })),
    ).toBeTruthy();
    expect(lobby.updateWorldSettings).not.toHaveBeenCalled();
  });

  it("is read-only for anyone but the owner", async () => {
    const lobby = fakeLobby();
    lobby.getWorld.mockResolvedValue({
      code: "ok",
      data: details({ role: "admin", memberId: "m-admin" }),
    });
    renderDialog(lobby);
    await screen.findByText("42");
    expect(field(t("settings.maxPlayers")).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: t("common.save") })).toBeNull();
    expect(
      screen.queryByRole("button", { name: t("settings.delete") }),
    ).toBeNull();
  });

  it("deletes only with the world's name typed (#44)", async () => {
    const lobby = fakeLobby();
    const { onChanged } = renderDialog(lobby);
    await screen.findByText("42");
    fireEvent.click(screen.getByRole("button", { name: t("settings.delete") }));
    const confirm = screen.getByRole("button", { name: t("common.confirm") });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(field(t("settings.deleteName")), {
      target: { value: "Ölmühle" },
    });
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(lobby.deleteWorld).toHaveBeenCalledWith("w1", "Ölmühle"),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});
