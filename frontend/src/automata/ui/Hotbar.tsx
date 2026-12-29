// The hotbar (Stage 3 Task 1, GDD section 15): the inventory's slots 0-7 at
// the bottom of the screen, with their icons and counts, the slot in hand
// marked and the name of what is in it above (#257). 1-8 and the wheel pick
// a slot (FirstPersonControls).

import { Paper, Stack, Typography } from "@mui/material";

import { itemName, t } from "../i18n/t";
import type { InventoryState } from "../world/inventory";
import ItemIcon from "./ItemIcon";
import { useInventory } from "./useInventory";

export const HOTBAR_SLOT_PIXELS = 64;
const ICON_PIXELS = 48;

export default function Hotbar({
  inventory,
}: {
  inventory: InventoryState;
}): JSX.Element {
  useInventory(inventory);
  const selected = inventory.selected;
  const inHand = inventory.stackAt(selected);

  const slots = (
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
            <Stack
              role="img"
              aria-label={itemName(stack.item)}
              alignItems="center"
              justifyContent="center"
              sx={{ position: "absolute", inset: 0 }}
            >
              <ItemIcon
                id={stack.item}
                pixels={ICON_PIXELS}
                fallback={
                  <Typography variant="caption" sx={{ lineHeight: 1.1 }}>
                    {itemName(stack.item)}
                  </Typography>
                }
              />
            </Stack>
          )}
          {stack && stack.count > 1 && (
            <Typography
              variant="caption"
              sx={{
                position: "absolute",
                right: 4,
                bottom: 1,
                fontWeight: 700,
                // a rim keeps the count readable on its icon
                textShadow: ({ palette }) =>
                  `0 0 3px ${palette.background.paper}, 0 0 3px ${palette.background.paper}`,
              }}
            >
              {stack.count}
            </Typography>
          )}
        </Paper>
      ))}
    </Stack>
  );
  return (
    <Stack alignItems="center" spacing={0.5}>
      <Typography
        data-testid="item-in-hand"
        variant="body2"
        sx={{
          // keeps its line while the hand is empty, so nothing jumps
          minHeight: "1.5em",
          color: "common.white",
          fontWeight: 600,
          textShadow: "0 0 3px black, 0 0 3px black",
        }}
      >
        {inHand === null ? "" : itemName(inHand.item)}
      </Typography>
      {slots}
    </Stack>
  );
}
