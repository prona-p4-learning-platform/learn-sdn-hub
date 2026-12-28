import type { TeamView } from "@learn-sdn-hub/automata-core";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import TeamDialog from "../TeamDialog";
import type { TeamHandler } from "../TeamInvite";
import { presenceOf, preview, teamState, teamView } from "./fakeTeam";

// the team dialog (Stage 3 Task 7): members and roles, inviting, and what
// leaving costs (#27, #33, #68, #97, #242)

function renderDialog(
  view: Partial<TeamView> = {},
  onTeam: TeamHandler = () => Promise.resolve({ code: "ok" }),
) {
  const team = teamState(view);
  const presence = presenceOf({ 12: "Bob", 14: "Eve" });
  const handler = vi.fn(onTeam);
  const onClose = vi.fn();
  render(
    <TeamDialog
      open
      team={team}
      presence={presence}
      onTeam={handler}
      onClose={onClose}
    />,
  );
  return { team, presence, onTeam: handler, onClose };
}

const entry = (name: string) => screen.getByRole("listitem", { name });
const actions = (name: string): string[] =>
  within(entry(name))
    .queryAllByRole("button")
    .map((button) => button.textContent ?? "");
const press = (name: string, within_?: HTMLElement) =>
  fireEvent.click(
    (within_ ? within(within_) : screen).getByRole("button", { name }),
  );

