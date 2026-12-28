// The player's 40 slots, the hotbar row first and apart from the rest, and
// the suit slot (#112, #145), in the inventory and the container window.

import { Stack, Typography } from "@mui/material";
import {
  HOTBAR_SLOTS,
  INVENTORY_SLOTS,
  SUIT_SLOT,
} from "@learn-sdn-hub/automata-core";

import { t } from "../i18n/t";
import type { InventoryState } from "../world/inventory";
import ItemSlot from "./ItemSlot";
import type { SlotMoves } from "./useSlotMoves";

interface InventorySlotsProps {
  inventory: InventoryState;
  slotProps: SlotMoves["slotProps"];
}

export default function InventorySlots({
  inventory,
  slotProps,
}: InventorySlotsProps): JSX.Element {
  const slot = (index: number) => (
    <ItemSlot
      key={index}
      name={
        index === SUIT_SLOT
          ? t("world.inventory.suit")
          : t("world.inventory.slot", { slot: index + 1 })
      }
      stack={inventory.stackAt(index)}
      handlers={slotProps({ side: "inventory", slot: index })}
      testId="inventory-slot"
      hotbar={index < HOTBAR_SLOTS}
    />
  );
  const rows: number[][] = [];
  for (let start = 0; start < INVENTORY_SLOTS; start += HOTBAR_SLOTS) {
    rows.push(Array.from({ length: HOTBAR_SLOTS }, (_, i) => start + i));
  }
  return (
    <>
      <Stack spacing={0.5}>
        {rows.map((row, r) => (
          <Stack
            key={r}
            direction="row"
            spacing={0.5}
            sx={r === 1 ? { pt: 1 } : undefined}
          >
            {row.map(slot)}
          </Stack>
        ))}
      </Stack>
      <Stack spacing={0.5} alignItems="center">
        <Typography variant="caption">{t("world.inventory.suit")}</Typography>
        {slot(SUIT_SLOT)}
      </Stack>
    </>
  );
}
