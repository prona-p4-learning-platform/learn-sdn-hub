// Inside a world: the terrain streamed by the terrain workers (spec section
// 10, B7), water, world objects and ruins, the sky of the day cycle (#100),
// the other players as avatars with their display names, first-person
// controls with movement predicted by core's physics and Move at 20 Hz
// (spec section 11), and the map and minimap (Task 7a): M opens the map and
// frees the mouse, M or Esc closes it. The player's settings (Task 7b) apply
// at once through a ref read every frame (keys, mouse, field of view,
// always day, minimap); the device's view distance and graphics quality are
// read once per entry. Stage 3 Task 1 adds the HUD with the hotbar (1-8
// and the wheel pick a slot) and the inventory window on the inventory key
// (Tab by default), which frees the mouse like the map. Task 2 draws the
// entities of the regions around the player (render/entityModels.ts), which
// the prediction collides with, and leaves harvested objects out. Task 3
// adds the crosshair: what it points at within reach, E to pick up stones
// and branches and to open the crafting list at the team's workbench, the
// held left button to fell and mine (input/interaction.ts), the progress
// under the crosshair, and the crafting list in the inventory window. Task
// 4 adds building: the build menu key (Q) opens the build menu, which frees
// the mouse like the inventory; in the build mode a ghost follows the
// crosshair (build/BuildMode.ts, render/layers/GhostLayer.ts), the left
// button places, R turns and the right button stops building; X removes
// the building under the crosshair and E empties a dismantle crate. Task 5
// adds belts: two clicks in the build mode (#236), the wheel for heights
// (#237), and X on a belt for a metre or, held, the whole stretch. Task 6
// adds the container window: E opens a chest, and a pile or crate once not
// all of it fits; G drops the stack in hand, the right button plants a
// sapling in hand, and removing someone's private chest asks first (#32).
// Task 7 adds the player's team: its dialog in the world menu, and the
// banner of an invitation with the team's news (TeamInvite.tsx, #244).
// Task 8 adds health: the bar above the hotbar, the warning in a hazard
// zone, the right button using a healing item in hand (input/healing.ts),
// and the death screen, while which nothing but looking around works, until
// the server puts the player back at the spawn (#246).
// Task 9 adds the chat at the bottom left (ChatPanel.tsx, #253), which frees
// the mouse while a line is typed; V pings what the crosshair points at
// (input/pinging.ts, #252), and the map's form the spot clicked; platform
// admins go to a player from the world menu (#228).
// Task 10 replaces the placeholder boxes: models with collars, avatars that
// show what others hold (#256), the item in the player's own hand
// (render/layers/HeldLayer.ts), icons in every slot and list, and lanterns
// that light caves and nights (render/lights.ts).
// The renderer lives behind the canvas ref and is never created in tests
// (jsdom has no WebGPU).

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Box, Paper, Typography } from "@mui/material";

import {
  type BuildingId,
  type ChatChannel,
  type ContainerOp,
  type Entity,
  type GatherOp,
  MOVE_FLAGS,
  ONE,
  type ItemId,
  type RecipeId,
  type Rotation,
  type TeamOp,
  type UserSettings,
  type Welcome,
  createTerrain,
  eyeOf,
  healingOf,
  sameKey,
  teamPreview,
  workbenchInReach,
} from "@learn-sdn-hub/automata-core";

import { BUILD_RANGE } from "../build/aim";
import { BuildMode } from "../build/BuildMode";
import { Camera, fovFromHorizontal } from "../render/camera";
import { ChunkManager } from "../render/ChunkManager";
import { FrameUniforms } from "../render/frameUniforms";
import { frustumPlanes } from "../render/frustum";
import { forward } from "../render/math";
import { EntityLayer } from "../render/layers/EntityLayer";
import { GhostLayer } from "../render/layers/GhostLayer";
import { HeldLayer } from "../render/layers/HeldLayer";
import { ObjectLayer } from "../render/layers/ObjectLayer";
import { SkyLayer } from "../render/layers/SkyLayer";
import { TerrainLayer } from "../render/layers/TerrainLayer";
import { WaterLayer } from "../render/layers/WaterLayer";
import { lightingAt } from "../render/lighting";
import { LanternLights } from "../render/lights";
import { MapTiles } from "../render/map/MapCanvas";
import { TerrainWorkerPool } from "../workers/TerrainWorkerPool";
import { resultChecksum } from "../workers/checksum";
import type { TerrainRequest } from "../workers/messages";
import {
  type GpuProblem,
  configureCanvas,
  requestGpuDevice,
} from "../render/gpu";
import { NameLabels, PingLabels } from "../render/labels";
import { loadModels } from "../render/models";
import { undergroundOf } from "../render/underground";
import { PresenceLayer } from "../render/layers/PresenceLayer";
import { Renderer } from "../render/Renderer";
import {
  FirstPersonControls,
  type HotbarChange,
} from "../input/FirstPersonControls";
import { Healing } from "../input/healing";
import { Interaction, aimAt } from "../input/interaction";
import { pingPoint } from "../input/pinging";
import { Planting } from "../input/planting";
import type { AnswerCode, GameConnection, Reply } from "../net/GameConnection";
import { PlayerMovement, moveInput } from "../world/movement";
import {
  type Presence,
  type RemotePlayer,
  yawFromWire,
  yawToWire,
} from "../world/presence";
import { t } from "../i18n/t";
import type { LobbyClient } from "../net/lobby";
import type { ChatState } from "../world/chat";
import type { ContainerState } from "../world/container";
import type { EntityState } from "../world/entities";
import type { GatherState } from "../world/gathering";
import type { HealthState } from "../world/health";
import type { InventoryState } from "../world/inventory";
import type { MapState } from "../world/mapState";
import type { PingState } from "../world/pings";
import type { TeamState } from "../world/team";
import type { UnlockState } from "../world/unlocks";
import BuildMenu from "./BuildMenu";
import ChatPanel from "./ChatPanel";
import ConfirmDialog from "./ConfirmDialog";
import ContainerWindow from "./ContainerWindow";
import DeathScreen from "./DeathScreen";
import type { GiveHandler } from "./GiveDialog";
import HazardWarning from "./HazardWarning";
import Hud from "./Hud";
import InventoryWindow from "./InventoryWindow";
import MapOverlay from "./MapOverlay";
import Minimap, { MINIMAP_PIXELS } from "./Minimap";
import { type DeviceSettings, keyName, qualityOf } from "../settings/settings";
import NoWebGpu from "./NoWebGpu";
import TeamInvite, { type TeamHandler } from "./TeamInvite";
import type { MoveRequest } from "./useSlotMoves";
import { useHealth } from "./useHealth";
import { useTeam } from "./useTeam";
import WorldMenu from "./WorldMenu";

