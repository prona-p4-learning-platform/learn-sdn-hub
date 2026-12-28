// One slot of the inventory or of a container: the stack's name and count.
// useSlotMoves.ts moves stacks between them.

import { ButtonBase, Typography } from "@mui/material";
import type { Stack } from "@learn-sdn-hub/automata-core";

import { itemName, t } from "../i18n/t";
import type { SlotHandlers } from "./useSlotMoves";

export const SLOT_PIXELS = 60;

interface ItemSlotProps {
  name: string; // the slot's, for screen readers
  stack: Stack | null;
  handlers: SlotHandlers;
  testId: string;
  hotbar?: boolean;
}

function slotLabel(name: string, stack: Stack | null): string {
  if (!stack) return `${name}, ${t("world.inventory.empty")}`;
  return `${name}: ${itemName(stack.item)}${stack.count > 1 ? ` × ${stack.count}` : ""}`;
}

export default function ItemSlot({
  name,
  stack,
  handlers: { picked, ...handlers },
  testId,
  hotbar = false,
}: ItemSlotProps): JSX.Element {
  return (
    <ButtonBase
      data-testid={testId}
      aria-label={slotLabel(name, stack)}
      aria-pressed={picked}
      {...handlers}
      sx={{
        position: "relative",
        width: SLOT_PIXELS,
        height: SLOT_PIXELS,
        border: 2,
        borderRadius: 1,
        borderColor: picked ? "primary.main" : "divider",
        bgcolor: hotbar ? "action.hover" : "background.default",
        alignItems: "flex-start",
        justifyContent: "flex-start",
        p: 0.5,
        textAlign: "left",
      }}
    >
      {stack && (
        <Typography
          variant="caption"
          sx={{ lineHeight: 1.1, fontSize: 11, pointerEvents: "none" }}
        >
          {itemName(stack.item)}
        </Typography>
      )}
      {stack && stack.count > 1 && (
        <Typography
          variant="caption"
          sx={{
            position: "absolute",
            right: 4,
            bottom: 1,
            fontWeight: 600,
            pointerEvents: "none",
          }}
        >
          {stack.count}
        </Typography>
      )}
    </ButtonBase>
  );
}
