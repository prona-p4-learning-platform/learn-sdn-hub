import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { codeText, t } from "../../i18n/t";
import type { AnswerCode } from "../../net/GameConnection";
import PlayersDialog from "../PlayersDialog";
import { presenceOf } from "./fakeTeam";

// who is in the world, and going to them (Stage 3 Task 9, #228)

function renderDialog(isPlatformAdmin: boolean, answer: AnswerCode = "ok") {
  const onGoTo = vi.fn((_playerId: number) => Promise.resolve(answer));
  const onClose = vi.fn();
  render(
    <PlayersDialog
      open
      presence={presenceOf({ 14: "Eve", 12: "Bob" })}
      you="Ada"
      isPlatformAdmin={isPlatformAdmin}
      onGoTo={onGoTo}
      onClose={onClose}
    />,
  );
  return { onGoTo, onClose };
}

const goTo = (name: string) =>
  screen.getByRole("button", { name: t("players.goToName", { name }) });

describe("PlayersDialog", () => {
  it("lists everyone in the world, the player first", () => {
    renderDialog(false);
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual([`Ada${t("members.you")}`, "Bob", "Eve"]);
  });

  it("offers Go to to platform admins only", () => {
    renderDialog(false);
    expect(screen.queryByText(t("players.goTo"))).toBeNull();
  });

  it("goes to a player and closes", async () => {
    const { onGoTo, onClose } = renderDialog(true);
    // not to oneself
    expect(screen.getAllByText(t("players.goTo"))).toHaveLength(2);
    fireEvent.click(goTo("Eve"));
    expect(onGoTo).toHaveBeenCalledWith(14);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("says why it did not work", async () => {
    const { onClose } = renderDialog(true, "player.noRoom");
    fireEvent.click(goTo("Bob"));
    expect(await screen.findByText(codeText("player.noRoom"))).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
