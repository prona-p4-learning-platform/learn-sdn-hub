// The minimap (Stage 2 Task 7a): north up, 384 m across around the player,
// with the explored area, markers, pings and the player's arrow. It can be hidden
// from the in-world menu or the settings, and sits in the corner the
// settings choose (top right by default), both synced settings (Task 7b).
// In the top-left corner it moves below the world menu while that shows.

import { useCallback, useRef } from "react";
import { Box } from "@mui/material";
import type { MinimapCorner } from "@learn-sdn-hub/automata-core";

import { t } from "../i18n/t";
import type { MapView, TileSource } from "../render/map/MapCanvas";
import type { MapState } from "../world/mapState";
import type { PingState } from "../world/pings";
import { mapContent, useMapPainting } from "./useMapPainting";

export const MINIMAP_PIXELS = 192;
export const MINIMAP_METRES = 384;
const REPAINT_MS = 100;
const EDGE = 12; // pixels from the view's edges

interface MinimapProps {
  state: MapState;
  pings: PingState;
  tiles: TileSource | null;
  shown: boolean;
  corner?: MinimapCorner;
  // the open world menu's height, which a top-left minimap moves below
  menuHeight?: number;
}

export default function Minimap({
  state,
  pings,
  tiles,
  shown,
  corner = "top-right",
  menuHeight = 0,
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
  const content = useCallback(
    () => mapContent(state, tiles, pings),
    [state, tiles, pings],
  );
  useMapPainting(canvasRef, shown, view, content, REPAINT_MS);

  if (!shown) return null;
  const [vertical, horizontal] = corner.split("-") as [
    "top" | "bottom",
    "left" | "right",
  ];
  const belowMenu = corner === "top-left" && menuHeight > 0;
  return (
    <Box
      component="canvas"
      ref={canvasRef}
      role="img"
      aria-label={t("world.minimap.label")}
      sx={{
        position: "absolute",
        [vertical]: belowMenu ? menuHeight + 2 * EDGE : EDGE,
        [horizontal]: EDGE,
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
