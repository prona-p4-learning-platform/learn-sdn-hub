// The warning in a hazard zone (Stage 3 Task 8, #143, #147): an icon and what
// to do about it, or that the worn suit protects (#145), or why it does not
// (#141).

import { Paper, Typography } from "@mui/material";
import AcUnitIcon from "@mui/icons-material/AcUnit";
import WhatshotIcon from "@mui/icons-material/Whatshot";
import { ITEMS } from "@learn-sdn-hub/automata-core";

import { itemName, t } from "../i18n/t";
import type { HealthState } from "../world/health";
import { useHealth } from "./useHealth";

const ZONES = {
  heat: { text: "world.hazard.heat", suit: "heatSuit", Icon: WhatshotIcon },
  cold: { text: "world.hazard.cold", suit: "coldSuit", Icon: AcUnitIcon },
} as const;

export default function HazardWarning({
  health,
}: {
  health: HealthState;
}): JSX.Element | null {
  const { zone, suit: state } = useHealth(health);
  if (zone === null) return null;
  const { text, suit, Icon } = ZONES[zone];
  const names = { suit: itemName(suit), tier: ITEMS[suit].tier };
  const safe = state === "protects";
  return (
    <Paper
      role={safe ? "status" : "alert"}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        px: 2,
        py: 1,
        ...(safe ? {} : { bgcolor: "error.dark", color: "error.contrastText" }),
      }}
    >
      <Icon />
      <Typography>
        {safe
          ? t("world.hazard.protected", names)
          : state === "locked"
            ? t("world.hazard.locked", names)
            : t(text)}
      </Typography>
    </Paper>
  );
}
