// The crafting list beside the inventory (Stage 3 Task 3; #16, #77, #110,
// #153): the hand recipes always, the workbench recipes while a workbench
// of the team is in reach. A locked recipe is greyed and says what unlocks
// it (#18, #64, rules/unlocks.ts); one whose inputs are missing cannot be
// crafted. A click crafts one, Shift-click as many as the inputs allow;
// crafting is instant and the server decides (#77).

import { useState, useSyncExternalStore } from "react";
import { Box, Button, Stack, Typography } from "@mui/material";
import {
  MAX_CRAFT_COUNT,
  RECIPES,
  RECIPE_IDS,
  type RecipeId,
  countOf,
  emptyInventory,
  maxCraftable,
  recipeLocks,
} from "@learn-sdn-hub/automata-core";

import { codeText, itemName, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";
import type { InventoryState } from "../world/inventory";
import type { UnlockState } from "../world/unlocks";
import ItemIcon from "./ItemIcon";
import { useInventory } from "./useInventory";

interface CraftingListProps {
  inventory: InventoryState;
  unlocks: UnlockState;
  atWorkbench: boolean; // a workbench of the team within reach
  onCraft: (recipe: RecipeId, count: number) => Promise<AnswerCode>;
}

export default function CraftingList({
  inventory,
  unlocks,
  atWorkbench,
  onCraft,
}: CraftingListProps): JSX.Element {
  useInventory(inventory);
  useSyncExternalStore(
    (listener) => unlocks.subscribe(listener),
    () => unlocks.version,
  );
  const [error, setError] = useState<AnswerCode | null>(null);

  // the 40 slots as core counts them
  const held = emptyInventory();
  for (let slot = 0; slot < held.slots.length; slot++) {
    const stack = inventory.stackAt(slot);
    held.slots[slot] = stack ? { ...stack } : null;
  }

  const row = (recipe: RecipeId) => {
    const spec = RECIPES[recipe];
    const locks = recipeLocks(recipe, unlocks.unlocks);
    const locked = locks.tier !== null || locks.items.length > 0;
    const times = Math.min(maxCraftable(held, recipe), MAX_CRAFT_COUNT);
    const output = itemName(spec.output.item);
    return (
      <Stack
        key={recipe}
        direction="row"
        spacing={1}
        alignItems="center"
        data-testid="recipe"
        sx={{ opacity: locked ? 0.55 : 1 }}
      >
        <ItemIcon id={spec.output.item} pixels={36} />
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {spec.output.count > 1
              ? `${output} × ${spec.output.count}`
              : output}
          </Typography>
          <Typography variant="caption" color="text.secondary" component="div">
            {spec.inputs
              .map(({ item, count }) =>
                t("world.craft.input", {
                  count,
                  item: itemName(item),
                  held: countOf(held, item),
                }),
              )
              .join(", ")}
          </Typography>
          {locks.tier !== null && (
            <Typography variant="caption" component="div">
              {t("world.craft.lockedTier", { tier: locks.tier })}
            </Typography>
          )}
          {locks.tier === null && locks.items.length > 0 && (
            <Typography variant="caption" component="div">
              {t("world.craft.lockedItems", {
                items: locks.items.map(itemName).join(", "),
              })}
            </Typography>
          )}
        </Box>
        <Button
          size="small"
          variant="outlined"
          aria-label={t("world.craft.button", { item: output })}
          disabled={locked || times === 0}
          onClick={(event) => {
            const count = event.shiftKey ? times : 1;
            void onCraft(recipe, count).then((code) =>
              setError(code === "ok" ? null : code),
            );
          }}
        >
          {t("world.craft.craft")}
        </Button>
      </Stack>
    );
  };

  const byHand = RECIPE_IDS.filter((id) => RECIPES[id].station === "hand");
  const atBench = RECIPE_IDS.filter(
    (id) => RECIPES[id].station === "workbench",
  );
  return (
    <Stack spacing={1} sx={{ width: 300, flexShrink: 0 }}>
      <Typography variant="subtitle1">{t("world.craft.title")}</Typography>
      <Typography variant="overline">{t("world.craft.hand")}</Typography>
      {byHand.map(row)}
      <Typography variant="overline">{t("world.craft.workbench")}</Typography>
      {atWorkbench ? (
        atBench.map(row)
      ) : (
        <Typography variant="body2" color="text.secondary">
          {t("world.craft.needWorkbench")}
        </Typography>
      )}
      <Typography variant="caption" color="text.secondary">
        {t("world.craft.help")}
      </Typography>
      {error !== null && (
        <Typography role="alert" variant="body2" color="error">
          {codeText(error)}
        </Typography>
      )}
    </Stack>
  );
}
