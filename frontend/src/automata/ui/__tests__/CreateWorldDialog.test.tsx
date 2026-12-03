import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import CreateWorldDialog from "../CreateWorldDialog";
import { type FakeLobby, fakeLobby } from "./fakeLobby";

function renderDialog(lobby: FakeLobby = fakeLobby()) {
  const onCreated = vi.fn();
  render(
    <CreateWorldDialog
      open
      lobby={lobby}
      onClose={() => {}}
      onCreated={onCreated}
    />,
  );
  return { lobby, onCreated };
}

function select(label: string): HTMLSelectElement {
  return screen.getByLabelText(label);
}

function type(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function openAdvanced(): void {
  fireEvent.click(screen.getByRole("button", { name: t("create.advanced") }));
}

function create(): void {
  fireEvent.click(screen.getByRole("button", { name: t("common.create") }));
}

describe("CreateWorldDialog presets (#45, #189)", () => {
  it("starts with Standard and the defaults", () => {
    renderDialog();
    openAdvanced();
    expect(
      screen
        .getByRole("button", { name: t("preset.standard") })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(select(t("setting.worldSize")).value).toBe("1");
    expect(select(t("setting.deposits")).value).toBe("1");
    expect(select(t("setting.surfaceResources")).value).toBe("1");
  });

  it("sets deposits and surface resources from a preset, nothing else", () => {
    renderDialog();
    openAdvanced();
    fireEvent.change(select(t("setting.worldSize")), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("preset.scarce") }));
    expect(select(t("setting.deposits")).value).toBe("0");
    expect(select(t("setting.surfaceResources")).value).toBe("0");
    expect(select(t("setting.worldSize")).value).toBe("2");

    fireEvent.click(
      screen.getByRole("button", { name: t("preset.plentiful") }),
    );
    expect(select(t("setting.deposits")).value).toBe("2");
    expect(select(t("setting.surfaceResources")).value).toBe("2");
  });

  it("shows Custom when the advanced settings match no preset", () => {
    renderDialog();
    openAdvanced();
    fireEvent.change(select(t("setting.deposits")), { target: { value: "2" } });
    expect(screen.getByText(t("presetHint.custom"))).toBeTruthy();
    for (const preset of ["standard", "scarce", "plentiful"] as const) {
      expect(
        screen
          .getByRole("button", { name: t(`preset.${preset}`) })
          .getAttribute("aria-pressed"),
      ).toBe("false");
    }
  });
});

describe("CreateWorldDialog sending", () => {
  it("sends name, visibility and every generation setting", async () => {
    const { lobby, onCreated } = renderDialog();
    type(t("create.name"), "Ölmühle");
    fireEvent.click(screen.getByLabelText(t("visibility.public")));
    fireEvent.click(screen.getByRole("button", { name: t("preset.scarce") }));
    create();

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("new-world"));
    expect(lobby.createWorld).toHaveBeenCalledWith("Ölmühle", "public", {
      worldSize: 1,
      relief: 1,
      biomeSize: 1,
      deposits: 0,
      surfaceResources: 0,
    });
  });

  it.each([
    ["12345", 12345],
    ["4294967295", 4294967295],
    ["4294967296", "4294967296"], // above u32: hashed as text
    ["-5", "-5"],
    ["Ölmühle 7", "Ölmühle 7"],
    ["  42  ", 42],
  ])("sends the seed %j as %j", async (typed, sent) => {
    const { lobby } = renderDialog();
    type(t("create.name"), "Seeded");
    openAdvanced();
    type(t("setting.seed"), typed);
    create();
    await waitFor(() => expect(lobby.createWorld).toHaveBeenCalled());
    expect(lobby.createWorld.mock.calls[0][2].seed).toBe(sent);
  });

  it("sends no seed when the field is empty (random)", async () => {
    const { lobby } = renderDialog();
    type(t("create.name"), "Random");
    create();
    await waitFor(() => expect(lobby.createWorld).toHaveBeenCalled());
    expect("seed" in lobby.createWorld.mock.calls[0][2]).toBe(false);
  });
});

describe("CreateWorldDialog checks", () => {
  it("refuses a name that breaks the character rules (#190)", () => {
    const { lobby } = renderDialog();
    type(t("create.name"), "Bad  name");
    create();
    expect(screen.getByText(t("reason.name.invalid"))).toBeTruthy();
    expect(lobby.createWorld).not.toHaveBeenCalled();
  });

  it("refuses a seed text longer than core allows", () => {
    const { lobby } = renderDialog();
    type(t("create.name"), "Long seed");
    openAdvanced();
    type(t("setting.seed"), "x".repeat(65));
    create();
    expect(
      screen.getByText(t("setting.seedTooLong", { max: 64 })),
    ).toBeTruthy();
    expect(lobby.createWorld).not.toHaveBeenCalled();
  });

  it.each(["settings.limit", "world.limit"] as const)(
    "shows the server's %s",
    async (code) => {
      const lobby = fakeLobby();
      lobby.createWorld.mockResolvedValue({ code });
      const { onCreated } = renderDialog(lobby);
      type(t("create.name"), "Too big");
      create();
      expect(await screen.findByText(t(`reason.${code}`))).toBeTruthy();
      expect(onCreated).not.toHaveBeenCalled();
    },
  );
});
