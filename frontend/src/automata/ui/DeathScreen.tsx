// While the player is dead (Stage 3 Task 8, #146, #246): what killed them,
// what became of their items, and the seconds until they are back at the
// spawn, which happens by itself. The mouse stays captured.

import { useEffect, useState } from "react";
import { Box, Typography } from "@mui/material";

import { t } from "../i18n/t";
import type { HealthState } from "../world/health";
import { useHealth } from "./useHealth";

const REFRESH_MS = 100;

const CAUSES = {
  fall: "world.death.fall",
  heat: "world.death.heat",
  cold: "world.death.cold",
} as const;

export default function DeathScreen({
  health,
}: {
  health: HealthState;
}): JSX.Element | null {
  const { dead, cause } = useHealth(health);
  const [, setFrame] = useState(0);
  const isDead = dead !== null;
  useEffect(() => {
    if (!isDead) return;
    const timer = setInterval(() => setFrame((n) => n + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, [isDead]);

  if (dead === null) return null;
  const left = health.respawnIn(performance.now()) ?? 0;
  return (
    <Box
      role="alert"
      sx={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 1,
        p: 2,
        textAlign: "center",
        color: "common.white",
        bgcolor: "rgba(40, 0, 0, 0.65)",
        pointerEvents: "none",
      }}
    >
      <Typography variant="h4">{t("world.death.title")}</Typography>
      {cause !== null && cause !== "heal" && (
        <Typography>{t(CAUSES[cause])}</Typography>
      )}
      <Typography>
        {t(dead.crate ? "world.death.crate" : "world.death.kept")}
      </Typography>
      <Typography variant="h6">
        {t("world.death.respawn", { seconds: Math.ceil(left / 1000) })}
      </Typography>
    </Box>
  );
}
