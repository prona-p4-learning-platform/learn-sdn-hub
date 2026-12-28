// The heads-up display while playing (GDD section 15): the hotbar at the
// bottom centre (Stage 3 Task 1), and at the centre the crosshair with
// what it points at and the gathering progress (Task 3), or in the build
// mode the building chosen and why the ghost may not stand there (Task 4);
// with a sapling in hand, whether the ground takes it (Task 6), with a
// healing item how to use it (Task 8). The health bar is above the hotbar.

import { useSyncExternalStore } from "react";
import { Box } from "@mui/material";

import type { BuildMode } from "../build/BuildMode";
import type { Healing } from "../input/healing";
import type { Interaction } from "../input/interaction";
import type { Planting } from "../input/planting";
import type { GatherState } from "../world/gathering";
import type { HealthState } from "../world/health";
import type { InventoryState } from "../world/inventory";
import type { MapState } from "../world/mapState";
import type { UnlockState } from "../world/unlocks";
import AimHint from "./AimHint";
import BuildHint from "./BuildHint";
import GatherProgress from "./GatherProgress";
import HealHint from "./HealHint";
import HealthBar from "./HealthBar";
import Hotbar from "./Hotbar";
import PlantHint from "./PlantHint";

interface HudProps {
  inventory: InventoryState;
  gathering: GatherState;
  interaction: Interaction;
  unlocks: UnlockState;
  build: BuildMode;
  planting: Planting;
  healing: Healing;
  health: HealthState;
  map: MapState;
  teamId: number;
  // the bound keys' names
  interactKey: string;
  rotateKey: string;
  removeKey: string;
}

export default function Hud({
  inventory,
  gathering,
  interaction,
  unlocks,
  build,
  planting,
  healing,
  health,
  map,
  teamId,
  interactKey,
  rotateKey,
  removeKey,
}: HudProps): JSX.Element {
  useSyncExternalStore(
    (listener) => build.subscribe(listener),
    () => build.version,
  );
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
        {build.kind === null ? (
          <>
            <AimHint
              interaction={interaction}
              inventory={inventory}
              unlocks={unlocks}
              teamId={teamId}
              map={map}
              interactKey={interactKey}
              removeKey={removeKey}
            />
            <PlantHint planting={planting} interaction={interaction} />
            <HealHint healing={healing} health={health} inventory={inventory} />
          </>
        ) : (
          <BuildHint build={build} rotateKey={rotateKey} />
        )}
        <GatherProgress gathering={gathering} />
      </Box>
      <Box
        sx={{
          position: "absolute",
          left: "50%",
          bottom: 12,
          transform: "translateX(-50%)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 1,
        }}
      >
        <HealthBar health={health} />
        <Hotbar inventory={inventory} />
      </Box>
    </Box>
  );
}