const MOVE_INTERVAL_MS = 50; // 20 Hz
const LOADED_AROUND = 24; // metres around the player before play starts
const STREAM_EVERY_FRAMES = 4;
const AIM_EVERY_FRAMES = 2;

function codeOf(reply: Reply): AnswerCode {
  return reply.type === "WorldList" ? "protocol.malformed" : reply.code;
}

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
  corrections: number; // PositionCorrections received
  entities: number; // entities drawn (Stage 3 Task 2)
  regions: number; // regions subscribed to
}

// development builds only, for manual and scripted checks; movement itself
// goes through the server's check like every player's
interface WorldDebug {
  stats: WorldStats;
  setDayOffset: (ms: number) => void;
  face: (x: number, z: number) => void; // turns towards a point
  pose: () => {
    x: number;
    y: number;
    z: number;
    grounded: boolean;
    crouched: boolean;
    swimming: boolean;
    wading: boolean;
    flying: boolean;
    v: number[];
    wanted: unknown;
  };
  spawn: number[];
  mouths: number[][];
  // per planned cave, the ends of its entrance tunnels [x, y, z]
  entrances: number[][][];
  pond: number[];
  deposits: number[][];
  heightAt: (x: number, z: number) => number; // the surface, metres
  objectsNear: (kind: number, radius: number) => number[][]; // [x, z]
  others: () => RemotePlayer[];
  // a checksum of what this client's terrain workers make for a request,
  // to compare two clients (Stage 2 Task 8)
  workerChecksum: (request: TerrainRequest) => Promise<string | null>;
  dayTimeMs: () => number; // the time of day this client shows
  explored: () => { tiles: number; cells: number }; // the explored area
  // the inventory as this client shows it (Stage 3 Task 1)
  inventory: () => {
    selected: number;
    slots: { slot: number; item: string; count: number }[];
  };
  // Stage 3 Task 2: the entities this client knows, and placing and
  // removing them directly (platform admins with AUTOMATA_DEV_COMMANDS)
  entities: () => Entity[];
  harvested: (objectId: string) => boolean;
  place: (
    kind: BuildingId,
    x: number,
    y: number,
    z: number,
    rotation?: Rotation,
    height?: number,
  ) => Promise<unknown>;
  remove: (entityId: number) => Promise<unknown>;
  // Stage 3 Task 3: what the crosshair points at, turning to look at a
  // point, the objects and deposits around with their ids, gathering and
  // crafting requests, the team's unlocks and the gathering progress
  aim: () => unknown;
  lookAt: (x: number, y: number, z: number) => void;
  targetsNear: (
    radius: number,
  ) => { id: string; kind: number; x: number; z: number; d: number }[];
  gather: (op: GatherOp) => Promise<unknown>;
  craft: (recipe: RecipeId, count?: number) => Promise<unknown>;
  unlocks: () => { tier: number; obtained: string[] };
  gatherProgress: () => unknown;
  // Task 4: the build mode (a kind, or null to stop), its ghost, and
  // placing, removing and taking from a crate as players do
  build: (kind: BuildingId | null, rotation?: Rotation) => void;
  ghost: () => unknown;
  placeBuilding: (
    kind: BuildingId,
    x: number,
    y: number,
    z: number,
    rotation?: Rotation,
  ) => Promise<unknown>;
  removeBuilding: (entityId: number, metre?: number) => Promise<unknown>;
  // Task 5: a belt between two cells [x, y, z], as the second click sends
  dragBelt: (
    from: [number, number, number],
    to: [number, number, number],
    first?: "x" | "z",
  ) => Promise<unknown>;
  take: (entityId: number) => Promise<unknown>;
  // Task 6: the open container's view, container requests (open through
  // openContainer, so the window shows), dropping a slot, and planting
  container: () => unknown;
  openContainer: (entityId: number) => void;
  containerOp: (op: ContainerOp) => Promise<unknown>;
  drop: (slot: number, count?: number) => Promise<unknown>;
  plantTarget: () => unknown;
  plant: (x: number, z: number) => Promise<unknown>;
  // Task 7: the player's team as last sent, and team requests
  team: () => unknown;
  teamOp: (op: TeamOp) => Promise<unknown>;
  // Task 8: health as last sent, using the item in hand as the right button
  // does, and the player's death crates
  health: () => unknown;
  useItem: () => Promise<unknown>;
  deathCrates: () => unknown;
  // Task 9: the chat's lines, the pings that show, and what sends them; the
  // other players by id, and going to one (platform admins)
  chat: () => unknown;
  say: (channel: ChatChannel, text: string) => Promise<unknown>;
  pings: () => unknown;
  ping: (x: number, y: number, z: number) => Promise<unknown>;
  pingTarget: () => unknown;
  players: () => { playerId: number; displayName: string }[];
  goTo: (playerId: number) => Promise<unknown>;
}

