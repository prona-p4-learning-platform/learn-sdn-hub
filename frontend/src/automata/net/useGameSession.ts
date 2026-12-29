// The game view's session: one GameConnection for the assignment, its state
// and phase for React, the lobby client, and the presence model, the map
// state (Task 7a), the inventory (Stage 3 Task 1) and the entities around
// the player (Task 2), the team's unlocks and the gathering progress (Task
// 3), the open container (Task 6), the player's team (Task 7), health (Task
// 8), and the chat and the team's pings (Task 9) fed from the first Welcome
// on (so nothing is missed before the world view mounts, and a remounted view
// keeps them).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReasonCode, Welcome } from "@learn-sdn-hub/automata-core";

import createWebSocket from "../../api/WebSocket";
import { useAuthStore } from "../../stores/authStore";
import { ChatState } from "../world/chat";
import { ContainerState } from "../world/container";
import { EntityState } from "../world/entities";
import { GatherState } from "../world/gathering";
import { HealthState } from "../world/health";
import { InventoryState } from "../world/inventory";
import { MapState } from "../world/mapState";
import { PingState } from "../world/pings";
import { Presence, yawFromWire } from "../world/presence";
import { TeamState } from "../world/team";
import { UnlockState } from "../world/unlocks";
import {
  type AnswerCode,
  type ConnectionState,
  GameConnection,
  type Phase,
} from "./GameConnection";
import { type LobbyClient, createLobbyClient } from "./lobby";

// Notices that send the session back to the menu with a reason (#187)
const REMOVALS: ReadonlySet<ReasonCode> = new Set<ReasonCode>([
  "world.kicked",
  "world.banned",
  "world.deleted",
]);

export interface GameSession {
  connection: GameConnection;
  lobby: LobbyClient;
  presence: Presence;
  map: MapState | null; // the explored area and markers of this stay
  inventory: InventoryState | null; // the inventory of this stay
  entities: EntityState | null; // the entities around the player, this stay
  unlocks: UnlockState | null; // the team's unlocks, this stay
  gathering: GatherState | null; // holding the button on a target, this stay
  container: ContainerState | null; // the container open, this stay
  team: TeamState | null; // the player's team and invitations, this stay
  health: HealthState | null; // the player's health, this stay
  chat: ChatState | null; // the chat, this stay
  pings: PingState | null; // the team's pings, this stay
  state: ConnectionState;
  phase: Phase;
  worldId: string | null; // the world of the last Welcome, while in it
  welcome: Welcome | null; // that Welcome: settings, time of day, pose
  notice: AnswerCode | null; // why the session is in the menu, if it was sent back
  dismissNotice: () => void;
  displayNameRequired: boolean; // the server asked for a display name (#182)
  displayNameSaved: () => void; // also retries an EnterWorld that asked for it
  dismissDisplayName: () => void;
  enter: (worldId: string) => void;
  leave: () => void;
}

