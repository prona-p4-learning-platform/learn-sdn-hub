// Inside a world: the terrain streamed by the terrain workers (spec section
// 10, B7), water, world objects and ruins, the sky of the day cycle (#100),
// the other players as boxes with their display names, first-person
// controls and Move at 20 Hz. Until Stage 2 Task 6 brings movement, the
// player stands on the ground under them. The renderer lives behind the
// canvas ref and is never created in tests (jsdom has no WebGPU).

import { useEffect, useRef, useState } from "react";
import { Box, Paper, Typography } from "@mui/material";

import { type Welcome, createTerrain } from "@learn-sdn-hub/automata-core";

import { Camera, EYE_HEIGHT } from "../render/camera";
import { ChunkManager } from "../render/ChunkManager";
import { FrameUniforms } from "../render/frameUniforms";
import { frustumPlanes } from "../render/frustum";
import { ObjectLayer } from "../render/layers/ObjectLayer";
import { SkyLayer } from "../render/layers/SkyLayer";
import { TerrainLayer } from "../render/layers/TerrainLayer";
import { WaterLayer } from "../render/layers/WaterLayer";
import { lightingAt } from "../render/lighting";
import { TerrainWorkerPool } from "../workers/TerrainWorkerPool";
import {
  type GpuProblem,
  configureCanvas,
  requestGpuDevice,
} from "../render/gpu";
import { NameLabels } from "../render/labels";
import { PresenceLayer } from "../render/layers/PresenceLayer";
import { Renderer } from "../render/Renderer";
import { FirstPersonControls } from "../input/FirstPersonControls";
import type { GameConnection } from "../net/GameConnection";
import {
  type Presence,
  fromWireMetres,
  toWireMetres,
  yawFromWire,
  yawToWire,
} from "../world/presence";
import { t } from "../i18n/t";
import type { LobbyClient } from "../net/lobby";
import NoWebGpu from "./NoWebGpu";
import WorldMenu from "./WorldMenu";

const MOVE_INTERVAL_MS = 50; // 20 Hz
const VIEW_DISTANCE = 384; // metres; Task 7 makes it a setting
const OBJECT_DISTANCE = 192;
const LOADED_AROUND = 24; // metres around the player before play starts
const STREAM_EVERY_FRAMES = 4;

// numbers for the review comment (development builds only)
export interface WorldStats {
  fps: number;
  chunksDrawn: number;
  triangles: number;
  objects: number;
  chunkMeanMs: number;
  chunkP95Ms: number;
  chunksMeshed: number;
  pending: number;
  selfTest: string[] | null;
}

interface WorldDebug {
  stats: WorldStats;
  teleport: (x: number, z: number) => void;
  setDayOffset: (ms: number) => void;
  mouths: number[][];
  pond: number[];
  deposits: number[][];
}

