// The banner of a team invitation (Stage 3 Task 7, #244) and the news of the
// player's team, at the top of the screen. While playing, the mouse is
// captured, so the banner says to press Esc; with the mouse free it has
// Accept and Decline. Accept asks the server what stays behind and shows it
// before the player joins (#68).

import { useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import type { TeamOp, TeamPreview } from "@learn-sdn-hub/automata-core";

import { type StringKey, codeText, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";
import type { Invitation, TeamNews, TeamState } from "../world/team";
import { joinLines, timeLeft } from "./teamText";
import { useNow, useTeam } from "./useTeam";

export type TeamHandler = (
  op: TeamOp,
) => Promise<{ code: AnswerCode; preview?: TeamPreview }>;

const SHOWN_INVITES = 3; // the newest; the others follow once answered

const NEWS_TEXTS: Partial<Record<string, StringKey>> = {
  "team.joined": "team.news.joined",
  "team.left": "team.news.left",
  "team.owner": "team.news.owner",
  "team.removed": "team.news.removed",
  "team.disbanded": "team.news.disbanded",
};

function newsText({ code, name }: TeamNews): string {
  const key = NEWS_TEXTS[code];
  return key === undefined ? codeText(code) : t(key, { name });
}

interface TeamInviteProps {
  team: TeamState;
  mouseFree: boolean;
  onTeam: TeamHandler;
}

export default function TeamInvite({
  team,
  mouseFree,
  onTeam,
}: TeamInviteProps): JSX.Element | null {
  useTeam(team);
  const active =
    (team.view?.invites.length ?? 0) > 0 ||
    team.newsAt(performance.now()).length > 0;
  const now = useNow(active);
  const [joining, setJoining] = useState<{
    invitation: Invitation;
    preview: TeamPreview;
  } | null>(null);
  const [error, setError] = useState<AnswerCode | null>(null);

  const accept = async (invitation: Invitation) => {
    const { teamId } = invitation;
    const { code, preview } = await onTeam({ op: "accept", teamId });
    if (code === "team.confirm" && preview !== undefined) {
      setError(null);
      setJoining({ invitation, preview });
    } else if (code !== "ok") setError(code);
  };
  const join = async (teamId: number) => {
    const { code } = await onTeam({ op: "accept", teamId, confirm: true });
    setJoining(null);
    setError(code === "ok" ? null : code);
  };
  const decline = async (teamId: number) => {
    const { code } = await onTeam({ op: "decline", teamId });
    setError(code === "ok" ? null : code);
  };

  const invitations = team.invitations(now).slice(0, SHOWN_INVITES);
  const news = team.newsAt(now);
  return (
    <Stack spacing={1} alignItems="center">
      {invitations.map((invitation) => {
        const { teamId, team: name, from, leftMs } = invitation;
        return (
          <Paper
            key={teamId}
            role="status"
            aria-label={t("team.invite.label", { team: name })}
            sx={{ px: 2, py: 1, textAlign: "center" }}
          >
            <Typography>
              {t("team.invite.text", {
                from,
                team: name,
                time: timeLeft(leftMs),
              })}
            </Typography>
            {mouseFree ? (
              <Stack
                direction="row"
                spacing={1}
                justifyContent="center"
                sx={{ mt: 1, pointerEvents: "auto" }}
              >
                <Button
                  size="small"
                  variant="contained"
                  onClick={() => void accept(invitation)}
                >
                  {t("team.invite.accept")}
                </Button>
                <Button size="small" onClick={() => void decline(teamId)}>
                  {t("team.invite.decline")}
                </Button>
              </Stack>
            ) : (
              <Typography variant="body2" color="text.secondary">
                {t("team.invite.esc")}
              </Typography>
            )}
          </Paper>
        );
      })}
      {news.map((entry) => (
        <Paper key={entry.id} role="status" sx={{ px: 2, py: 0.5 }}>
          <Typography variant="body2">{newsText(entry)}</Typography>
        </Paper>
      ))}
      {error !== null && mouseFree && (
        <Alert
          severity="error"
          onClose={() => setError(null)}
          sx={{ pointerEvents: "auto" }}
        >
          {codeText(error)}
        </Alert>
      )}
      <Dialog open={joining !== null} onClose={() => setJoining(null)}>
        <DialogTitle>
          {t("team.join.title", { team: joining?.invitation.team ?? "" })}
        </DialogTitle>
        <DialogContent>
          {joining !== null &&
            joinLines(joining.preview).map((line) => (
              <DialogContentText key={line} sx={{ mb: 1 }}>
                {line}
              </DialogContentText>
            ))}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setJoining(null)}>{t("common.cancel")}</Button>
          <Button
            variant="contained"
            onClick={() => {
              if (joining !== null) void join(joining.invitation.teamId);
            }}
          >
            {t("team.join.confirm")}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
