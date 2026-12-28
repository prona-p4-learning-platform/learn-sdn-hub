// Under the crosshair with a healing item in hand (Stage 3 Task 8, #144):
// how to use it while health is missing, and a bar while it is used.

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Box, Typography } from "@mui/material";
import { MAX_HEALTH, healingOf } from "@learn-sdn-hub/automata-core";

import { itemName, t } from "../i18n/t";
import type { Healing } from "../input/healing";
import type { HealthState } from "../world/health";
import type { InventoryState } from "../world/inventory";
import StepBar from "./StepBar";
import { useHealth } from "./useHealth";
import { useInventory } from "./useInventory";

const REFRESH_MS = 50;

interface HealHintProps {
  healing: Healing;
  health: HealthState;
  inventory: InventoryState;
}

export default function HealHint({
  healing,
  health,
  inventory,
}: HealHintProps): JSX.Element | null {
  const { health: hp } = useHealth(health);
  useInventory(inventory);
  useSyncExternalStore(
    useCallback((listener) => healing.subscribe(listener), [healing]),
    () => healing.version,
  );
  const [, setFrame] = useState(0);
  const fraction = healing.fraction(performance.now());
  const using = fraction !== null;
  useEffect(() => {
    if (!using) return;
    const timer = setInterval(() => setFrame((n) => n + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, [using]);

  if (fraction !== null) {
    return (
      <Box sx={{ width: 220 }}>
        <StepBar fraction={fraction} label={t("world.health.using")} />
      </Box>
    );
  }
  const item = inventory.stackAt(inventory.selected)?.item;
  const heals = item === undefined ? null : healingOf(item);
  if (item === undefined || heals === null || hp >= MAX_HEALTH) return null;
  const shadow = { color: "common.white", textShadow: "0 0 3px black" };
  return (
    <>
      <Typography variant="body2" sx={{ ...shadow, fontWeight: 600 }}>
        {itemName(item)}
      </Typography>
      <Typography variant="body2" sx={shadow}>
        {t("world.health.use", { hp: heals })}
      </Typography>
    </>
  );
}
