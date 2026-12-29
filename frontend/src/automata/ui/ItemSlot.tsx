// One slot of the inventory or of a container: the stack's icon and count,
// and its name when the mouse rests on it (#257). useSlotMoves.ts moves
// stacks between them.

import { ButtonBase, Typography } from "@mui/material";
import type { Stack } from "@learn-sdn-hub/automata-core";

import { itemName, t } from "../i18n/t";
import ItemIcon from "./ItemIcon";
import type { SlotHandlers } from "./useSlotMoves";

export const SLOT_PIXELS = 60;
const ICON_PIXELS = 48;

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
      title={stack ? itemName(stack.item) : undefined}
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
      }}
    >
      {stack && (
        <ItemIcon
          id={stack.item}
          pixels={ICON_PIXELS}
          fallback={
            <Typography
              variant="caption"
              sx={{ lineHeight: 1.1, fontSize: 11, pointerEvents: "none" }}
            >
              {itemName(stack.item)}
            </Typography>
          }
        />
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
            pointerEvents: "none",
          }}
        >
          {stack.count}
        </Typography>
      )}
    </ButtonBase>
  );
}
