import { useState } from "react";
import type { Welcome } from "@learn-sdn-hub/automata-core";
import { useParams } from "react-router";
import {
  Box,
  Button,
  CircularProgress,
  Stack,
  Typography,
} from "@mui/material";

import { t } from "../automata/i18n/t";
import { useGameSession } from "../automata/net/useGameSession";
import { isWebGpuAvailable } from "../automata/render/gpu";
import ConnectionStatus from "../automata/ui/ConnectionStatus";
import DisplayNameDialog from "../automata/ui/DisplayNameDialog";
import LabSheetDrawer from "../automata/ui/LabSheetDrawer";
import MainMenu from "../automata/ui/MainMenu";
import NoWebGpu from "../automata/ui/NoWebGpu";
import WorldView from "../automata/ui/WorldView";
import type { MapState } from "../automata/world/mapState";
import { useAuthStore } from "../stores/authStore";

// route /game/:assignment: the Automata game view. One connection per view
// (#162); the main menu works without WebGPU, entering a world needs it
// (#193).
function Game(): JSX.Element {
  const { assignment = "" } = useParams();
  const session = useGameSession(assignment);
  const username = useAuthStore((state) => state.username);
  const isPlatformAdmin = useAuthStore((state) => state.role === "admin");
  const [gpuAvailable] = useState(isWebGpuAvailable);
  const [nameDialogOpen, setNameDialogOpen] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [labSheetOpen, setLabSheetOpen] = useState(false);

  const { state, phase } = session;
  const ready = state.status === "ready";
  const inWorld =
    ready &&
    phase === "world" &&
    gpuAvailable &&
    session.welcome !== null &&
    session.map !== null;

  return (
    <Box
      sx={{
        position: "relative",
        height: { xs: "calc(100vh - 56px)", sm: "calc(100vh - 64px)" },
        overflow: "hidden",
      }}
    >
      {inWorld && (
        <WorldView
          connection={session.connection}
          presence={session.presence}
          lobby={session.lobby}
          welcome={session.welcome as Welcome}
          map={session.map as MapState}
          isPlatformAdmin={isPlatformAdmin}
          onLeave={session.leave}
        />
      )}

      {!inWorld && (
        <Stack
          spacing={2}
          alignItems="center"
          sx={{
            position: "absolute",
            inset: 0,
            p: 2,
            pt: 8,
            overflow: "hidden",
          }}
        >
          {!gpuAvailable && <NoWebGpu reason="gpu.missing" menuOnly />}
          {!ready && (
            <ConnectionStatus
              state={state}
              onRetry={() => session.connection.retryNow()}
            />
          )}
          {ready && phase === "entering" && (
            <Stack direction="row" spacing={2} alignItems="center">
              <CircularProgress size={24} />
              <Typography>{t("menu.entering")}</Typography>
            </Stack>
          )}
          {ready && phase === "lobby" && (
            <MainMenu
              lobby={session.lobby}
              isPlatformAdmin={isPlatformAdmin}
              canEnter={gpuAvailable}
              onEnter={session.enter}
              onOpenDisplayName={() => setNameDialogOpen(true)}
              notice={session.notice}
              onDismissNotice={session.dismissNotice}
            />
          )}
        </Stack>
      )}

      <Button
        variant="contained"
        color="inherit"
        onClick={() => setLabSheetOpen(true)}
        sx={{ position: "absolute", top: 12, right: 12 }}
      >
        {t("menu.labSheet")}
      </Button>

      <DisplayNameDialog
        open={ready && (nameDialogOpen || session.displayNameRequired)}
        lobby={session.lobby}
        initialName={savedName ?? username}
        onClose={() => {
          setNameDialogOpen(false);
          session.dismissDisplayName();
        }}
        onSaved={(name) => {
          setSavedName(name);
          setNameDialogOpen(false);
          session.displayNameSaved();
        }}
      />
      <LabSheetDrawer
        open={labSheetOpen}
        assignment={assignment}
        onClose={() => setLabSheetOpen(false)}
      />
    </Box>
  );
}

export const Component = Game;
export default Game;
