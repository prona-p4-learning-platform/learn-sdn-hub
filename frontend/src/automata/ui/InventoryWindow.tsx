// The inventory window (Stage 3 Task 1): the 40 slots, the first row the
// hotbar, and the suit slot (#112, #145). The inventory key (Tab by
// default) opens it and frees the mouse; it or Esc closes it (WorldView).
// Stacks move as useSlotMoves.ts says, and dragged out of the window they
// drop into a ground pile (Task 6, #140). The server decides: the window
// sends the request and shows the next InventoryView, or the reason the
// server gave. The crafting list (Task 3) sits beside the slots.

import { useState } from "react";
import { Box, IconButton, Paper, Stack, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import type { RecipeId } from "@learn-sdn-hub/automata-core";

import { codeText, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";
import type { InventoryState } from "../world/inventory";
import type { UnlockState } from "../world/unlocks";
import CraftingList from "./CraftingList";
import InventorySlots from "./InventorySlots";
import { SLOT_PIXELS } from "./ItemSlot";
import { useInventory } from "./useInventory";
import {
  type MoveRequest,
  inventoryRequest,
  useSlotMoves,
} from "./useSlotMoves";

interface InventoryWindowProps {
  inventory: InventoryState;
  inventoryKey: string; // the bound key's name, for the help text
  onMove: (request: MoveRequest) => Promise<AnswerCode>;
  onClose: () => void;
  unlocks: UnlockState;
  atWorkbench: boolean; // a workbench of the team within reach
  onCraft: (recipe: RecipeId, count: number) => Promise<AnswerCode>;
}

export default function InventoryWindow({
  inventory,
  inventoryKey,
  onMove,
  onClose,
  unlocks,
  atWorkbench,
  onCraft,
}: InventoryWindowProps): JSX.Element {
  useInventory(inventory);
  const [error, setError] = useState<AnswerCode | null>(null);
  const { slotProps, outsideProps } = useSlotMoves({
    stackAt: ({ slot }) => inventory.stackAt(slot),
    onMove: (from, to, count) => {
      const request = inventoryRequest(from.slot, to?.slot ?? null, count);
      void onMove(request).then((code) =>
        setError(code === "ok" ? null : code),
      );
    },
    onClose,
  });

  return (
    <>
      <Box
        data-testid="outside"
        sx={{ position: "absolute", inset: 0 }}
        {...outsideProps}
      />
      <Paper
        role="dialog"
        aria-label={t("world.inventory.title")}
        sx={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          p: 2,
          maxWidth: "calc(100% - 24px)",
          maxHeight: "calc(100% - 24px)",
          overflow: "auto",
        }}
      >
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            {t("world.inventory.title")}
          </Typography>
          <IconButton aria-label={t("world.inventory.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </Stack>
        <Stack direction="row" spacing={2} alignItems="flex-start">
          <InventorySlots inventory={inventory} slotProps={slotProps} />
          <CraftingList
            inventory={inventory}
            unlocks={unlocks}
            atWorkbench={atWorkbench}
            onCraft={onCraft}
          />
        </Stack>
        <Box sx={{ mt: 1, maxWidth: 8 * (SLOT_PIXELS + 4) + 80 }}>
          <Typography variant="body2" color="text.secondary">
            {t("world.inventory.help", { key: inventoryKey })}
          </Typography>
          {error !== null && (
            <Typography role="alert" variant="body2" color="error">
              {codeText(error)}
            </Typography>
          )}
        </Box>
      </Paper>
    </>
  );
}