interface WorldViewProps {
  connection: GameConnection;
  presence: Presence;
  lobby: LobbyClient;
  welcome: Welcome;
  map: MapState; // fed by the session since Welcome
  inventory: InventoryState; // fed by the session since Welcome
  entities: EntityState; // fed by the session since Welcome
  unlocks: UnlockState; // fed by the session since Welcome
  gathering: GatherState; // fed by the session since Welcome
  container: ContainerState; // fed by the session since Welcome
  team: TeamState; // fed by the session since Welcome
  health: HealthState; // fed by the session since Welcome
  chat: ChatState; // fed by the session since Welcome
  pings: PingState; // fed by the session since Welcome
  isPlatformAdmin: boolean;
  settings: UserSettings;
  device: DeviceSettings;
  // true while a dialog over the world (the settings or the lab sheet)
  // takes the keys
  paused: boolean;
  onOpenSettings: () => void;
  onOpenLabSheet: () => void;
  onMinimapShown: (shown: boolean) => void;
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
  map,
  inventory,
  entities,
  unlocks,
  gathering,
  container,
  team,
  health,
  chat,
  pings,
  isPlatformAdmin,
  settings,
  device,
  paused,
  onOpenSettings,
  onOpenLabSheet,
  onMinimapShown,
  onLeave,
}: WorldViewProps): JSX.Element {
  const { worldId } = welcome;
  useTeam(team); // the player's team changes when they join or leave one
  const dead = useHealth(health).dead !== null;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const [gpuError, setGpuError] = useState<GpuError | null>(null);
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tiles, setTiles] = useState<MapTiles | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [buildMenuOpen, setBuildMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  // the world menu's height while it shows (0 while hidden), which a
  // top-left minimap moves below
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuHeight, setMenuHeight] = useState(0);
  // the device settings as they were on entering (they apply per entry)
  const [entryDevice] = useState(device);
  const settingsRef = useRef(settings);
  const controlsRef = useRef<FirstPersonControls | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
    controlsRef.current?.configure(settings);
  }, [settings]);

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setMenuHeight(menu.offsetHeight));
    observer.observe(menu);
    return () => observer.disconnect();
  }, []);

  // the container window shows while the server's view of one is open
  useSyncExternalStore(
    useCallback((listener) => container.subscribe(listener), [container]),
    () => container.version,
  );
  const containerId = container.view?.entityId ?? null;
  const containerOpen = containerId !== null;
  // someone's private container the player asked to remove (#32)
  const [confirmRemove, setConfirmRemove] = useState<{
    entityId: number;
    owner: string;
  } | null>(null);

  // closes the container without taking the mouse
  const leaveContainer = useCallback(() => {
    if (container.close()) {
      void connection.request({ type: "Container", op: "close" });
    }
  }, [connection, container]);

  const openMap = useCallback(() => {
    if (document.pointerLockElement) document.exitPointerLock();
    leaveContainer();
    setInventoryOpen(false);
    setBuildMenuOpen(false);
    setChatOpen(false);
    setMapOpen(true);
  }, [leaveContainer]);

  const openChat = useCallback(() => {
    if (document.pointerLockElement) document.exitPointerLock();
    leaveContainer();
    setMapOpen(false);
    setInventoryOpen(false);
    setBuildMenuOpen(false);
    setChatOpen(true);
  }, [leaveContainer]);

  // whether a workbench of the team is within reach, from the predicted
  // pose; set while the renderer runs
  const workbenchCheck = useRef<(() => boolean) | null>(null);
  const [atWorkbench, setAtWorkbench] = useState(false);

  const openInventory = useCallback(() => {
    if (health.dead) return;
    if (document.pointerLockElement) document.exitPointerLock();
    leaveContainer();
    setMapOpen(false);
    setBuildMenuOpen(false);
    setChatOpen(false);
    setAtWorkbench(workbenchCheck.current?.() ?? false);
    setInventoryOpen(true);
  }, [leaveContainer, health]);

  const openBuildMenu = useCallback(() => {
    if (health.dead) return;
    if (document.pointerLockElement) document.exitPointerLock();
    leaveContainer();
    setMapOpen(false);
    setInventoryOpen(false);
    setChatOpen(false);
    setBuildMenuOpen(true);
  }, [leaveContainer, health]);

  // Container requests (Task 6); the server sends the next view
  const containerRequest = useCallback(
    async (op: ContainerOp): Promise<AnswerCode> =>
      codeOf(await connection.request({ type: "Container", ...op })),
    [connection],
  );
  const openContainer = useCallback(
    (entityId: number) => {
      container.expect(entityId);
      void containerRequest({ op: "open", entityId }).then((code) => {
        if (code === "ok") return;
        container.refused(entityId);
        gathering.refuse(code, performance.now());
      });
    },
    [container, containerRequest, gathering],
  );
  // E on a pile or crate takes what fits; the window shows what stays, or
  // what a platform admin may only look at
  const takeAll = useCallback(
    async (entityId: number): Promise<void> => {
      const reply = await connection.request({
        type: "Container",
        op: "takeAll",
        entityId,
      });
      const code = codeOf(reply);
      const left = reply.type === "Result" ? reply.data?.left : undefined;
      const some = typeof left === "number" && left > 0;
      if (some || code === "inventory.full" || code === "container.readOnly") {
        openContainer(entityId);
      } else if (code !== "ok") gathering.refuse(code, performance.now());
    },
    [connection, gathering, openContainer],
  );
  // X, or its confirmation for someone's private container (#32)
  const removeEntity = useCallback(
    async (entityId: number, metre?: number, destroy = false) => {
      const reply = await connection.request({
        type: "Build",
        op: "remove",
        entityId,
        ...(metre === undefined ? {} : { metre }),
        ...(destroy ? { destroy } : {}),
      });
      const code = codeOf(reply);
      if (code === "container.confirm" && reply.type === "Result") {
        if (document.pointerLockElement) document.exitPointerLock();
        const owner = reply.data?.owner;
        setConfirmRemove({
          entityId,
          owner: typeof owner === "string" ? owner : "",
        });
      } else if (code !== "ok") gathering.refuse(code, performance.now());
    },
    [connection, gathering],
  );

  // with a sapling in hand the right button plants it (#41)
  const planting = useMemo(
    () =>
      new Planting(
        async (op) =>
          codeOf(await connection.request({ type: "Build", ...op })),
        (code) => gathering.refuse(code, performance.now()),
      ),
    [connection, gathering],
  );

  // with a healing item in hand the right button uses it (#247)
  const healing = useMemo(
    () =>
      new Healing(
        async () =>
          codeOf(await connection.request({ type: "Player", op: "useItem" })),
        (code) => gathering.refuse(code, performance.now()),
      ),
    [connection, gathering],
  );

  // the build mode (Task 4): the server answers a place request
  const build = useMemo(
    () =>
      new BuildMode(
        async (op) => {
          const reply = await connection.request({ type: "Build", ...op });
          return reply.type === "WorldList" ? "protocol.malformed" : reply.code;
        },
        (code) => gathering.refuse(code, performance.now()),
      ),
    [connection, gathering],
  );

  // E and the held button on what the crosshair points at (Task 3)
  const interaction = useMemo(
    () =>
      new Interaction(
        async (op) => {
          const reply = await connection.request({ type: "Gather", ...op });
          return reply.type === "WorldList" ? "protocol.malformed" : reply.code;
        },
        (code) => gathering.refuse(code, performance.now()),
        (bench) => {
          if (bench.teamId === team.teamId) openInventory();
        },
        {
          // E on a chest (Task 6), and on a pile or a dismantle crate, X on
          // a building (Task 4), or on a metre of a belt (Task 5)
          open: (chest) => openContainer(chest.entityId),
          take: ({ entityId }) => void takeAll(entityId),
          remove: ({ entityId }, metre) => void removeEntity(entityId, metre),
        },
      ),
    [
      connection,
      gathering,
      team,
      openInventory,
      openContainer,
      takeAll,
      removeEntity,
    ],
  );

  const craftItems = useCallback(
    async (recipe: RecipeId, count: number): Promise<AnswerCode> => {
      const reply = await connection.request({ type: "Craft", recipe, count });
      return reply.type === "WorldList" ? "protocol.malformed" : reply.code;
    },
    [connection],
  );

  // closing the inventory or the map by a key or a click goes back into
  // the game, so the world menu does not show (Esc frees the mouse, and
  // the browser refuses the lock then)
  const closeInventory = useCallback(() => {
    setInventoryOpen(false);
    controlsRef.current?.capture();
  }, []);
  const closeMap = useCallback(() => {
    setMapOpen(false);
    controlsRef.current?.capture();
  }, []);
  const closeBuildMenu = useCallback(() => {
    setBuildMenuOpen(false);
    controlsRef.current?.capture();
  }, []);
  const closeContainer = useCallback(() => {
    leaveContainer();
    controlsRef.current?.capture();
  }, [leaveContainer]);
  const closeChat = useCallback(() => {
    setChatOpen(false);
    controlsRef.current?.capture();
  }, []);
  const closeConfirm = useCallback(() => {
    setConfirmRemove(null);
    controlsRef.current?.capture();
  }, []);

  // an opened container frees the mouse and closes the other windows; when
  // the server closes it (empty, removed), the game goes on
  useEffect(() => {
    if (!containerOpen) return;
    if (document.pointerLockElement) document.exitPointerLock();
    setMapOpen(false);
    setInventoryOpen(false);
    setBuildMenuOpen(false);
    setChatOpen(false);
  }, [containerOpen]);
  useEffect(
    () => container.onEnded(() => controlsRef.current?.capture()),
    [container],
  );
  const chooseBuilding = useCallback(
    (kind: BuildingId | null) => {
      build.select(kind);
      closeBuildMenu();
    },
    [build, closeBuildMenu],
  );

  // capturing the mouse again closes the inventory and container windows,
  // the build menu and the chat
  useEffect(() => {
    if (locked) {
      setInventoryOpen(false);
      setBuildMenuOpen(false);
      setChatOpen(false);
      leaveContainer();
    }
  }, [locked, leaveContainer]);

  // death ends what the player was doing; a window that had the mouse gives
  // it back, so they play on at the spawn
  useEffect(() => {
    if (!dead) return;
    interaction.release();
    interaction.removeCancel();
    build.select(null);
    setConfirmRemove(null);
    if (!inventoryOpen && !buildMenuOpen) return;
    setInventoryOpen(false);
    setBuildMenuOpen(false);
    controlsRef.current?.capture();
  }, [dead, interaction, build, inventoryOpen, buildMenuOpen]);

  // the map key (M by default) opens and closes the map, the inventory key
  // (Tab) the inventory window, Esc closes either; the inventory key, the
  // interact key (E) and Esc close a container; not while typing or while
  // the settings are open
  const mapKey = settings.keys.map;
  const inventoryKey = settings.keys.inventory;
  const buildKey = settings.keys.buildMenu;
  const interactKey = settings.keys.interact;
  const asking = confirmRemove !== null;
  useEffect(() => {
    if (paused || asking) return;
    const keyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, [contenteditable]")) return;
      if (sameKey(event.code, mapKey) && !event.repeat) {
        if (mapOpen) closeMap();
        else openMap();
      } else if (sameKey(event.code, inventoryKey)) {
        // Tab would move the focus
        event.preventDefault();
        if (event.repeat) return;
        if (containerOpen) closeContainer();
        else if (inventoryOpen) closeInventory();
        else openInventory();
      } else if (
        containerOpen &&
        !event.repeat &&
        (sameKey(event.code, interactKey) || event.code === "Escape")
      ) {
        closeContainer();
      } else if (sameKey(event.code, buildKey) && !event.repeat) {
        if (buildMenuOpen) closeBuildMenu();
        else openBuildMenu();
      } else if (
        event.code === "Escape" &&
        (mapOpen || inventoryOpen || buildMenuOpen)
      ) {
        if (mapOpen) closeMap();
        if (inventoryOpen) closeInventory();
        if (buildMenuOpen) closeBuildMenu();
      }
    };
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  }, [
    mapOpen,
    inventoryOpen,
    buildMenuOpen,
    containerOpen,
    openMap,
    openInventory,
    openBuildMenu,
    closeMap,
    closeInventory,
    closeBuildMenu,
    closeContainer,
    mapKey,
    inventoryKey,
    buildKey,
    interactKey,
    paused,
    asking,
  ]);

  // Inventory requests (Stage 3 Task 1); the server sends the next view
  const moveItems = useCallback(
    async (request: MoveRequest): Promise<AnswerCode> => {
      const reply = await connection.request({ type: "Inventory", ...request });
      return reply.type === "WorldList" ? "protocol.malformed" : reply.code;
    },
    [connection],
  );
  const giveItems: GiveHandler = useCallback(
    async (item: ItemId, count: number) => {
      const reply = await connection.request({
        type: "Inventory",
        op: "give",
        item,
        count,
      });
      if (reply.type !== "Result") {
        return {
          code: reply.type === "Failed" ? reply.code : "protocol.malformed",
        };
      }
      const added = reply.data?.added;
      return {
        code: reply.code,
        added: typeof added === "number" ? added : undefined,
      };
    },
    [connection],
  );

  const teamRequest: TeamHandler = useCallback(
    async (op) => {
      const reply = await connection.request({ type: "Team", ...op });
      const preview = reply.type === "Result" ? teamPreview(reply.data) : null;
      return { code: codeOf(reply), ...(preview === null ? {} : { preview }) };
    },
    [connection],
  );

  // the chat and pings (Task 9); the server sends the lines and pings back
  const say = useCallback(
    async (channel: ChatChannel, text: string): Promise<AnswerCode> =>
      codeOf(
        await connection.request({ type: "Chat", op: "say", channel, text }),
      ),
    [connection],
  );
  const pingAt = useCallback(
    async (at: { x: number; y: number; z: number }): Promise<AnswerCode> =>
      codeOf(
        await connection.request({
          type: "Chat",
          op: "ping",
          x: Math.round(at.x * 256),
          y: Math.round(at.y * 256),
          z: Math.round(at.z * 256),
        }),
      ),
    [connection],
  );
  // a spot of the map: on the ground, or on the water; set while the
  // renderer runs
  const surfaceAt = useRef<((x: number, z: number) => number) | null>(null);
  const pingOnMap = useCallback(
    (x: number, z: number) =>
      pingAt({ x, y: Math.max(0, surfaceAt.current?.(x, z) ?? 0), z }),
    [pingAt],
  );
  const goTo = useCallback(
    async (playerId: number): Promise<AnswerCode> =>
      codeOf(
        await connection.request({ type: "Player", op: "goTo", playerId }),
      ),
    [connection],
  );

  const addMarker = useCallback(
    async (x: number, z: number, label: string): Promise<AnswerCode> => {
      const reply = await connection.request({
        type: "AddMapMarker",
        x: Math.round(x * 256),
        z: Math.round(z * 256),
        label,
      });
      return reply.type === "WorldList" ? "protocol.malformed" : reply.code;
    },
    [connection],
  );
  const removeMarker = useCallback(
    async (markerId: number): Promise<AnswerCode> => {
      const reply = await connection.request({
        type: "RemoveMapMarker",
        markerId,
      });
      return reply.type === "WorldList" ? "protocol.malformed" : reply.code;
    },
    [connection],
  );

  const returnToSpawn = useCallback(async (): Promise<AnswerCode> => {
    const reply = await connection.request({ type: "ReturnToSpawn" });
    return reply.type === "WorldList" ? "protocol.malformed" : reply.code;
  }, [connection]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const labelLayer = labelsRef.current;
    if (!canvas || !labelLayer) return;

    let disposed = false;
    let dispose: (() => void) | undefined;

    void Promise.all([requestGpuDevice(), loadModels()]).then(([result]) => {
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

      const viewDistance = entryDevice.viewDistance;
      const quality = qualityOf(entryDevice.quality);
      const camera = new Camera(
        fovFromHorizontal(settingsRef.current.fieldOfView, 16 / 9),
        0.1,
        viewDistance + 256,
      );
      const renderer = new Renderer(gpu);
      renderer.renderScale = quality.renderScale;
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
      // the same terrain as the workers' and the server's (spec section 9):
      // movement is predicted against it and checked by the server
      const terrain = createTerrain(welcome.settings, welcome.generatorVersion);
      const underground = undergroundOf(
        (x, z) => terrain.surfaceHeightQ(Math.floor(x), Math.floor(z)) / ONE,
      );
      const mapTiles = new MapTiles(pool);
      setTiles(mapTiles);
      const chunks = new ChunkManager(
        device,
        pool,
        viewDistance,
        quality.objectDistance,
        entities,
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
        entities,
      );
      const entityLayer = new EntityLayer(
        device,
        gpu.format,
        camera,
        frameUniforms,
        entities,
        underground,
      );
      const lanterns = new LanternLights(entities);
      const players = new PresenceLayer(
        device,
        gpu.format,
        camera,
        frameUniforms,
        underground,
      );
      const held = new HeldLayer(
        device,
        gpu.format,
        camera,
        frameUniforms,
        underground,
      );
      renderer.addLayer(
        new SkyLayer(device, gpu.format, camera, frameUniforms),
      );
      renderer.addLayer(terrainLayer);
      renderer.addLayer(objectLayer);
      renderer.addLayer(entityLayer);
      renderer.addLayer(players);
      renderer.addLayer(
        new WaterLayer(device, gpu.format, camera, frameUniforms, chunks),
      );
      renderer.addLayer(
        new GhostLayer(device, gpu.format, camera, frameUniforms, build),
      );
      renderer.addLayer(held);
      const labels = new NameLabels(labelLayer);
      const pingLabels = new PingLabels(labelLayer);
      // 1-8 and the wheel pick the hotbar slot in hand; the server keeps it.
      // Rolled up, the wheel raises what the build mode places instead, if
      // that has a height (#237).
      const onHotbar = (change: HotbarChange) => {
        if (health.dead) return;
        if ("step" in change && build.raise(change.step === 1 ? -1 : 1)) return;
        const before = inventory.selected;
        if ("slot" in change) inventory.select(change.slot);
        else inventory.step(change.step);
        if (inventory.selected === before) return;
        void connection.request({
          type: "Inventory",
          op: "select",
          slot: inventory.selected,
        });
      };
      const inHand = () => inventory.stackAt(inventory.selected)?.item;
      const saplingInHand = () => inHand() === "sapling";
      // G drops the whole stack in hand (#140)
      const dropSelected = () => {
        const slot = inventory.selected;
        if (inventory.stackAt(slot) === null) return;
        void connection
          .request({ type: "Inventory", op: "drop", slot })
          .then((reply) => {
            const code = codeOf(reply);
            if (code !== "ok") gathering.refuse(code, performance.now());
          });
      };
      // V: what the crosshair points at, up to the view distance (#252)
      const pingTarget = () =>
        pingPoint(
          [camera.x, camera.y, camera.z],
          forward(controls.yaw, controls.pitch),
          movement.physics,
          viewDistance,
        );
      const ping = () => {
        const at = pingTarget();
        if (at === null) return;
        void pingAt(at).then((code) => {
          if (code !== "ok") gathering.refuse(code, performance.now());
        });
      };
      const controls = new FirstPersonControls(
        canvas,
        setLocked,
        isPlatformAdmin,
        onHotbar,
        (action) => {
          // a button or key coming up still counts
          const ends = action === "release" || action === "removeCancel";
          if (action === "ping")
            ping(); // the dead do too
          else if (health.dead && !ends) return;
          else if (action === "interact") interaction.interact();
          // buildings within the build reach, as the server allows (no
          // regions: entities only)
          else if (action === "removeUp") interaction.removeUp();
          else if (action === "removeCancel") interaction.removeCancel();
          else if (action === "remove") {
            interaction.remove(
              aimAt(
                [camera.x, camera.y, camera.z],
                forward(controls.yaw, controls.pitch),
                [],
                entities.set,
                BUILD_RANGE,
              ),
            );
          } else if (action === "rotate") build.rotate();
          else if (action === "drop") dropSelected();
          else if (action === "cancel" && build.kind !== null) build.cancel();
          else if (action === "cancel") {
            const item = inHand();
            if (saplingInHand()) planting.plant();
            else if (item !== undefined && healingOf(item) !== null) {
              healing.use(performance.now());
            }
          }
          // in the build mode the left button places instead of gathering
          else if (action === "press" && build.kind !== null) build.place();
          else if (action === "press") interaction.press();
          else interaction.release();
        },
      );
      controls.configure(settingsRef.current);
      controlsRef.current = controls;
      controls.face(yawFromWire(welcome.yaw));

      const movement = new PlayerMovement(terrain, welcome, entities.set);
      const offWorld = connection.onWorldMessage((message) => {
        if (message.type === "PositionCorrection") movement.correct(message);
      });
      workbenchCheck.current = () => {
        const body = movement.state;
        return workbenchInReach(
          entities.set,
          team.teamId,
          eyeOf(body.x, body.y, body.z, body.crouched),
        );
      };
      surfaceAt.current = (x, z) =>
        terrain.surfaceHeightQ(Math.floor(x), Math.floor(z)) / ONE;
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
        corrections: 0,
        entities: 0,
        regions: 0,
      };
      let dayOffsetMs = 0;
      if (import.meta.env.DEV) {
        (window as unknown as { automataDebug?: WorldDebug }).automataDebug = {
          stats,
          setDayOffset: (ms: number) => (dayOffsetMs = ms),
          face: (x: number, z: number) =>
            controls.face(Math.atan2(x - movement.x, -(z - movement.z))),
          pose: () => {
            const body = movement.state;
            return {
              x: movement.x,
              y: movement.y,
              z: movement.z,
              grounded: body.grounded,
              crouched: body.crouched,
              swimming: body.swimming,
              wading: body.wading,
              flying: body.flying,
              v: [body.vx, body.vy, body.vz],
              wanted: controls.wanted(),
            };
          },
          spawn: [terrain.spawn.x / 256, terrain.spawn.z / 256],
          mouths: terrain.caves.planned.map((c) => [c.mouthX, c.mouthZ]),
          entrances: terrain.caves.planned.map((c) =>
            c.tunnels
              .slice(0, c.entranceTunnels)
              .map((t) => [t.bx, t.by, t.bz]),
          ),
          pond: [terrain.plan.pondX, terrain.plan.pondZ],
          deposits: terrain.generation
            .spawnDeposits()
            .map((d) => [d.kind, d.x, d.z]),
          heightAt: (x: number, z: number) =>
            terrain.surfaceHeightQ(Math.floor(x), Math.floor(z)) / 65_536,
          objectsNear: (kind: number, radius: number) => {
            const rx = terrain.regionOf(Math.floor(movement.x));
            const rz = terrain.regionOf(Math.floor(movement.z));
            const found: number[][] = [];
            for (let dx = -1; dx <= 1; dx++) {
              for (let dz = -1; dz <= 1; dz++) {
                for (const o of terrain.objectsIn(rx + dx, rz + dz)) {
                  const d = Math.hypot(o.x - movement.x, o.z - movement.z);
                  if (o.kind === kind && d <= radius) found.push([o.x, o.z, d]);
                }
              }
            }
            return found.sort((a, b) => a[2] - b[2]);
          },
          others: () => presence.sample(performance.now()),
          workerChecksum: async (request: TerrainRequest) => {
            const result = await pool.request(
              `debug:${JSON.stringify(request)}`,
              request,
              0,
            );
            return result === null ? null : resultChecksum(result);
          },
          dayTimeMs: () =>
            welcome.dayTimeMs + (performance.now() - welcomedAt) + dayOffsetMs,
          explored: () => {
            const tiles = map.explored.tiles();
            let cells = 0;
            for (const tile of tiles) {
              for (const byte of tile.bits) {
                for (let b = byte; b > 0; b >>= 1) cells += b & 1;
              }
            }
            return { tiles: tiles.length, cells };
          },
          inventory: () => {
            const slots: { slot: number; item: string; count: number }[] = [];
            for (let slot = 0; slot <= 40; slot++) {
              const stack = inventory.stackAt(slot);
              if (stack) slots.push({ slot, ...stack });
            }
            return { selected: inventory.selected, slots };
          },
          entities: () => entities.entities(),
          harvested: (objectId: string) => entities.set.isHarvested(objectId),
          place: (kind, x, y, z, rotation = 0, height) =>
            connection.request({
              type: "Build",
              op: "devPlace",
              kind,
              x,
              y,
              z,
              rotation,
              ...(height === undefined ? {} : { height }),
            }),
          remove: (entityId: number) =>
            connection.request({ type: "Build", op: "devRemove", entityId }),
          aim: () => interaction.aim,
          lookAt: (x: number, y: number, z: number) => {
            const dx = x - camera.x;
            const dy = y - camera.y;
            const dz = z - camera.z;
            controls.yaw = Math.atan2(dx, -dz);
            controls.pitch = Math.atan2(dy, Math.hypot(dx, dz));
          },
          targetsNear: (radius: number) => {
            const rx = terrain.regionOf(Math.floor(movement.x));
            const rz = terrain.regionOf(Math.floor(movement.z));
            const found: {
              id: string;
              kind: number;
              x: number;
              z: number;
              d: number;
            }[] = [];
            for (let dx = -1; dx <= 1; dx++) {
              for (let dz = -1; dz <= 1; dz++) {
                const targets = [
                  ...terrain.objectsIn(rx + dx, rz + dz),
                  ...terrain
                    .depositsIn(rx + dx, rz + dz)
                    .map((d) => ({ ...d, kind: 5 })),
                ];
                for (const o of targets) {
                  if (entities.set.isHarvested(o.id)) continue;
                  const d = Math.hypot(o.x - movement.x, o.z - movement.z);
                  if (d <= radius) {
                    found.push({ id: o.id, kind: o.kind, x: o.x, z: o.z, d });
                  }
                }
              }
            }
            return found.sort((a, b) => a.d - b.d);
          },
          gather: (op: GatherOp) =>
            connection.request({ type: "Gather", ...op }),
          craft: (recipe: RecipeId, count = 1) =>
            connection.request({ type: "Craft", recipe, count }),
          unlocks: () => ({
            tier: unlocks.unlocks.tier,
            obtained: [...unlocks.unlocks.obtained],
          }),
          gatherProgress: () => gathering.progress,
          build: (kind, rotation) => {
            build.select(kind);
            while (rotation !== undefined && build.rotation !== rotation) {
              build.rotate();
            }
          },
          ghost: () => build.ghost,
          placeBuilding: (kind, x, y, z, rotation = 0) =>
            connection.request({
              type: "Build",
              op: "place",
              kind,
              x,
              y,
              z,
              rotation,
            }),
          removeBuilding: (entityId: number, metre?: number) =>
            connection.request({
              type: "Build",
              op: "remove",
              entityId,
              ...(metre === undefined ? {} : { metre }),
            }),
          dragBelt: (from, to, first = "x") =>
            connection.request({
              type: "Build",
              op: "drag",
              kind: "beltT1",
              from: { x: from[0], y: from[1], z: from[2] },
              to: { x: to[0], y: to[1], z: to[2] },
              first,
            }),
          take: (entityId: number) =>
            connection.request({
              type: "Container",
              op: "takeAll",
              entityId,
            }),
          container: () => container.view,
          openContainer,
          containerOp: (op) => connection.request({ type: "Container", ...op }),
          drop: (slot, count) =>
            connection.request({
              type: "Inventory",
              op: "drop",
              slot,
              ...(count === undefined ? {} : { count }),
            }),
          plantTarget: () => planting.target,
          plant: (x, z) =>
            connection.request({ type: "Build", op: "plant", x, z }),
          team: () => team.view,
          teamOp: (op) => connection.request({ type: "Team", ...op }),
          health: () => health.view,
          useItem: () => connection.request({ type: "Player", op: "useItem" }),
          deathCrates: () => map.crates,
          chat: () => chat.lines,
          say,
          pings: () => pings.at(performance.now()),
          ping: (x, y, z) => pingAt({ x, y, z }),
          pingTarget,
          players: () => presence.names(),
          goTo,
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
        const frameMs = lastTime === null ? 0 : frame.time - lastTime;
        lastTime = frame.time;
        // the player waits until the ground around them is loaded, and
        // stays where they are while dead
        const still = waiting || health.dead;
        if (!still) movement.step(moveInput(controls.wanted()), frameMs);

        camera.x = movement.x;
        camera.y = movement.y + movement.eyeHeight;
        camera.z = movement.z;
        camera.yaw = controls.yaw;
        camera.pitch = controls.pitch;
        map.moveTo(movement.x, movement.z, controls.yaw);

        const aspect = frame.width / frame.height;
        camera.fovY = fovFromHorizontal(
          settingsRef.current.fieldOfView,
          aspect,
        );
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
          chunks.readyAround(camera.x, movement.y, camera.z, LOADED_AROUND)
        ) {
          waiting = false;
          setLoading(false);
        }
        if (health.dead) {
          interaction.update(null);
          planting.update(null);
        } else if (!waiting && frameCount % AIM_EVERY_FRAMES === 0) {
          interaction.update(
            aimAt(
              [camera.x, camera.y, camera.z],
              forward(controls.yaw, controls.pitch),
              chunks.loadedRegions(),
              entities.set,
            ),
          );
          const { state } = movement;
          planting.update(
            build.kind === null && saplingInHand()
              ? {
                  eye: [camera.x, camera.y, camera.z],
                  dir: forward(controls.yaw, controls.pitch),
                  body: eyeOf(state.x, state.y, state.z, state.crouched),
                  world: terrain,
                  entities: entities.set,
                }
              : null,
          );
          // the ghost, against the bodies of every player in sight
          if (build.kind === null) build.update(null);
          else {
            const body = movement.state;
            build.update({
              eye: [camera.x, camera.y, camera.z],
              dir: forward(controls.yaw, controls.pitch),
              world: terrain,
              entities: entities.set,
              bodies: [
                body,
                ...presence.sample(performance.now()).map((other) => ({
                  x: Math.round(other.x * 256),
                  y: Math.round(other.y * 256),
                  z: Math.round(other.z * 256),
                  crouched: (other.flags & MOVE_FLAGS.crouched) !== 0,
                })),
              ],
              inventory: inventory.toInventory(),
              tier: unlocks.unlocks.tier,
              teamId: team.teamId,
            });
          }
        }

        const light = lightingAt(
          welcome.dayTimeMs + (performance.now() - welcomedAt) + dayOffsetMs,
          settingsRef.current.alwaysDay,
        );
        lanterns.update(camera, viewDistance);
        frameUniforms.write(
          camera.viewProjection(aspect),
          light,
          camera,
          viewDistance,
          lanterns.lights,
        );
        // the build mode needs both hands
        held.update(
          health.dead || build.kind !== null ? null : (inHand() ?? null),
          gathering.progress !== null,
        );

        // Move at 20 Hz, only when something changed
        if (!still && frame.time - lastMoveAt >= MOVE_INTERVAL_MS) {
          const body = movement.state;
          const move = {
            correction: movement.correction,
            flags: movement.flags,
            x: body.x,
            y: body.y,
            z: body.z,
            yaw: yawToWire(controls.yaw),
          };
          const key = `${move.x},${move.y},${move.z},${move.yaw},${move.flags},${move.correction}`;
          if (key !== lastSent) {
            connection.sendMove(move);
            lastSent = key;
          }
          lastMoveAt = frame.time;
        }

        const others = presence.sample(performance.now());
        players.update(others);
        labels.update(others, camera);
        pingLabels.update(pings.at(performance.now()), camera);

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
          stats.corrections = movement.corrections;
          stats.entities = entityLayer.instances;
          stats.regions = entities.subscribedCount;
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
        offWorld();
        workbenchCheck.current = null;
        surfaceAt.current = null;
        interaction.release();
        interaction.removeCancel();
        interaction.update(null);
        build.update(null);
        planting.update(null);
        entities.set.detach(movement.physics);
        controlsRef.current = null;
        controls.dispose();
        labels.destroy();
        pingLabels.destroy();
        renderer.destroy();
        chunks.destroy();
        mapTiles.destroy();
        setTiles(null);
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
  }, [
    connection,
    presence,
    welcome,
    map,
    inventory,
    entities,
    unlocks,
    gathering,
    interaction,
    build,
    planting,
    healing,
    container,
    team,
    health,
    chat,
    pings,
    say,
    pingAt,
    goTo,
    openContainer,
    isPlatformAdmin,
    entryDevice,
  ]);

  const keys = Object.fromEntries(
    Object.entries(settings.keys).map(([action, code]) => [
      action,
      keyName(code),
    ]),
  );

  // a window over the world, which hides the HUD and the world menu
  const windowOpen = mapOpen || inventoryOpen || buildMenuOpen || containerOpen;
  // the chat leaves the HUD, but not the world menu
  const covered = windowOpen || chatOpen;
  const openEntity =
    containerId === null ? undefined : entities.set.get(containerId);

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
      {!gpuError && !loading && (
        <Minimap
          state={map}
          pings={pings}
          tiles={tiles}
          shown={settings.minimap && !mapOpen}
          corner={settings.minimapCorner}
          menuHeight={locked || mapOpen ? 0 : menuHeight}
        />
      )}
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
      {!loading && !gpuError && !windowOpen && !dead && (
        <Hud
          inventory={inventory}
          gathering={gathering}
          interaction={interaction}
          unlocks={unlocks}
          build={build}
          planting={planting}
          healing={healing}
          health={health}
          map={map}
          teamId={team.teamId}
          interactKey={keyName(settings.keys.interact)}
          rotateKey={keyName(settings.keys.rotate)}
          removeKey={keyName(settings.keys.remove)}
        />
      )}
      {!loading && !gpuError && <DeathScreen health={health} />}
      {!locked && !loading && !gpuError && !covered && !dead && (
        <Paper
          sx={{
            position: "absolute",
            left: "50%",
            // above the hotbar, the name of the item in hand and the health bar
            bottom: 156,
            transform: "translateX(-50%)",
            px: 2,
            py: 1,
            pointerEvents: "none",
          }}
        >
          <Typography>
            {t(
              isPlatformAdmin ? "world.clickToPlayFly" : "world.clickToPlay",
              keys,
            )}
          </Typography>
        </Paper>
      )}
      {/* mounted throughout, so its dialogs survive capturing the mouse;
          shown while the mouse is free (#195), when it reads the caller's
          role again (#201) */}
      <Box
        ref={menuRef}
        sx={{
          position: "absolute",
          top: 12,
          left: 12,
          // clear of a minimap in the top-right corner; a top-left one moves
          // below the menu instead
          right:
            settings.minimap && settings.minimapCorner === "top-right"
              ? MINIMAP_PIXELS + 24
              : 12,
          display: locked || covered ? "none" : "block",
        }}
      >
        <WorldMenu
          lobby={lobby}
          worldId={worldId}
          isPlatformAdmin={isPlatformAdmin}
          shown={!locked && !chatOpen}
          onLeave={onLeave}
          onReturnToSpawn={returnToSpawn}
          onOpenMap={openMap}
          mapKey={keyName(mapKey)}
          minimapShown={settings.minimap}
          onMinimapShown={onMinimapShown}
          onOpenSettings={onOpenSettings}
          onOpenLabSheet={onOpenLabSheet}
          devCommands={welcome.devCommands}
          onGive={giveItems}
          team={team}
          presence={presence}
          onTeam={teamRequest}
          onGoTo={goTo}
        />
      </Box>
      {!gpuError && !loading && (
        <Box
          sx={{
            position: "absolute",
            left: "50%",
            // below the world menu while it shows
            top: locked || covered ? 12 : menuHeight + 24,
            transform: "translateX(-50%)",
            width: "max-content",
            maxWidth: "calc(100% - 24px)",
            pointerEvents: "none",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 1,
          }}
        >
          <TeamInvite team={team} mouseFree={!locked} onTeam={teamRequest} />
          <HazardWarning health={health} />
        </Box>
      )}
      {inventoryOpen && !gpuError && (
        <InventoryWindow
          inventory={inventory}
          inventoryKey={keyName(inventoryKey)}
          onMove={moveItems}
          onClose={closeInventory}
          unlocks={unlocks}
          atWorkbench={atWorkbench}
          onCraft={craftItems}
        />
      )}
      {openEntity !== undefined && !gpuError && (
        <ContainerWindow
          key={openEntity.entityId}
          container={container}
          inventory={inventory}
          kind={openEntity.kind}
          ownTeam={openEntity.teamId === team.teamId}
          closeKey={keyName(inventoryKey)}
          onContainer={containerRequest}
          onInventory={moveItems}
          onClose={closeContainer}
        />
      )}
      {confirmRemove !== null && (
        <ConfirmDialog
          open
          text={t("world.container.confirmRemove", {
            owner: confirmRemove.owner,
          })}
          onConfirm={() =>
            void removeEntity(confirmRemove.entityId, undefined, true)
          }
          onClose={closeConfirm}
        />
      )}
      {buildMenuOpen && !gpuError && (
        <BuildMenu
          inventory={inventory}
          unlocks={unlocks}
          current={build.kind}
          rotateKey={keyName(settings.keys.rotate)}
          removeKey={keyName(settings.keys.remove)}
          onChoose={chooseBuilding}
          onClose={closeBuildMenu}
        />
      )}
      {mapOpen && !gpuError && (
        <MapOverlay
          state={map}
          tiles={tiles}
          onClose={closeMap}
          onAddMarker={addMarker}
          onRemoveMarker={removeMarker}
          pings={pings}
          onPing={pingOnMap}
          mapKey={keyName(mapKey)}
        />
      )}
      {!loading && !gpuError && (
        <ChatPanel
          chat={chat}
          team={team}
          open={chatOpen}
          chatKey={settings.keys.chat}
          enabled={!paused && !asking}
          bottom={
            settings.minimap && settings.minimapCorner === "bottom-left"
              ? MINIMAP_PIXELS + 24
              : 12
          }
          onOpen={openChat}
          onSay={say}
          onClose={closeChat}
        />
      )}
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
