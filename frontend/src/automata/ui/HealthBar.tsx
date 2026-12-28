// The player's health above the hotbar (Stage 3 Task 8, #147): a heart, a bar
// and the number, so the colour is never the only sign (GDD section 15).

import { Box, Typography } from "@mui/material";
import FavoriteIcon from "@mui/icons-material/Favorite";
import { MAX_HEALTH } from "@learn-sdn-hub/automata-core";

import { t } from "../i18n/t";
import type { HealthState } from "../world/health";
import { useHealth } from "./useHealth";

const LOW = 30; // HP from which the bar turns red

export default function HealthBar({
  health,
}: {
  health: HealthState;
}): JSX.Element {
  const { health: hp } = useHealth(health);
  return (
    <Box
      role="meter"
      aria-label={t("world.health.label")}
      aria-valuemin={0}
      aria-valuemax={MAX_HEALTH}
      aria-valuenow={hp}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        width: 220,
        px: 1,
        py: 0.25,
        borderRadius: 1,
        bgcolor: "rgba(0, 0, 0, 0.45)",
        color: "common.white",
      }}
    >
      <FavoriteIcon fontSize="small" />
      <Box
        sx={{
          flexGrow: 1,
          height: 8,
          borderRadius: 1,
          bgcolor: "rgba(255, 255, 255, 0.25)",
          overflow: "hidden",
        }}
      >
        <Box
          sx={{
            height: "100%",
            width: `${(hp / MAX_HEALTH) * 100}%`,
            bgcolor: hp <= LOW ? "error.main" : "success.main",
          }}
        />
      </Box>
      <Typography
        variant="body2"
        sx={{ minWidth: 28, textAlign: "right", fontWeight: 600 }}
      >
        {hp}
      </Typography>
    </Box>
  );
}
