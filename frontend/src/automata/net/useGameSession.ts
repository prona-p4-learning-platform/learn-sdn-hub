// The game view's session: one GameConnection for the assignment, its state
// and phase for React, the lobby client, and the presence model fed from the
// first Welcome on (so nothing is missed before the world view mounts).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReasonCode, Welcome } from "@learn-sdn-hub/automata-core";

import createWebSocket from "../../api/WebSocket";
import { useAuthStore } from "../../stores/authStore";
import { Presence } from "../world/presence";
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
          setWorldId(null);
          setWelcome(null);
        }
      }),
      connection.onNotice((code) => {
        if (code === "displayName.required") setDisplayNameRequired(true);
        else if (REMOVALS.has(code)) setNotice(code);
      }),
      connection.onWorldMessage((message) => {
        presence.receive(message, performance.now());
        if (message.type === "Welcome") {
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
