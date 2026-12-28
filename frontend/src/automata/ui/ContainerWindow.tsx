// The container window (Stage 3 Task 6): what a chest, a ground pile or a
// dismantle crate holds, beside the player's inventory. Stacks move both
// ways as useSlotMoves.ts says, a double-click moves one across, and "Take
// all" takes what fits. Who may change a chest's access (#28, #133) sees
// the setting; the others see whose private container it is, or that they
// may only look (#31). The server decides and sends the next view; when it
// closes the container, so does the window (WorldView).

import { useCallback, useState, useSyncExternalStore } from "react";
import {
  Box,
  Button,
  IconButton,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import {
  type BuildingId,
  CONTAINER_ACCESS,
  type ContainerAccess,
  type ContainerOp,
  containerType,
} from "@learn-sdn-hub/automata-core";

import { buildingName, codeText, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";
import type { ContainerState } from "../world/container";
import type { InventoryState } from "../world/inventory";
import InventorySlots from "./InventorySlots";
import ItemSlot, { SLOT_PIXELS } from "./ItemSlot";
import { useInventory } from "./useInventory";
import {
  type MoveRequest,
  type SlotRef,
  inventoryRequest,
  useSlotMoves,
} from "./useSlotMoves";

const COLUMNS = 8;

const ACCESS_TEXT = {
  team: ["world.container.team", "world.container.teamHelp"],
  private: ["world.container.private", "world.container.privateHelp"],
  public: ["world.container.public", "world.container.publicHelp"],
} as const;

interface ContainerWindowProps {
  container: ContainerState;
  inventory: InventoryState;
  kind: BuildingId; // of the open container
  ownTeam: boolean; // is it the player's team's?
  closeKey: string; // the inventory key's name, for the help text
  onContainer: (request: ContainerOp) => Promise<AnswerCode>;
  onInventory: (request: MoveRequest) => Promise<AnswerCode>;
  onClose: () => void;
}

export default function ContainerWindow({
  container,
  inventory,
  kind,
  ownTeam,
  closeKey,
  onContainer,
  onInventory,
  onClose,
}: ContainerWindowProps): JSX.Element | null {
  useInventory(inventory);
  useSyncExternalStore(
    useCallback((listener) => container.subscribe(listener), [container]),
    () => container.version,
  );
  const [error, setError] = useState<AnswerCode | null>(null);
  const { view } = container;

  const show = (answer: Promise<AnswerCode>) =>
    void answer.then((code) => setError(code === "ok" ? null : code));

  const { slotProps, outsideProps } = useSlotMoves({
    stackAt: ({ side, slot }) =>
      side === "container" ? container.stackAt(slot) : inventory.stackAt(slot),
    onMove: (from, to, count) => {
      if (view === null) return;
      const { entityId } = view;
      const part = count === undefined ? {} : { count };
      if (from.side === "inventory" && to?.side !== "container") {
        show(onInventory(inventoryRequest(from.slot, to?.slot ?? null, count)));
        return;
      }
      // within the container, or from it onto the ground: not at once
      if (to === null || from.side === to.side) return;
      show(
        onContainer({
          op: from.side === "container" ? "take" : "put",
          entityId,
          from: from.slot,
          to: to.slot,
          ...part,
        }),
      );
    },
    onQuick: ({ side, slot }: SlotRef) => {
      if (view === null) return;
      show(
        onContainer({
          op: side === "container" ? "take" : "put",
          entityId: view.entityId,
          from: slot,
        }),
      );
    },
    onClose,
  });

  if (view === null) return null;
  const { entityId, access, owner } = view;
  const chest = containerType(kind) === "chest";
  const notice = !view.take
    ? t("world.container.readOnly")
    : !view.put
      ? t("world.container.takeOnly")
      : null;

  return (
    <>
      <Box
        data-testid="outside"
        sx={{ position: "absolute", inset: 0 }}
        {...outsideProps}
      />
      <Paper
        role="dialog"
        aria-label={buildingName(kind)}
        sx={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          p: 2,
          width: "max-content",
          maxWidth: "calc(100% - 24px)",
          maxHeight: "calc(100% - 24px)",
          overflow: "auto",
        }}
      >
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            {buildingName(kind)}
          </Typography>
          <IconButton aria-label={t("world.container.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </Stack>
        <Stack
          direction="row"
          alignItems="flex-start"
          sx={{ flexWrap: "wrap", gap: 3 }}
        >
          <Stack spacing={1} alignItems="flex-start">
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: `repeat(${COLUMNS}, ${SLOT_PIXELS}px)`,
                gap: 0.5,
              }}
            >
              {Array.from({ length: view.size }, (_, slot) => (
                <ItemSlot
                  key={slot}
                  name={t("world.container.slot", { slot: slot + 1 })}
                  stack={container.stackAt(slot)}
                  handlers={slotProps({ side: "container", slot })}
                  testId="container-slot"
                />
              ))}
            </Box>
            {view.take && (
              <Button
                variant="outlined"
                size="small"
                disabled={view.slots.length === 0}
                onClick={() => show(onContainer({ op: "takeAll", entityId }))}
              >
                {t("world.container.takeAll")}
              </Button>
            )}
            {notice !== null && (
              <Typography variant="body2">{notice}</Typography>
            )}
            {view.configure && (
              <Stack spacing={0.5}>
                <Typography variant="subtitle2" id="container-access">
                  {t("world.container.access")}
                </Typography>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  aria-labelledby="container-access"
                  value={access}
                  onChange={(_, next: ContainerAccess | null) => {
                    if (next === null) return;
                    show(
                      onContainer({ op: "setAccess", entityId, access: next }),
                    );
                  }}
                >
                  {CONTAINER_ACCESS.map((setting) => (
                    <ToggleButton
                      key={setting}
                      value={setting}
                      // private would make another team's chest one's own
                      disabled={setting === "private" && !ownTeam}
                    >
                      {t(ACCESS_TEXT[setting][0])}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
                <Typography variant="caption" color="text.secondary">
                  {t(ACCESS_TEXT[access][1])}
                </Typography>
              </Stack>
            )}
            {!view.configure && chest && access !== "team" && (
              <Typography variant="body2">
                {access === "private" && owner !== null
                  ? t("world.container.privateOf", { owner })
                  : t(ACCESS_TEXT[access][1])}
              </Typography>
            )}
          </Stack>
          <Stack direction="row" spacing={2} alignItems="flex-start">
            <InventorySlots inventory={inventory} slotProps={slotProps} />
          </Stack>
        </Stack>
        <Box sx={{ mt: 1, maxWidth: COLUMNS * (SLOT_PIXELS + 4) + 80 }}>
          <Typography variant="body2" color="text.secondary">
            {t(
              view.take ? "world.container.help" : "world.container.lookHelp",
              {
                key: closeKey,
              },
            )}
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
