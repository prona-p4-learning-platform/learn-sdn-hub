// What the game view shows while it has no connection: connecting, or why
// it closed and whether it tries again by itself (GameConnection). Status is
// icon plus colour, never colour alone (GDD section 15).

import { useEffect, useState } from "react";
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  CircularProgress,
  Stack,
  Typography,
} from "@mui/material";

import type { ConnectionState } from "../net/GameConnection";
import { codeText, t } from "../i18n/t";

interface ConnectionStatusProps {
  state: ConnectionState;
  onRetry: () => void;
}

function secondsUntil(time: number): number {
  return Math.max(0, Math.ceil((time - Date.now()) / 1000));
}

export default function ConnectionStatus({
  state,
  onRetry,
}: ConnectionStatusProps): JSX.Element | null {
  const retryAt = state.status === "closed" ? state.retryAt : null;
  const [, setTick] = useState(0);

  // count down to the next attempt
  useEffect(() => {
    if (retryAt === null) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(timer);
  }, [retryAt]);

  if (state.status === "ready") return null;

  if (state.status === "connecting") {
    return (
      <Stack direction="row" spacing={2} alignItems="center">
        <CircularProgress size={24} />
        <Typography>{t("connection.connecting")}</Typography>
      </Stack>
    );
  }

  const reload = state.reason === "protocol.version";
  return (
    <Alert
      severity={retryAt === null ? "error" : "warning"}
      sx={{ maxWidth: 640 }}
    >
      <AlertTitle>{t("connection.title")}</AlertTitle>
      {codeText(state.reason)}
      {retryAt !== null && (
        <Box component="span" sx={{ display: "block", mt: 1 }}>
          {t("connection.retryIn", { seconds: secondsUntil(retryAt) })}
        </Box>
      )}
      <Box sx={{ mt: 1 }}>
        {reload ? (
          <Button variant="outlined" onClick={() => window.location.reload()}>
            {t("connection.reload")}
          </Button>
        ) : (
          <Button variant="outlined" onClick={onRetry}>
            {retryAt === null
              ? t("connection.reconnect")
              : t("connection.retryNow")}
          </Button>
        )}
      </Box>
    </Alert>
  );
}
