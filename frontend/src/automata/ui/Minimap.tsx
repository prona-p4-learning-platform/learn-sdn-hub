// The minimap (Stage 2 Task 7a): top right, north up, 384 m across around
// the player, with the explored area, markers and the player's arrow. It
// can be hidden from the in-world menu; until the synced settings come
// (Task 7b) that choice is kept per device (minimapSetting.ts).

import { useCallback, useRef } from "react";
import { Box } from "@mui/material";

import { t } from "../i18n/t";
import type { MapView, TileSource } from "../render/map/MapCanvas";
import type { MapState } from "../world/mapState";
import { mapContent, useMapPainting } from "./useMapPainting";

export const MINIMAP_PIXELS = 192;
export const MINIMAP_METRES = 384;
const REPAINT_MS = 100;

interface MinimapProps {
  state: MapState;
  tiles: TileSource | null;
  shown: boolean;
}

export default function Minimap({
  state,
  tiles,
  shown,
}: MinimapProps): JSX.Element | null {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useCallback(
    (width: number, height: number): MapView => ({
      width,
      height,
      centreX: state.pose.x,
      centreZ: state.pose.z,
      metresPerPixel: MINIMAP_METRES / MINIMAP_PIXELS,
    }),
    [state],
  );
  const content = useCallback(() => mapContent(state, tiles), [state, tiles]);
  useMapPainting(canvasRef, shown, view, content, REPAINT_MS);

  if (!shown) return null;
  return (
    <Box
      component="canvas"
      ref={canvasRef}
      role="img"
      aria-label={t("world.minimap.label")}
      sx={{
        position: "absolute",
        top: 60, // below the lab sheet button
        right: 12,
        width: MINIMAP_PIXELS,
        height: MINIMAP_PIXELS,
        borderRadius: 1,
        border: "2px solid rgba(255, 255, 255, 0.8)",
        boxShadow: 3,
        pointerEvents: "none",
      }}
    />
  );
}