interface WorldViewProps {
  connection: GameConnection;
  presence: Presence;
  lobby: LobbyClient;
  welcome: Welcome;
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
  welcome,
  isPlatformAdmin,
  onLeave,
}: WorldViewProps): JSX.Element {
  const { worldId } = welcome;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const [gpuError, setGpuError] = useState<GpuError | null>(null);
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(true);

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

      const camera = new Camera((70 * Math.PI) / 180, 0.1, VIEW_DISTANCE + 256);
      const renderer = new Renderer(gpu);
      const frameUniforms = new FrameUniforms(device);
      const pool = new TerrainWorkerPool(
        welcome.settings,
        welcome.generatorVersion,
        import.meta.env.DEV,
        () =>
          new Worker(new URL("../workers/terrainWorker.ts", import.meta.url), {
            type: "module",
          }),
      );
      const chunks = new ChunkManager(
        device,
        pool,
        VIEW_DISTANCE,
        OBJECT_DISTANCE,
      );
      const terrainLayer = new TerrainLayer(
        device,
        gpu.format,
        camera,
        frameUniforms,
        chunks,
      );
      const objectLayer = new ObjectLayer(
        device,
        gpu.format,
        camera,
        frameUniforms,
        chunks,
      );
      const players = new PresenceLayer(device, gpu.format, camera);
      renderer.addLayer(
        new SkyLayer(device, gpu.format, camera, frameUniforms),
      );
      renderer.addLayer(terrainLayer);
      renderer.addLayer(objectLayer);
      renderer.addLayer(players);
      renderer.addLayer(
        new WaterLayer(device, gpu.format, camera, frameUniforms, chunks),
      );
      const labels = new NameLabels(labelLayer);
      const controls = new FirstPersonControls(canvas, setLocked);
      controls.reset({
        x: fromWireMetres(welcome.x),
        y: fromWireMetres(welcome.y),
        z: fromWireMetres(welcome.z),
        yaw: yawFromWire(welcome.yaw),
      });

      // the same terrain as the workers' and the server's (spec section 9),
      // for the ground under the player until Task 6's movement
      const terrain = createTerrain(welcome.settings, welcome.generatorVersion);
      const welcomedAt = performance.now();
      const stats: WorldStats = {
        fps: 0,
        chunksDrawn: 0,
        triangles: 0,
        objects: 0,
        chunkMeanMs: 0,
        chunkP95Ms: 0,
        chunksMeshed: 0,
        pending: 0,
        selfTest: null,
      };
      // development builds only: numbers for the review comment, and
      // shortcuts for the manual check (no movement check before Task 6)
      let dayOffsetMs = 0;
      if (import.meta.env.DEV) {
        (window as unknown as { automataDebug?: WorldDebug }).automataDebug = {
          stats,
          teleport: (x: number, z: number) => {
            controls.x = x;
            controls.z = z;
            controls.y =
              terrain.surfaceHeightQ(Math.floor(x), Math.floor(z)) / 65_536 + 2;
          },
          setDayOffset: (ms: number) => (dayOffsetMs = ms),
          mouths: terrain.caves.planned.map((c) => [c.mouthX, c.mouthZ]),
          pond: [terrain.plan.pondX, terrain.plan.pondZ],
          deposits: terrain.generation
            .spawnDeposits()
            .map((d) => [d.kind, d.x, d.z]),
        };
        void pool.ready.then((selfTest) => (stats.selfTest = selfTest));
      }

      let lastTime: number | null = null;
      let lastMoveAt = 0;
      let lastSent = "";
      let frameCount = 0;
      let fpsSince = performance.now();
      let fpsFrames = 0;
      let waiting = true;
      renderer.onFrame = (frame) => {
        const seconds =
          lastTime === null ? 0 : Math.min((frame.time - lastTime) / 1000, 0.1);
        lastTime = frame.time;
        if (!waiting) controls.update(seconds);

        // stand on the ground: scan down from a step above the feet
        const ground = terrain.findGround(
          toWireMetres(controls.x),
          toWireMetres(controls.y + 1),
          toWireMetres(controls.z),
        );
        if (ground !== null) controls.y = fromWireMetres(ground);

        camera.x = controls.x;
        camera.y = controls.y + EYE_HEIGHT;
        camera.z = controls.z;
        camera.yaw = controls.yaw;
        camera.pitch = controls.pitch;

        const aspect = frame.width / frame.height;
        if (frameCount++ % STREAM_EVERY_FRAMES === 0) {
          chunks.update(
            camera.x,
            camera.y,
            camera.z,
            frustumPlanes(camera.viewProjection(aspect)),
          );
        }
        if (
          waiting &&
          chunks.readyAround(camera.x, controls.y, camera.z, LOADED_AROUND)
        ) {
          waiting = false;
          setLoading(false);
        }

        const light = lightingAt(
          welcome.dayTimeMs + (performance.now() - welcomedAt) + dayOffsetMs,
        );
        frameUniforms.write(
          camera.viewProjection(aspect),
          light,
          camera,
          VIEW_DISTANCE,
        );

        // Move at 20 Hz, only when something changed
        if (!waiting && frame.time - lastMoveAt >= MOVE_INTERVAL_MS) {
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

        fpsFrames++;
        const now = performance.now();
        if (now - fpsSince >= 1000) {
          const { timing } = chunks;
          const sorted = [...timing.samples].sort((a, b) => a - b);
          stats.fps = (fpsFrames * 1000) / (now - fpsSince);
          stats.chunksDrawn = terrainLayer.drawn;
          stats.triangles = terrainLayer.triangles;
          stats.objects = objectLayer.instances;
          stats.chunksMeshed = timing.count;
          stats.chunkMeanMs = timing.count ? timing.totalMs / timing.count : 0;
          stats.chunkP95Ms = sorted.length
            ? sorted[Math.floor(sorted.length * 0.95)]
            : 0;
          stats.pending = pool.pending;
          fpsSince = now;
          fpsFrames = 0;
        }
      };

      if (import.meta.env.DEV) {
        device.addEventListener("uncapturederror", (event) => {
          console.error(`[automata] WebGPU: ${event.error.message}`);
        });
      }

      void device.lost.then((info) => {
        if (info.reason === "destroyed") return; // own cleanup
        renderer.stop();
        setGpuError({ reason: "gpu.deviceLost", detail: info.message });
      });

      renderer.start();

      dispose = () => {
        controls.dispose();
        labels.destroy();
        renderer.destroy();
        chunks.destroy();
        pool.destroy();
        frameUniforms.destroy();
        gpu.context.unconfigure();
        device.destroy();
      };
    });

    return () => {
      disposed = true;
      dispose?.();
    };
  }, [connection, presence, welcome]);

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
      {loading && !gpuError && (
        <Paper
          sx={{
            position: "absolute",
            left: "50%",
            top: "40%",
            transform: "translate(-50%, -50%)",
            px: 2,
            py: 1,
            pointerEvents: "none",
          }}
        >
          <Typography>{t("world.loadingTerrain")}</Typography>
        </Paper>
      )}
      {!locked && !loading && !gpuError && (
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
