// The build menu (Stage 3 Task 4, #113): the build menu key (Q) opens it
// and frees the mouse, like the inventory. It lists every building a player
// may place (core's placeableBuildings, in catalogue order) and the belt
// (Task 5), with its cost, for some per metre, and how much of each item
// the inventory holds; one above the team's tier
// or that the inventory cannot pay is greyed. Choosing one closes the menu
// and starts the build mode with it; "Stop building" ends the build mode.

import { useSyncExternalStore } from "react";
import CloseIcon from "@mui/icons-material/Close";
import {
  Box,
  Button,
  IconButton,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import {
  BUILDING_IDS,
  type BuildingId,
  buildingCost,
  buildingTier,
  canPay,
  countOf,
  isRunKind,
  placeCost,
  placeableBuildings,
  runCost,
} from "@learn-sdn-hub/automata-core";

import { buildingName, itemName, t } from "../i18n/t";
import type { InventoryState } from "../world/inventory";
import type { UnlockState } from "../world/unlocks";
import ItemIcon from "./ItemIcon";
import { useInventory } from "./useInventory";

// what the menu lists: the belt right after the support that carries it
export const MENU_KINDS: readonly BuildingId[] = placeableBuildings(
  BUILDING_IDS,
).flatMap((kind): BuildingId[] =>
  kind === "woodenSupport" ? [kind, "beltT1"] : [kind],
);

interface BuildMenuProps {
  inventory: InventoryState;
  unlocks: UnlockState;
  current: BuildingId | null; // the building of the build mode
  rotateKey: string; // the bound keys' names, for the help text
  removeKey: string;
  onChoose: (kind: BuildingId | null) => void; // null stops building
  onClose: () => void;
}

export default function BuildMenu({
  inventory,
  unlocks,
  current,
  rotateKey,
  removeKey,
  onChoose,
  onClose,
}: BuildMenuProps): JSX.Element {
  useInventory(inventory);
  useSyncExternalStore(
    (listener) => unlocks.subscribe(listener),
    () => unlocks.version,
  );
  const held = inventory.toInventory();
  const tier = unlocks.unlocks.tier;

  const row = (kind: BuildingId) => {
    const cost = isRunKind(kind) ? runCost(kind, 1) : placeCost(kind);
    const perMetre = isRunKind(kind) || buildingCost(kind)?.per === "metre";
    const kindTier = buildingTier(kind) ?? 0;
    const locked = kindTier > tier;
    const affordable = canPay(held, cost);
    const name = buildingName(kind);
    const amounts = cost
      .map(({ item, count }) =>
        t("world.build.cost", {
          count,
          item: itemName(item),
          held: countOf(held, item),
        }),
      )
      .join(", ");
    return (
      <Stack
        key={kind}
        direction="row"
        spacing={1}
        alignItems="center"
        data-testid="building"
        sx={{ opacity: locked || !affordable ? 0.55 : 1 }}
      >
        <ItemIcon id={kind} pixels={44} />
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {name}
          </Typography>
          <Typography variant="caption" color="text.secondary" component="div">
            {perMetre
              ? t("world.build.costPerMetre", { cost: amounts })
              : amounts}
          </Typography>
          {locked && (
            <Typography variant="caption" component="div">
              {t("world.build.locked", { tier: kindTier })}
            </Typography>
          )}
          {!locked && !affordable && (
            <Typography variant="caption" component="div">
              {t("world.build.cannotPay")}
            </Typography>
          )}
        </Box>
        <Button
          size="small"
          variant={kind === current ? "contained" : "outlined"}
          aria-label={name}
          disabled={locked || !affordable}
          onClick={() => onChoose(kind)}
        >
          {t("world.build.title")}
        </Button>
      </Stack>
    );
  };

  return (
    <Paper
      role="dialog"
      aria-label={t("world.build.title")}
      sx={{
        position: "absolute",
        left: "50%",
        top: "50%",
        transform: "translate(-50%, -50%)",
        p: 2,
        width: 380,
        maxWidth: "calc(100% - 24px)",
        maxHeight: "calc(100% - 24px)",
        overflow: "auto",
      }}
    >
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
        <Typography variant="h6" sx={{ flexGrow: 1 }}>
          {t("world.build.title")}
        </Typography>
        <IconButton aria-label={t("world.inventory.close")} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Stack>
      <Stack spacing={1}>{MENU_KINDS.map(row)}</Stack>
      {current !== null && (
        <Button sx={{ mt: 1 }} onClick={() => onChoose(null)}>
          {t("world.build.stop")}
        </Button>
      )}
      <Typography
        variant="caption"
        color="text.secondary"
        component="div"
        sx={{ mt: 1 }}
      >
        {t("world.build.help", { rotate: rotateKey, remove: removeKey })}
      </Typography>
    </Paper>
  );
}
