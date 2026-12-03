import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import DisplayNameDialog from "../DisplayNameDialog";
import { type FakeLobby, fakeLobby } from "./fakeLobby";

function renderDialog(lobby: FakeLobby = fakeLobby(), initialName = "alice") {
  const onSaved = vi.fn();
  render(
    <DisplayNameDialog
      open
      lobby={lobby}
      initialName={initialName}
      onClose={() => {}}
      onSaved={onSaved}
    />,
  );
  return { lobby, onSaved };
}

function save(): void {
  fireEvent.click(screen.getByRole("button", { name: t("common.save") }));
}

describe("DisplayNameDialog (#108, #190)", () => {
  it("suggests the username and says who sees what", () => {
    renderDialog();
    expect(
      screen.getByLabelText<HTMLInputElement>(t("displayName.label")).value,
    ).toBe("alice");
    expect(screen.getByText(t("displayName.explain"))).toBeTruthy();
  });

  it("saves a valid name", async () => {
    const { lobby, onSaved } = renderDialog();
    fireEvent.change(screen.getByLabelText(t("displayName.label")), {
      target: { value: "Jürgen O'Neil" },
    });
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Jürgen O'Neil"));
    expect(lobby.setDisplayName).toHaveBeenCalledWith("Jürgen O'Neil");
  });

  it("refuses a name that breaks the rules without sending it", () => {
    const { lobby } = renderDialog(fakeLobby(), "alice@example.org");
    save();
    expect(screen.getByText(t("reason.name.invalid"))).toBeTruthy();
    expect(lobby.setDisplayName).not.toHaveBeenCalled();
  });

  it("shows the server's answer when it refuses", async () => {
    const lobby = fakeLobby();
    lobby.setDisplayName.mockResolvedValue({ code: "rate.limited" });
    const { onSaved } = renderDialog(lobby);
    save();
    expect(await screen.findByText(t("reason.rate.limited"))).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