describe("TeamDialog members", () => {
  it("lists the members with their roles and who is away", () => {
    renderDialog();
    expect(screen.getByText(t("team.title", { name: "Hütte" }))).toBeTruthy();
    expect(within(entry("Ada")).getByText(t("team.role.owner"))).toBeTruthy();
    expect(within(entry("Ada")).getByText(t("members.you"))).toBeTruthy();
    expect(within(entry("Bob")).getByText(t("team.role.admin"))).toBeTruthy();
    expect(within(entry("Bob")).queryByText(t("team.away"))).toBeNull();
    expect(within(entry("Carol")).getByText(t("team.away"))).toBeTruthy();
  });

  it("offers each role what it may do (#97)", () => {
    renderDialog();
    expect(actions("Ada")).toEqual([]);
    expect(actions("Bob")).toEqual([t("team.makeMember"), t("team.remove")]);
    expect(actions("Carol")).toEqual([t("team.makeAdmin"), t("team.remove")]);
  });

  it("lets an admin remove members, but not rename", () => {
    renderDialog({ you: 2 });
    expect(actions("Ada")).toEqual([]);
    expect(actions("Bob")).toEqual([]);
    expect(actions("Carol")).toEqual([t("team.remove")]);
    expect(screen.queryByLabelText(t("team.name"))).toBeNull();
  });

  it("offers a member only leaving", () => {
    renderDialog({ you: 3 });
    for (const name of ["Ada", "Bob", "Carol"]) {
      expect(actions(name)).toEqual([]);
    }
    expect(screen.queryByText(t("team.invitePlayers"))).toBeNull();
    expect(screen.getByRole("button", { name: t("team.leave") })).toBeTruthy();
  });

  it("appoints admins at once and removes after asking", async () => {
    const { onTeam } = renderDialog();
    press(t("team.makeAdmin"), entry("Carol"));
    expect(onTeam).toHaveBeenLastCalledWith({
      op: "setRole",
      memberId: 3,
      role: "admin",
    });
    press(t("team.remove"), entry("Bob"));
    expect(onTeam).toHaveBeenCalledTimes(1);
    press(t("common.confirm"));
    await waitFor(() =>
      expect(onTeam).toHaveBeenLastCalledWith({ op: "remove", memberId: 2 }),
    );
  });

  it("renames the team, but not to a name that breaks the rules (#190)", async () => {
    const { onTeam } = renderDialog();
    const field = screen.getByLabelText(t("team.name"));
    const save = () =>
      screen.getByRole<HTMLButtonElement>("button", { name: t("team.rename") });
    expect(save().disabled).toBe(true);
    fireEvent.change(field, { target: { value: "Hütte  2" } });
    expect(save().disabled).toBe(true);
    expect(screen.getByText(t("reason.name.invalid"))).toBeTruthy();
    fireEvent.change(field, { target: { value: "Schmiede" } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(onTeam).toHaveBeenCalledWith({ op: "rename", name: "Schmiede" }),
    );
  });

  it("follows the server's next view", () => {
    const { team } = renderDialog();
    act(() =>
      team.receive(
        teamView({ members: teamView().members.slice(0, 2) }),
        performance.now(),
      ),
    );
    expect(screen.queryByRole("listitem", { name: "Carol" })).toBeNull();
  });
});

describe("TeamDialog invitations (#46, #242)", () => {
  it("invites players in the world who are not in the team", async () => {
    const { onTeam, presence } = renderDialog();
    expect(actions("Eve")).toEqual([t("team.invite")]);
    press(t("team.invite"), entry("Eve"));
    await waitFor(() =>
      expect(onTeam).toHaveBeenCalledWith({ op: "invite", playerId: 14 }),
    );
    // one leaves the world
    act(() => presence.receive({ type: "PlayerLeft", playerId: 14 }, 0));
    expect(screen.queryByRole("listitem", { name: "Eve" })).toBeNull();
    expect(screen.getByText(t("team.nobody"))).toBeTruthy();
  });

  it("shows how long an open invitation lasts instead", () => {
    renderDialog({ invited: [{ playerId: 14, expiresInMs: 125_000 }] });
    expect(actions("Eve")).toEqual([]);
    expect(
      within(entry("Eve")).getByText(t("team.invited", { time: "2:05" })),
    ).toBeTruthy();
  });

  it("explains a refusal (#243)", async () => {
    renderDialog({}, () => Promise.resolve({ code: "team.inTeam" }));
    press(t("team.invite"), entry("Eve"));
    expect(await screen.findByText(t("reason.team.inTeam"))).toBeTruthy();
  });

  it("explains a solo team, which cannot be left", () => {
    renderDialog({ solo: true, members: teamView().members.slice(0, 1) });
    expect(screen.getByText(t("team.soloHelp"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: t("team.leave") })).toBeNull();
    expect(actions("Eve")).toEqual([t("team.invite")]);
  });
});

describe("TeamDialog leaving (#33, #37, #68)", () => {
  const answering =
    (rest: Parameters<typeof preview>[0]): TeamHandler =>
    (op) =>
      Promise.resolve(
        op.op === "leave" && !op.confirm
          ? { code: "team.confirm", preview: preview(rest) }
          : { code: "ok" },
      );

  it("names what a member leaves behind before leaving", async () => {
    const { onTeam, onClose } = renderDialog(
      { you: 3 },
      answering({ staying: 12, chests: 2, phases: [1] }),
    );
    press(t("team.leave"));
    for (const text of [
      t("team.leave.staying", { count: 12 }),
      t("team.leave.chests", { count: 2 }),
      t("team.leave.phases", { phases: "1" }),
      t("team.leave.keeps"),
    ]) {
      expect(await screen.findByText(text)).toBeTruthy();
    }
    expect(onTeam).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText(t("team.leave.successor"))).toBeNull();
    press(t("team.leave"));
    await waitFor(() =>
      expect(onTeam).toHaveBeenLastCalledWith({ op: "leave", confirm: true }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("asks an owner for a successor among the admins", async () => {
    const { onTeam } = renderDialog({}, answering({ staying: 3 }));
    press(t("team.leave"));
    const select = await screen.findByLabelText(t("team.leave.successor"));
    expect(select.textContent).toBe(t("team.leave.random"));
    fireEvent.mouseDown(select);
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual([t("team.leave.random"), "Bob"]);
    fireEvent.click(screen.getByRole("option", { name: "Bob" }));
    press(t("team.leave"));
    await waitFor(() =>
      expect(onTeam).toHaveBeenLastCalledWith({
        op: "leave",
        confirm: true,
        successor: 2,
      }),
    );
  });

  it("says when leaving disbands the team", async () => {
    const [ada, , carol] = teamView().members;
    const { onTeam } = renderDialog(
      { members: [ada, carol] },
      answering({ disbands: true, returning: 5, staying: 4 }),
    );
    press(t("team.leave"));
    for (const text of [
      t("team.leave.disbands"),
      t("team.leave.returning", { count: 5 }),
      t("team.leave.others", { count: 4 }),
    ]) {
      expect(await screen.findByText(text)).toBeTruthy();
    }
    expect(screen.queryByLabelText(t("team.leave.successor"))).toBeNull();
    press(t("team.leave.disband"));
    await waitFor(() =>
      expect(onTeam).toHaveBeenLastCalledWith({ op: "leave", confirm: true }),
    );
  });
});
