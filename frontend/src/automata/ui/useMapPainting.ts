// Repaints a map canvas while it is shown (Stage 2 Task 7a): sizes the
// canvas to its CSS box at the device's pixel ratio and draws the map's
// content through a MapPainter, every animation frame or at a lower rate.
// jsdom has no 2D context, so in tests nothing is drawn.

import { type RefObject, useEffect } from "react";

import { t } from "../i18n/t";
import {
  type MapContent,
  MapPainter,
  type MapView,
  type TileSource,
} from "../render/map/MapCanvas";
import type { MapState } from "../world/mapState";
import type { PingState } from "../world/pings";

export function mapContent(
  state: MapState,
  tiles: TileSource | null,
  pings: PingState,
): MapContent {
  return {
    tiles,
    explored: state.explored,
    exploredVersion: state.exploredVersion,
    markers: state.markers,
    crates: state.crates,
    crateLabel: t("building.deathCrate"),
    pings: pings.at(performance.now()),
    ownPing: t("ping.you"),
    pose: state.pose,
  };
}

export function useMapPainting(
  canvasRef: RefObject<HTMLCanvasElement>,
  active: boolean,
  view: (width: number, height: number) => MapView,
  content: () => MapContent,
  intervalMs = 0, // 0: every animation frame
): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!active || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const painter = new MapPainter();

    const paint = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === 0 || height === 0) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      painter.draw(ctx, view(width, height), content());
    };

    let frame = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    if (intervalMs > 0) {
      paint();
      timer = setInterval(paint, intervalMs);
    } else {
      const loop = () => {
        paint();
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
    };
  }, [canvasRef, active, view, content, intervalMs]);
}
