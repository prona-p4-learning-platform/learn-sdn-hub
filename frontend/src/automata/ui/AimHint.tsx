// What the crosshair points at (Stage 3 Task 3): the target's name and what
// E or the held left button does with it, judged with core's gathering
// rules for the item in hand and the team's tier, or why it would do
// nothing (the server decides again). Buildings (Task 4) show their name
// and, for the own team's, the remove key, which takes a metre of a belt or
// the whole stretch when held (Task 5); a dismantle crate shows E. A chest
// says whether it is private or public, a ground pile what lies in it, and
// a planted sapling becomes a tree to fell (Task 6). The player's own death
// crate opens to them in any team (Task 8, #248).

import { useSyncExternalStore } from "react";
import { Typography } from "@mui/material";
import {
  DEPOSIT_ITEMS,
  DEPOSIT_KINDS,
  type Entity,
  type ItemId,
  ObjectKind,
  containerAccess,
  containerType,
  gatherPlan,
  isGrownTree,
  isPlanted,
  isRunKind,
} from "@learn-sdn-hub/automata-core";

import { buildingName, codeText, itemName, t } from "../i18n/t";
import type { AimTarget, Interaction } from "../input/interaction";
import { pileItems } from "../world/container";
import type { InventoryState } from "../world/inventory";
import type { MapState } from "../world/mapState";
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

const OPEN_TEXT = {
  team: "world.aim.open",
  private: "world.aim.openPrivate",
  public: "world.aim.openPublic",
} as const;

function entityName(entity: Entity): string {
  if (isGrownTree(entity)) return t("world.aim.tree");
  const name = buildingName(entity.kind);
  const items = pileItems(entity.config).map(itemName).join(", ");
  return items === "" ? name : t("world.aim.holding", { name, items });
}

// the hint for an aim, with the item in hand at the team's tier
function hintFor(
  aim: AimTarget,
  held: ItemId | null,
  tier: number,
  teamId: number,
  ownCrate: boolean, // the aim is the player's own death crate
  interactKey: string,
  removeKey: string,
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
    case "entity": {
      const entity = aim.entity;
      const name = entityName(entity);
      const container = containerType(entity.kind);
      const access = containerAccess(entity);
      const own = entity.teamId === teamId;
      if (ownCrate) {
        return {
          name: t("world.aim.ownDeathCrate"),
          action: t("world.aim.take", { key: interactKey }),
        };
      }
      if (!own && access !== "public") {
        // only the server knows whose private chest it is; its owner still
        // empties it after leaving the team (#93)
        const action =
          container === "chest" && access === "private"
            ? t("world.aim.otherPrivate", { key: interactKey })
            : t("world.aim.otherTeam");
        return { name, action };
      }
      if (container === "pile" || container === "crate") {
        return { name, action: t("world.aim.take", { key: interactKey }) };
      }
      if (isGrownTree(entity)) {
        return {
          name,
          action: action(gatherPlan({ kind: "planted", entity }, held, tier)),
        };
      }
      const actions: string[] = [];
      if (entity.kind === "workbench") {
        actions.push(t("world.aim.craft", { key: interactKey }));
      }
      if (container === "chest") {
        actions.push(t(OPEN_TEXT[access], { key: interactKey }));
      }
      if (own) {
        const remove = isRunKind(entity.kind)
          ? "world.aim.cut"
          : isPlanted(entity)
            ? "world.aim.digUp"
            : "world.aim.remove";
        actions.push(t(remove, { key: removeKey }));
      }
      return { name, action: actions.join(" · ") };
    }
  }
}

interface AimHintProps {
  interaction: Interaction;
  inventory: InventoryState;
  unlocks: UnlockState;
  teamId: number;
  map: MapState; // knows the player's own death crates
  interactKey: string; // the bound keys' names
  removeKey: string;
}

export default function AimHint({
  interaction,
  inventory,
  unlocks,
  teamId,
  map,
  interactKey,
  removeKey,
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
  const crates = useSyncExternalStore(
    (listener) => map.subscribe(listener),
    () => map.crates,
  );
  const aim = interaction.aim;
  if (aim === null) return null;
  const held = inventory.stackAt(inventory.selected)?.item ?? null;
  const hint = hintFor(
    aim,
    held,
    unlocks.unlocks.tier,
    teamId,
    aim.kind === "entity" &&
      crates.some(({ entityId }) => entityId === aim.entity.entityId),
    interactKey,
    removeKey,
  );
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
