// The hotbar (Stage 3 Task 1, GDD section 15): the inventory's slots 0-7 at
// the bottom of the screen, with their items and counts and the slot in
// hand marked. 1-8 and the wheel pick a slot (FirstPersonControls). Icons
// come with Task 10; until then the item's name stands in.

import { Box, Paper, Stack, Typography } from "@mui/material";

import { itemName, t } from "../i18n/t";
import type { InventoryState } from "../world/inventory";
import { useInventory } from "./useInventory";

export const HOTBAR_SLOT_PIXELS = 64;

export default function Hotbar({
  inventory,
}: {
  inventory: InventoryState;
}): JSX.Element {
  useInventory(inventory);
  const selected = inventory.selected;

  return (
    <Stack
      direction="row"
      spacing={0.5}
      role="list"
      aria-label={t("world.hotbar.label")}
    >
      {inventory.hotbar().map((stack, index) => (
        <Paper
          key={index}
          role="listitem"
          data-testid="hotbar-slot"
          aria-current={index === selected ? "true" : undefined}
          sx={{
            position: "relative",
            width: HOTBAR_SLOT_PIXELS,
            height: HOTBAR_SLOT_PIXELS,
            boxSizing: "border-box",
            border: 2,
            borderColor: index === selected ? "primary.main" : "transparent",
            opacity: 0.92,
            overflow: "hidden",
          }}
        >
          <Typography
            variant="caption"
            sx={{ position: "absolute", top: 1, left: 4, opacity: 0.6 }}
          >
            {index + 1}
          </Typography>
          {stack && (
            <Box sx={{ position: "absolute", inset: "16px 3px 14px 3px" }}>
              <Typography
                variant="caption"
                sx={{ display: "block", lineHeight: 1.1, fontSize: 11 }}
              >
                {itemName(stack.item)}
              </Typography>
            </Box>
          )}
          {stack && stack.count > 1 && (
            <Typography
              variant="caption"
              sx={{
                position: "absolute",
                right: 4,
                bottom: 1,
                fontWeight: 600,
              }}
            >
              {stack.count}
            </Typography>
          )}
        </Paper>
      ))}
    </Stack>
  );
}
