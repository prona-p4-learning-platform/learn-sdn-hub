// The player's team (Stage 3 Task 7), from the world menu: its members with
// their roles and what the player may do to each (#27, #97), renaming it,
// inviting players who are in the world (#46), and leaving it. The leave
// dialog says what stays behind, counted by the server (#68), and asks an
// owner who takes over (#33). A solo team shows the same without leaving:
// inviting someone turns it into the shared team (#242).

import { useState, useSyncExternalStore } from "react";
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  type TeamMemberView,
  type TeamOp,
  type TeamPreview,
  type TeamRole,
  isValidTeamName,
  mayInvite,
  mayManageTeam,
  mayRemoveMember,
} from "@learn-sdn-hub/automata-core";

import { codeText, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";
import type { Presence } from "../world/presence";
import type { TeamState } from "../world/team";
import ConfirmDialog from "./ConfirmDialog";
import type { TeamHandler } from "./TeamInvite";
import { leaveLines, timeLeft } from "./teamText";
import { useNow, useTeam } from "./useTeam";

interface TeamDialogProps {
  open: boolean;
  team: TeamState;
  presence: Presence;
  onTeam: TeamHandler;
  onClose: () => void;
}

type MemberAction = "makeAdmin" | "makeMember" | "remove";

const ACTION_LABELS = {
  makeAdmin: "team.makeAdmin",
  makeMember: "team.makeMember",
  remove: "team.remove",
} as const;

function actionsFor(role: TeamRole, member: TeamMemberView): MemberAction[] {
  const actions: MemberAction[] = [];
  if (mayManageTeam(role)) {
    if (member.role === "member") actions.push("makeAdmin");
    if (member.role === "admin") actions.push("makeMember");
  }
  if (mayRemoveMember(role, member.role)) actions.push("remove");
  return actions;
}

const RANDOM = "random"; // no successor chosen (#33)

export default function TeamDialog({
  open,
  team,
  presence,
  onTeam,
  onClose,
}: TeamDialogProps): JSX.Element | null {
  useTeam(team);
  useSyncExternalStore(
    (listener) => presence.subscribe(listener),
    () => presence.version,
  );
  const { view, role } = team;
  const now = useNow(open && (view?.invited.length ?? 0) > 0);
  const [error, setError] = useState<AnswerCode | null>(null);
  const [name, setName] = useState<string | null>(null); // while edited
  const [removing, setRemoving] = useState<TeamMemberView | null>(null);
  const [leaving, setLeaving] = useState<TeamPreview | null>(null);
  const [successor, setSuccessor] = useState<string>(RANDOM);
  if (view === null) return null;

  const send = async (op: TeamOp): Promise<boolean> => {
    const { code } = await onTeam(op);
    setError(code === "ok" ? null : code);
    return code === "ok";
  };
  const act = (action: MemberAction, member: TeamMemberView) => {
    const { memberId } = member;
    if (action === "remove") setRemoving(member);
    else {
      const next = action === "makeAdmin" ? "admin" : "member";
      void send({ op: "setRole", memberId, role: next });
    }
  };
  const rename = async () => {
    if (name !== null && (await send({ op: "rename", name }))) setName(null);
  };
  const askLeave = async () => {
    const { code, preview } = await onTeam({ op: "leave" });
    if (code === "team.confirm" && preview !== undefined) {
      setError(null);
      setSuccessor(RANDOM);
      setLeaving(preview);
    } else setError(code);
  };
  const leave = async () => {
    setLeaving(null);
    const left = await send({
      op: "leave",
      confirm: true,
      ...(successor === RANDOM ? {} : { successor: Number(successor) }),
    });
    if (left) onClose();
  };

  const nameValid = name === null || isValidTeamName(name);
  const mates = new Set(view.members.map((member) => member.playerId));
  const guests = presence.names().filter((p) => !mates.has(p.playerId));
  const admins = view.members.filter((member) => member.role === "admin");
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t("team.title", { name: view.name })}</DialogTitle>
      <DialogContent>
        {error !== null && (
          <Alert severity="error" onClose={() => setError(null)}>
            {codeText(error)}
          </Alert>
        )}
        {view.solo && (
          <DialogContentText>{t("team.soloHelp")}</DialogContentText>
        )}
        {mayManageTeam(role) && (
          <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
            <TextField
              size="small"
              fullWidth
              label={t("team.name")}
              value={name ?? view.name}
              error={!nameValid}
              helperText={nameValid ? undefined : t("reason.name.invalid")}
              onChange={(event) => setName(event.target.value)}
            />
            <Button
              disabled={name === null || name === view.name || !nameValid}
              onClick={() => void rename()}
            >
              {t("team.rename")}
            </Button>
          </Stack>
        )}

        <Typography variant="subtitle1" sx={{ mt: 2 }}>
          {t("team.members")}
        </Typography>
        <List dense>
          {view.members.map((member) => (
            <ListItem
              key={member.memberId}
              aria-label={member.name}
              divider
              secondaryAction={
                <Stack direction="row" spacing={1}>
                  {actionsFor(role, member).map((action) => (
                    <Button
                      key={action}
                      size="small"
                      color={action === "remove" ? "error" : "primary"}
                      onClick={() => act(action, member)}
                    >
                      {t(ACTION_LABELS[action])}
                    </Button>
                  ))}
                </Stack>
              }
              sx={{ pr: 28 }}
            >
              <ListItemText
                primary={member.name}
                secondary={
                  <Stack component="span" direction="row" spacing={1}>
                    <Chip
                      component="span"
                      size="small"
                      variant="outlined"
                      label={t(`team.role.${member.role}`)}
                    />
                    {member.memberId === view.you && (
                      <span>{t("members.you")}</span>
                    )}
                    {member.playerId === undefined && (
                      <span>{t("team.away")}</span>
                    )}
                  </Stack>
                }
                slotProps={{ secondary: { component: "div" } }}
              />
            </ListItem>
          ))}
        </List>

        {mayInvite(role) && (
          <>
            <Typography variant="subtitle1" sx={{ mt: 2 }}>
              {t("team.invitePlayers")}
            </Typography>
            {guests.length === 0 && (
              <Typography variant="body2" color="text.secondary">
                {t("team.nobody")}
              </Typography>
            )}
            <List dense>
              {guests.map(({ playerId, displayName }) => {
                const left = team.invitedFor(playerId, now);
                return (
                  <ListItem
                    key={playerId}
                    aria-label={displayName}
                    secondaryAction={
                      left > 0 ? (
                        <Typography variant="body2" color="text.secondary">
                          {t("team.invited", { time: timeLeft(left) })}
                        </Typography>
                      ) : (
                        <Button
                          size="small"
                          onClick={() => void send({ op: "invite", playerId })}
                        >
                          {t("team.invite")}
                        </Button>
                      )
                    }
                    sx={{ pr: 20 }}
                  >
                    <ListItemText primary={displayName} />
                  </ListItem>
                );
              })}
            </List>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {!view.solo && (
          <Button
            color="error"
            onClick={() => void askLeave()}
            sx={{ mr: "auto" }}
          >
            {t("team.leave")}
          </Button>
        )}
        <Button onClick={onClose}>{t("common.close")}</Button>
      </DialogActions>

      <ConfirmDialog
        open={removing !== null}
        text={t("team.removeConfirm", { name: removing?.name ?? "" })}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing === null) return;
          void send({ op: "remove", memberId: removing.memberId });
        }}
      />
      <Dialog open={leaving !== null} onClose={() => setLeaving(null)}>
        <DialogTitle>{t("team.leave.title", { name: view.name })}</DialogTitle>
        <DialogContent>
          {leaving !== null &&
            leaveLines(leaving).map((line) => (
              <DialogContentText key={line} sx={{ mb: 1 }}>
                {line}
              </DialogContentText>
            ))}
          {role === "owner" && admins.length > 0 && (
            <TextField
              select
              fullWidth
              label={t("team.leave.successor")}
              value={successor}
              onChange={(event) => setSuccessor(event.target.value)}
              sx={{ mt: 1 }}
            >
              <MenuItem value={RANDOM}>{t("team.leave.random")}</MenuItem>
              {admins.map(({ memberId, name: adminName }) => (
                <MenuItem key={memberId} value={String(memberId)}>
                  {adminName}
                </MenuItem>
              ))}
            </TextField>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLeaving(null)}>{t("common.cancel")}</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => void leave()}
          >
            {t(leaving?.disbands ? "team.leave.disband" : "team.leave")}
          </Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
}
