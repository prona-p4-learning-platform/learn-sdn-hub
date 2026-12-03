import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import JoinWithCodeDialog from "../JoinWithCodeDialog";
import { type FakeLobby, fakeLobby } from "./fakeLobby";

function renderDialog(lobby: FakeLobby = fakeLobby()) {
  const onJoined = vi.fn();
  render(
    <JoinWithCodeDialog
      open
      lobby={lobby}
      onClose={() => {}}
      onJoined={onJoined}
    />,
  );
  return { lobby, onJoined };
}

function join(code: string): void {
  fireEvent.change(screen.getByLabelText(t("join.code")), {
    target: { value: code },
  });
  fireEvent.click(screen.getByRole("button", { name: t("common.join") }));
}

describe("JoinWithCodeDialog (#22, #26)", () => {
  it("says who can see the username (#108)", () => {
    renderDialog();
    expect(screen.getByText(t("join.usernameNote"))).toBeTruthy();
  });

  it("joins with the typed code and reports the world", async () => {
    const { lobby, onJoined } = renderDialog();
    join(" k7qf-2m9x-ht4pa ");
    await waitFor(() => expect(onJoined).toHaveBeenCalledWith("joined-world"));
    expect(lobby.joinWithCode).toHaveBeenCalledWith("k7qf-2m9x-ht4pa");
  });

  it.each(["invite.expired", "invite.invalid", "world.banned"] as const)(
    "shows the text for %s",
    async (code) => {
      const lobby = fakeLobby();
      lobby.joinWithCode.mockResolvedValue({ code });
      const { onJoined } = renderDialog(lobby);
      join("K7QF-2M9X-HT4PA");
      expect(await screen.findByText(t(`reason.${code}`))).toBeTruthy();
      expect(onJoined).not.toHaveBeenCalled();
    },
  );

  it("does not send what cannot be a code", () => {
    const { lobby } = renderDialog();
    join("not a code!");
    expect(screen.getByText(t("reason.invite.invalid"))).toBeTruthy();
    expect(lobby.joinWithCode).not.toHaveBeenCalled();
  });
});
