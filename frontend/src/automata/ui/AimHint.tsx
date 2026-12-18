// What the crosshair points at (Stage 3 Task 3): the target's name and what
// E or the held left button does with it, judged with core's gathering
// rules for the item in hand and the team's tier, or why it would do
// nothing (the server decides again).

import { useSyncExternalStore } from "react";
import { Typography } from "@mui/material";
import {
  DEPOSIT_ITEMS,
  DEPOSIT_KINDS,
  type ItemId,
  ObjectKind,
  gatherPlan,
} from "@learn-sdn-hub/automata-core";

import { codeText, itemName, t } from "../i18n/t";
import type { AimTarget, Interaction } from "../input/interaction";
import type { InventoryState } from "../world/inventory";
import type { UnlockState } from "../world/unlocks";
import { useInventory } from "./useInventory";

interface Hint {
  name: string;
  action: string | null;
}

const FLUID_NAMES = {
  waterWell: "world.aim.waterWell",
  crudeOil: "world.aim.crudeOil",
  naturalGas: "world.aim.naturalGas",
  geothermalVent: "world.aim.geothermalVent",
} as const;

// the hint for an aim, with the item in hand at the team's tier
function hintFor(
  aim: AimTarget,
  held: ItemId | null,
  tier: number,
  teamId: number,
  interactKey: string,
): Hint | null {
  const action = (plan: ReturnType<typeof gatherPlan>) =>
    typeof plan === "string"
      ? codeText(plan)
      : t(plan.action === "fell" ? "world.aim.chop" : "world.aim.mine");
  switch (aim.kind) {
    case "object": {
      const o = aim.object;
      if (o.kind === ObjectKind.stone || o.kind === ObjectKind.branch) {
        return {
          name: t(
            o.kind === ObjectKind.stone
              ? "world.aim.stone"
              : "world.aim.branch",
          ),
          action: t("world.aim.pickUp", { key: interactKey }),
        };
      }
      const ore = o.ore === null ? null : DEPOSIT_ITEMS[DEPOSIT_KINDS[o.ore]];
      const name =
        o.kind === ObjectKind.tree
          ? t("world.aim.tree")
          : o.kind === ObjectKind.rock
            ? t("world.aim.rock")
            : t("world.aim.wall", { item: ore ? itemName(ore) : "" });
      return {
        name,
        action: action(gatherPlan({ kind: "object", object: o }, held, tier)),
      };
    }
    case "deposit": {
      const kind = DEPOSIT_KINDS[aim.deposit.kind];
      const item = DEPOSIT_ITEMS[kind];
      const name =
        item === null
          ? t(FLUID_NAMES[kind as keyof typeof FLUID_NAMES])
          : t("world.aim.deposit", { item: itemName(item) });
      return {
        name,
        action: action(
          gatherPlan({ kind: "deposit", deposit: aim.deposit }, held, tier),
        ),
      };
    }
    case "entity":
      if (aim.entity.kind !== "workbench") return null;
      return {
        name: t("world.aim.workbench"),
        action:
          aim.entity.teamId === teamId
            ? t("world.aim.craft", { key: interactKey })
            : t("world.aim.otherTeam"),
      };
  }
}

interface AimHintProps {
  interaction: Interaction;
  inventory: InventoryState;
  unlocks: UnlockState;
  teamId: number;
  interactKey: string; // the bound key's name
}

export default function AimHint({
  interaction,
  inventory,
  unlocks,
  teamId,
  interactKey,
}: AimHintProps): JSX.Element | null {
  useSyncExternalStore(
    (listener) => interaction.subscribe(listener),
    () => interaction.version,
  );
  useSyncExternalStore(
    (listener) => unlocks.subscribe(listener),
    () => unlocks.version,
  );
  useInventory(inventory);
  const aim = interaction.aim;
  if (aim === null) return null;
  const held = inventory.stackAt(inventory.selected)?.item ?? null;
  const hint = hintFor(aim, held, unlocks.unlocks.tier, teamId, interactKey);
  if (hint === null) return null;
  const shadow = { color: "common.white", textShadow: "0 0 3px black" };
  return (
    <>
      <Typography variant="body2" sx={{ ...shadow, fontWeight: 600 }}>
        {hint.name}
      </Typography>
      {hint.action !== null && (
        <Typography variant="body2" sx={shadow}>
          {hint.action}
        </Typography>
      )}
    </>
  );
}
