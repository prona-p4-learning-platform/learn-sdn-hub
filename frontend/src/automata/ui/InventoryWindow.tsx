// The inventory window (Stage 3 Task 1): the 40 slots, the first row the
// hotbar, and the suit slot (#112, #145). The inventory key (Tab by
// default) opens it and frees the mouse; it or Esc closes it (WorldView).
// A stack moves by dragging it onto another slot, or by clicking it and
// then the slot; with Shift held, half of it moves (a split). The server
// decides: the window sends the request and shows the next InventoryView,
// or the reason the server gave. The crafting list (Task 3) sits beside
// the slots.

import { useRef, useState } from "react";
import {
  Box,
  ButtonBase,
  IconButton,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import {
  HOTBAR_SLOTS,
  INVENTORY_SLOTS,
  type RecipeId,
  SUIT_SLOT,
  type Stack as ItemStack,
} from "@learn-sdn-hub/automata-core";

import { codeText, itemName, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";
import type { InventoryState } from "../world/inventory";
import type { UnlockState } from "../world/unlocks";
import CraftingList from "./CraftingList";
import { useInventory } from "./useInventory";

export type MoveRequest =
  | { op: "move"; from: number; to: number }
  | { op: "split"; from: number; to: number; count: number };

interface InventoryWindowProps {
  inventory: InventoryState;
  inventoryKey: string; // the bound key's name, for the help text
  onMove: (request: MoveRequest) => Promise<AnswerCode>;
  onClose: () => void;
  unlocks: UnlockState;
  atWorkbench: boolean; // a workbench of the team within reach
  onCraft: (recipe: RecipeId, count: number) => Promise<AnswerCode>;
}

const SLOT_PIXELS = 60;

function slotLabel(slot: number, stack: ItemStack | null): string {
  const name =
    slot === SUIT_SLOT
      ? t("world.inventory.suit")
      : t("world.inventory.slot", { slot: slot + 1 });
  if (!stack) return `${name}, ${t("world.inventory.empty")}`;
  return `${name}: ${itemName(stack.item)}${stack.count > 1 ? ` × ${stack.count}` : ""}`;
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
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState<AnswerCode | null>(null);
  const dragFrom = useRef<number | null>(null);

  const move = (from: number, to: number, half: boolean) => {
    const stack = inventory.stackAt(from);
    if (from === to || stack === null) return;
    const request: MoveRequest =
      half && stack.count > 1
        ? { op: "split", from, to, count: Math.ceil(stack.count / 2) }
        : { op: "move", from, to };
    void onMove(request).then((code) => setError(code === "ok" ? null : code));
  };

  const slot = (index: number) => {
    const stack = inventory.stackAt(index);
    return (
      <ButtonBase
        key={index}
        data-testid="inventory-slot"
        aria-label={slotLabel(index, stack)}
        aria-pressed={picked === index}
        draggable={stack !== null}
        onClick={(event) => {
          if (picked === null) {
            if (stack) setPicked(index);
            return;
          }
          if (picked !== index) move(picked, index, event.shiftKey);
          setPicked(null);
        }}
        onDragStart={(event) => {
          dragFrom.current = index;
          setPicked(null);
          // Firefox starts a drag only with some data set
          event.dataTransfer?.setData("text/plain", String(index));
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const from = dragFrom.current;
          dragFrom.current = null;
          if (from !== null) move(from, index, event.shiftKey);
        }}
        onDragEnd={() => (dragFrom.current = null)}
        sx={{
          position: "relative",
          width: SLOT_PIXELS,
          height: SLOT_PIXELS,
          border: 2,
          borderRadius: 1,
          borderColor: picked === index ? "primary.main" : "divider",
          bgcolor: index < HOTBAR_SLOTS ? "action.hover" : "background.default",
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
  };

  const rows: number[][] = [];
  for (let start = 0; start < INVENTORY_SLOTS; start += HOTBAR_SLOTS) {
    rows.push(Array.from({ length: HOTBAR_SLOTS }, (_, i) => start + i));
  }

  return (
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
        <Stack spacing={0.5}>
          {/* the hotbar row first, apart from the rest */}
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
  );
}
