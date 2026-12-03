// Inside a world (Stage 1 presence): the flat plane, the other players as
// boxes with their display names, first-person controls and Move at 20 Hz.
// The renderer lives behind the canvas ref and is never created in tests
// (jsdom has no WebGPU).

import { useEffect, useRef, useState } from "react";
import { Box, Paper, Typography } from "@mui/material";

import { Camera, EYE_HEIGHT } from "../render/camera";
import {
  type GpuProblem,
  configureCanvas,
  requestGpuDevice,
} from "../render/gpu";
import { NameLabels } from "../render/labels";
import { GroundLayer } from "../render/layers/GroundLayer";
import { PresenceLayer } from "../render/layers/PresenceLayer";
import { Renderer } from "../render/Renderer";
import { FirstPersonControls } from "../input/FirstPersonControls";
import type { GameConnection } from "../net/GameConnection";
import { type Presence, toWireMetres, yawToWire } from "../world/presence";
import { t } from "../i18n/t";
import type { LobbyClient } from "../net/lobby";
import NoWebGpu from "./NoWebGpu";
import WorldMenu from "./WorldMenu";

const MOVE_INTERVAL_MS = 50; // 20 Hz
const SKY = { r: 0.55, g: 0.7, b: 0.86, a: 1 };

interface WorldViewProps {
  connection: GameConnection;
  presence: Presence;
  lobby: LobbyClient;
  worldId: string;
  isPlatformAdmin: boolean;
  onLeave: () => void;
}

type GpuError = {
  reason: GpuProblem | "gpu.noContext" | "gpu.deviceLost";
  detail?: string;
};

export default function WorldView({
  connection,
  presence,
  lobby,
  worldId,
  isPlatformAdmin,
  onLeave,
}: WorldViewProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const [gpuError, setGpuError] = useState<GpuError | null>(null);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const labelLayer = labelsRef.current;
    if (!canvas || !labelLayer) return;

    let disposed = false;
    let dispose: (() => void) | undefined;

    void requestGpuDevice().then((result) => {
      if (!result.ok) {
        if (!disposed) setGpuError(result);
        return;
      }
      const { device } = result;
      if (disposed) {
        device.destroy();
        return;
      }
      const gpu = configureCanvas(canvas, device);
      if (!gpu) {
        device.destroy();
        setGpuError({ reason: "gpu.noContext" });
        return;
      }

      const camera = new Camera();
      const renderer = new Renderer(gpu, SKY);
      const players = new PresenceLayer(device, gpu.format, camera);
      renderer.addLayer(new GroundLayer(device, gpu.format, camera, SKY));
      renderer.addLayer(players);
      const labels = new NameLabels(labelLayer);
      const controls = new FirstPersonControls(canvas, setLocked);

      // a new Welcome (re-entering) starts at the origin again
      const offWorld = connection.onWorldMessage((message) => {
        if (message.type === "Welcome") controls.reset();
      });

      let lastTime: number | null = null;
      let lastMoveAt = 0;
      let lastSent = "";
      renderer.onFrame = (frame) => {
        const seconds =
          lastTime === null ? 0 : Math.min((frame.time - lastTime) / 1000, 0.1);
        lastTime = frame.time;
        controls.update(seconds);

        camera.x = controls.x;
        camera.y = controls.y + EYE_HEIGHT;
        camera.z = controls.z;
        camera.yaw = controls.yaw;
        camera.pitch = controls.pitch;

        // Move at 20 Hz, only when something changed
        if (frame.time - lastMoveAt >= MOVE_INTERVAL_MS) {
          const move = {
            x: toWireMetres(controls.x),
            y: toWireMetres(controls.y),
            z: toWireMetres(controls.z),
            yaw: yawToWire(controls.yaw),
          };
          const key = `${move.x},${move.y},${move.z},${move.yaw}`;
          if (key !== lastSent) {
            connection.sendMove(move);
            lastSent = key;
          }
          lastMoveAt = frame.time;
        }

        const others = presence.sample(performance.now());
        players.update(others);
        labels.update(others, camera);
      };

      void device.lost.then((info) => {
        if (info.reason === "destroyed") return; // own cleanup
        renderer.stop();
        setGpuError({ reason: "gpu.deviceLost", detail: info.message });
      });

      renderer.start();

      dispose = () => {
        offWorld();
        controls.dispose();
        labels.destroy();
        renderer.destroy();
        gpu.context.unconfigure();
        device.destroy();
      };
    });

    return () => {
      disposed = true;
      dispose?.();
    };
  }, [connection, presence]);

  return (
    <Box sx={{ position: "absolute", inset: 0, overflow: "hidden" }}>
      <canvas
        ref={canvasRef}
        style={{ display: "block", width: "100%", height: "100%" }}
      />
      <Box
        ref={labelsRef}
        sx={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      />
      {!locked && !gpuError && (
        <Paper
          sx={{
            position: "absolute",
            left: "50%",
            bottom: 24,
            transform: "translateX(-50%)",
            px: 2,
            py: 1,
            pointerEvents: "none",
          }}
        >
          <Typography>{t("world.clickToPlay")}</Typography>
        </Paper>
      )}
      {/* mounted throughout, so its dialogs survive capturing the mouse;
          shown while the mouse is free (#195), when it reads the caller's
          role again (#201) */}
      <Box
        sx={{
          position: "absolute",
          top: 12,
          left: 12,
          right: 160, // the lab sheet button
          display: locked ? "none" : "block",
        }}
      >
        <WorldMenu
          lobby={lobby}
          worldId={worldId}
          isPlatformAdmin={isPlatformAdmin}
          shown={!locked}
          onLeave={onLeave}
        />
      </Box>
      {gpuError && (
        <Box
          sx={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            p: 2,
          }}
        >
          <NoWebGpu reason={gpuError.reason} detail={gpuError.detail} />
        </Box>
      )}
    </Box>
  );
}
