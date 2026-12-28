// The hint for planting (Stage 3 Task 6): with a sapling in hand and nothing
// else under the crosshair, whether the ground there takes it.

import { useSyncExternalStore } from "react";
import { Typography } from "@mui/material";

import { codeText, itemName, t } from "../i18n/t";
import type { Interaction } from "../input/interaction";
import type { Planting } from "../input/planting";

interface PlantHintProps {
  planting: Planting;
  interaction: Interaction;
}

export default function PlantHint({
  planting,
  interaction,
}: PlantHintProps): JSX.Element | null {
  useSyncExternalStore(
    (listener) => planting.subscribe(listener),
    () => planting.version,
  );
  useSyncExternalStore(
    (listener) => interaction.subscribe(listener),
    () => interaction.version,
  );
  const { target } = planting;
  if (target === null || interaction.aim !== null) return null;
  const shadow = { color: "common.white", textShadow: "0 0 3px black" };
  return (
    <>
      <Typography variant="body2" sx={{ ...shadow, fontWeight: 600 }}>
        {itemName("sapling")}
      </Typography>
      <Typography variant="body2" sx={shadow}>
        {target.code === "ok" ? t("world.aim.plant") : codeText(target.code)}
      </Typography>
    </>
  );
}
