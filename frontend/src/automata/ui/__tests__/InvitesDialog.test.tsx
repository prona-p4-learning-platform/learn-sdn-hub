import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { t } from "../../i18n/t";
import InvitesDialog from "../InvitesDialog";
import { type FakeLobby, fakeLobby } from "./fakeLobby";

const expiresAt = Date.UTC(2027, 0, 1);

function renderDialog(lobby: FakeLobby): void {
  render(
    <InvitesDialog
      open
      lobby={lobby}
      world={{ worldId: "w1", name: "Ölmühle" }}
      onClose={() => {}}
    />,
  );
}

describe("InvitesDialog (#22, #26)", () => {
  it("lists the active codes and revokes one", async () => {
    const lobby = fakeLobby();
    lobby.listInvites.mockResolvedValue({
      code: "ok",
      data: { invites: [{ code: "K7QF-2M9X-HT4PA", expiresAt }] },
    });
    renderDialog(lobby);
    const entry = await screen.findByRole("listitem", {
      name: "K7QF-2M9X-HT4PA",
    });
    fireEvent.click(
      within(entry).getByRole("button", { name: t("invites.revoke") }),
    );
    await waitFor(() =>
      expect(lobby.revokeInvite).toHaveBeenCalledWith("w1", "K7QF-2M9X-HT4PA"),
    );
    await waitFor(() => expect(lobby.listInvites).toHaveBeenCalledTimes(2));
  });

  it("creates a code valid for the chosen time", async () => {
    const lobby = fakeLobby();
    renderDialog(lobby);
    expect(await screen.findByText(t("invites.none"))).toBeTruthy();
    fireEvent.change(screen.getByLabelText(t("invites.validFor")), {
      target: { value: "24" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("invites.create") }));
    await waitFor(() =>
      expect(lobby.createInvite).toHaveBeenCalledWith("w1", 24),
    );
  });

  it("shows invite.limit (#191)", async () => {
    const lobby = fakeLobby();
    lobby.createInvite.mockResolvedValue({ code: "invite.limit" });
    renderDialog(lobby);
    await screen.findByText(t("invites.none"));
    fireEvent.click(screen.getByRole("button", { name: t("invites.create") }));
    expect(await screen.findByText(t("reason.invite.limit"))).toBeTruthy();
  });
});
