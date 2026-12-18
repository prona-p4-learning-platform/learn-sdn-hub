// The heads-up display while playing (GDD section 15): the hotbar at the
// bottom centre (Stage 3 Task 1), and at the centre the crosshair with
// what it points at and the gathering progress (Task 3). The health bar
// (Task 8) joins it.

import { Box } from "@mui/material";

import type { Interaction } from "../input/interaction";
import type { GatherState } from "../world/gathering";
import type { InventoryState } from "../world/inventory";
import type { UnlockState } from "../world/unlocks";
import AimHint from "./AimHint";
import GatherProgress from "./GatherProgress";
import Hotbar from "./Hotbar";

interface HudProps {
  inventory: InventoryState;
  gathering: GatherState;
  interaction: Interaction;
  unlocks: UnlockState;
  teamId: number;
  interactKey: string; // the bound key's name
}

export default function Hud({
  inventory,
  gathering,
  interaction,
  unlocks,
  teamId,
  interactKey,
}: HudProps): JSX.Element {
  return (
    <Box sx={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      <Box
        sx={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -3px)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 0.5,
        }}
      >
        <Box
          data-testid="crosshair"
          sx={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            bgcolor: "common.white",
            boxShadow: "0 0 2px black",
            mb: 1,
          }}
        />
        <AimHint
          interaction={interaction}
          inventory={inventory}
          unlocks={unlocks}
          teamId={teamId}
          interactKey={interactKey}
        />
        <GatherProgress gathering={gathering} />
      </Box>
      <Box
        sx={{
          position: "absolute",
          left: "50%",
          bottom: 12,
          transform: "translateX(-50%)",
        }}
      >
        <Hotbar inventory={inventory} />
      </Box>
    </Box>
  );
}