export function useGameSession(assignment: string): GameSession {
  const connection = useMemo(
    () =>
      new GameConnection({
        url: `/game/${encodeURIComponent(assignment)}`,
        token: () => useAuthStore.getState().token,
        createSocket: createWebSocket,
      }),
    [assignment],
  );
  const lobby = useMemo(() => createLobbyClient(connection), [connection]);
  const [presence] = useState(() => new Presence());

  const [state, setState] = useState(connection.state);
  const [phase, setPhase] = useState(connection.phase);
  const [worldId, setWorldId] = useState<string | null>(null);
  const [welcome, setWelcome] = useState<Welcome | null>(null);
  const [map, setMap] = useState<MapState | null>(null);
  // the current stay's map, for the messages that follow its Welcome
  const mapRef = useRef<MapState | null>(null);
  const [inventory, setInventory] = useState<InventoryState | null>(null);
  const inventoryRef = useRef<InventoryState | null>(null);
  const [entities, setEntities] = useState<EntityState | null>(null);
  const entitiesRef = useRef<EntityState | null>(null);
  const [unlocks, setUnlocks] = useState<UnlockState | null>(null);
  const unlocksRef = useRef<UnlockState | null>(null);
  const [gathering, setGathering] = useState<GatherState | null>(null);
  const gatheringRef = useRef<GatherState | null>(null);
  const [container, setContainer] = useState<ContainerState | null>(null);
  const containerRef = useRef<ContainerState | null>(null);
  const [team, setTeam] = useState<TeamState | null>(null);
  const teamRef = useRef<TeamState | null>(null);
  const [health, setHealth] = useState<HealthState | null>(null);
  const healthRef = useRef<HealthState | null>(null);
  const [chat, setChat] = useState<ChatState | null>(null);
  const chatRef = useRef<ChatState | null>(null);
  const [pings, setPings] = useState<PingState | null>(null);
  const pingsRef = useRef<PingState | null>(null);
  const [notice, setNotice] = useState<AnswerCode | null>(null);
  const [displayNameRequired, setDisplayNameRequired] = useState(false);
  const enterAfterName = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribe = [
      connection.onState(setState),
      connection.onPhase((next) => {
        setPhase(next);
        if (next === "lobby") {
          presence.clear();
          mapRef.current = null;
          setMap(null);
          inventoryRef.current = null;
          setInventory(null);
          entitiesRef.current = null;
          setEntities(null);
          unlocksRef.current = null;
          setUnlocks(null);
          gatheringRef.current = null;
          setGathering(null);
          containerRef.current = null;
          setContainer(null);
          teamRef.current = null;
          setTeam(null);
          healthRef.current = null;
          setHealth(null);
          chatRef.current = null;
          setChat(null);
          pingsRef.current = null;
          setPings(null);
          setWorldId(null);
          setWelcome(null);
        }
      }),
      connection.onNotice((code) => {
        if (code === "displayName.required") setDisplayNameRequired(true);
        else if (REMOVALS.has(code)) setNotice(code);
      }),
      connection.onWorldMessage((message) => {
        if (message.type === "MapMarkers" || message.type === "ExploredTiles") {
          mapRef.current?.receive(message);
          return;
        }
        if (message.type === "InventoryView") {
          inventoryRef.current?.receive(message);
          return;
        }
        if (
          message.type === "RegionSnapshot" ||
          message.type === "EntityAdded" ||
          message.type === "EntityRemoved" ||
          message.type === "EntityUpdated" ||
          message.type === "ObjectHarvested"
        ) {
          entitiesRef.current?.receive(message);
          return;
        }
        if (message.type === "Unlocks") {
          unlocksRef.current?.receive(message);
          return;
        }
        if (message.type === "GatherProgress") {
          gatheringRef.current?.receive(message, performance.now());
          return;
        }
        if (message.type === "ContainerView") {
          containerRef.current?.receive(message);
          return;
        }
        if (message.type === "TeamView") {
          teamRef.current?.receive(message, performance.now());
          return;
        }
        if (message.type === "Health") {
          healthRef.current?.receive(message, performance.now());
          return;
        }
        if (message.type === "ChatMessage") {
          chatRef.current?.receive(message, performance.now());
          return;
        }
        if (message.type === "Ping") {
          pingsRef.current?.receive(message, performance.now());
          return;
        }
        presence.receive(message, performance.now());
        if (message.type === "Welcome") {
          // the map starts over with each stay, like the welcome
          mapRef.current = new MapState({
            x: message.x / 256,
            z: message.z / 256,
            yaw: yawFromWire(message.yaw),
          });
          setMap(mapRef.current);
          inventoryRef.current = new InventoryState();
          setInventory(inventoryRef.current);
          // subscriptions start over with each stay, as on the server
          entitiesRef.current = new EntityState((regions) =>
            connection.sendSubscribe(regions),
          );
          setEntities(entitiesRef.current);
          unlocksRef.current = new UnlockState();
          setUnlocks(unlocksRef.current);
          gatheringRef.current = new GatherState();
          setGathering(gatheringRef.current);
          containerRef.current = new ContainerState();
          setContainer(containerRef.current);
          teamRef.current = new TeamState(message.teamId);
          setTeam(teamRef.current);
          healthRef.current = new HealthState();
          setHealth(healthRef.current);
          chatRef.current = new ChatState();
          setChat(chatRef.current);
          pingsRef.current = new PingState((id) => presence.nameOf(id));
          setPings(pingsRef.current);
          setWorldId(message.worldId);
          setWelcome(message);
        }
      }),
    ];
    connection.connect();
    return () => {
      for (const off of unsubscribe) off();
      connection.close();
    };
  }, [connection, presence]);

  const enter = useCallback(
    (worldId: string) => {
      setNotice(null);
      void connection.request({ type: "EnterWorld", worldId }).then((reply) => {
        const code =
          reply.type === "WorldList" ? "protocol.malformed" : reply.code;
        if (code === "displayName.required") {
          enterAfterName.current = worldId;
          setDisplayNameRequired(true);
        } else if (code !== "ok") {
          setNotice(code);
        }
      });
    },
    [connection],
  );

  const leave = useCallback(() => {
    void connection.request({ type: "LeaveWorld" });
  }, [connection]);

  const displayNameSaved = useCallback(() => {
    setDisplayNameRequired(false);
    const worldId = enterAfterName.current;
    enterAfterName.current = null;
    if (worldId !== null) enter(worldId);
  }, [enter]);

  const dismissDisplayName = useCallback(() => {
    enterAfterName.current = null;
    setDisplayNameRequired(false);
  }, []);

  return {
    connection,
    lobby,
    presence,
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
    state,
    phase,
    worldId,
    welcome,
    notice,
    dismissNotice: useCallback(() => setNotice(null), []),
    displayNameRequired,
    displayNameSaved,
    dismissDisplayName,
    enter,
    leave,
  };
}
