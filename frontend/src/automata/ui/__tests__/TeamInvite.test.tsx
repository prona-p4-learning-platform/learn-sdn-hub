import type { TeamView } from "@learn-sdn-hub/automata-core";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import TeamInvite, { type TeamHandler } from "../TeamInvite";
import { preview, teamState, teamView } from "./fakeTeam";

// the invitation's banner and the team's news (Stage 3 Task 7, #68, #244)

const invites = [
  { teamId: 9, team: "Schmiede", from: "Dora", expiresInMs: 240_000 },
];

function renderBanner(
  view: Partial<TeamView>,
  mouseFree = true,
  onTeam: TeamHandler = () => Promise.resolve({ code: "ok" }),
) {
  const team = teamState(view);
  const handler = vi.fn(onTeam);
  const banner = (free: boolean) => (
    <TeamInvite team={team} mouseFree={free} onTeam={handler} />
  );
  const { rerender } = render(banner(mouseFree));
  return { team, onTeam: handler, free: () => rerender(banner(true)) };
}

const accept = () =>
  fireEvent.click(
    screen.getByRole("button", { name: t("team.invite.accept") }),
  );
const text = t("team.invite.text", {
  from: "Dora",
  team: "Schmiede",
  time: "4:00",
});

afterEach(() => vi.useRealTimers());

describe("TeamInvite", () => {
  it("shows nothing without an invitation or news", () => {
    renderBanner({});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("names team, sender and time, and asks for Esc while playing", () => {
    const { free } = renderBanner({ invites }, false);
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText(t("team.invite.esc"))).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    free();
    expect(screen.queryByText(t("team.invite.esc"))).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      t("team.invite.accept"),
      t("team.invite.decline"),
    ]);
  });

  it("says what stays behind before joining", async () => {
    const { onTeam } = renderBanner({ invites }, true, (op) =>
      Promise.resolve(
        op.op === "accept" && !op.confirm
          ? {
              code: "team.confirm",
              preview: preview({ staying: 6, phases: [2, 3] }),
            }
          : { code: "ok" },
      ),
    );
    accept();
    for (const line of [
      t("team.join.shares"),
      t("team.join.staying", { count: 6 }),
      t("team.join.phases", { phases: "2, 3" }),
    ]) {
      expect(await screen.findByText(line)).toBeTruthy();
    }
    expect(onTeam).toHaveBeenLastCalledWith({ op: "accept", teamId: 9 });
    fireEvent.click(
      screen.getByRole("button", { name: t("team.join.confirm") }),
    );
    await waitFor(() =>
      expect(onTeam).toHaveBeenLastCalledWith({
        op: "accept",
        teamId: 9,
        confirm: true,
      }),
    );
  });

  it("declines, and explains an invitation that has ended", async () => {
    const { onTeam } = renderBanner({ invites }, true, () =>
      Promise.resolve({ code: "team.noInvite" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: t("team.invite.decline") }),
    );
    expect(onTeam).toHaveBeenCalledWith({ op: "decline", teamId: 9 });
    expect(await screen.findByText(t("reason.team.noInvite"))).toBeTruthy();
  });

  it("counts down and goes when the invitation has expired", () => {
    vi.useFakeTimers();
    renderBanner({ invites: [{ ...invites[0], expiresInMs: 2_000 }] });
    const left = (time: string) =>
      screen.queryByText(
        t("team.invite.text", { from: "Dora", team: "Schmiede", time }),
      );
    expect(left("0:02")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1_500);
    });
    expect(left("0:01")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("tells what happened to the team, for a while", () => {
    vi.useFakeTimers();
    const { team } = renderBanner({}, false);
    act(() =>
      team.receive(
        teamView({
          notes: [
            { code: "team.left", name: "Ada" },
            { code: "team.owner", name: "Bob" },
          ],
        }),
        performance.now(),
      ),
    );
    expect(screen.getByText(t("team.news.left", { name: "Ada" }))).toBeTruthy();
    expect(
      screen.getByText(t("team.news.owner", { name: "Bob" })),
    ).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(9_000);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
