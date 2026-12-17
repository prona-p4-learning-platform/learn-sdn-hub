// The heads-up display while playing (GDD section 15): the hotbar at the
// bottom centre (Stage 3 Task 1). The health bar (Task 8) and the
// gathering progress (Task 3) join it.

import { Box } from "@mui/material";

import type { InventoryState } from "../world/inventory";
import Hotbar from "./Hotbar";

export default function Hud({
  inventory,
}: {
  inventory: InventoryState;
}): JSX.Element {
  return (
    <Box
      sx={{
        position: "absolute",
        left: "50%",
        bottom: 12,
        transform: "translateX(-50%)",
        pointerEvents: "none",
      }}
    >
      <Hotbar inventory={inventory} />
    </Box>
  );
}
