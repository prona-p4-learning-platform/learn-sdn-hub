// What the join and leave dialogs say stays behind (#68), from the server's
// preview (core's rules/teamChanges.ts); a line only for what applies.

import type { TeamPreview } from "@learn-sdn-hub/automata-core";

import { t } from "../i18n/t";

export function joinLines({ staying, phases }: TeamPreview): string[] {
  const lines = [t("team.join.shares")];
  if (staying > 0) lines.push(t("team.join.staying", { count: staying }));
  if (phases.length > 0) {
    lines.push(t("team.join.phases", { phases: phases.join(", ") }));
  }
  return lines;
}

export function leaveLines(preview: TeamPreview): string[] {
  const { disbands, staying, returning, chests, phases } = preview;
  const lines: string[] = [];
  if (disbands) lines.push(t("team.leave.disbands"));
  if (returning > 0) {
    lines.push(t("team.leave.returning", { count: returning }));
  }
  if (staying > 0) {
    lines.push(
      t(disbands ? "team.leave.others" : "team.leave.staying", {
        count: staying,
      }),
    );
  }
  if (chests > 0) lines.push(t("team.leave.chests", { count: chests }));
  if (phases.length > 0) {
    lines.push(t("team.leave.phases", { phases: phases.join(", ") }));
  }
  lines.push(t("team.leave.keeps"));
  return lines;
}

// minutes and seconds, as 4:05
export function timeLeft(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
