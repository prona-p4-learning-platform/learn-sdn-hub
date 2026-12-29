// The other players in the world (Stage 1 presence): who they are, from
// Welcome, PlayerJoined and PlayerLeft, and where, from PlayerStates at
// 10 Hz. From Stage 3 Task 2 on, PlayerStates list only the other players
// in the regions this client subscribed to; a player left out is no longer
// drawn (nor their name label) until a state lists them again. The own
// playerId from Welcome is skipped. Positions are drawn
// INTERPOLATION_DELAY_MS in the past, between the two states around that
// time, so 10 Hz looks smooth.
//
// Wire conventions (proposed in the 2026-12-03 Task 7 entry): y is up, x
// east, z south (north is -z); a position is the player's feet in 1/256 m;
// yaw is the compass heading, 0 north, a quarter turn (16 384) east.

import type { ItemId, PlayerState } from "@learn-sdn-hub/automata-core";

import type { WorldMessage } from "../net/GameConnection";

export const POSITION_SCALE = 256; // wire units per metre
export const YAW_STEPS = 65_536; // wire units per full turn
export const INTERPOLATION_DELAY_MS = 150; // 1.5 PlayerStates intervals
const KEPT_STATES = 8;

export interface PlayerPose {
  x: number; // metres
  y: number;
  z: number;
  yaw: number; // radians, compass heading
}

export interface RemotePlayer extends PlayerPose {
  playerId: number;
  displayName: string;
  flags: number; // Move flags: crouched, flying (the latest state's)
  held: ItemId | null; // the item in hand (the latest state's)
}

interface TimedPose extends PlayerPose {
  time: number; // ms, the receiver's clock
  flags: number;
  held: ItemId | null;
}

interface Tracked {
  playerId: number;
  displayName: string;
  poses: TimedPose[];
}

export function toWireMetres(metres: number): number {
  return Math.round(metres * POSITION_SCALE);
}

export function fromWireMetres(units: number): number {
  return units / POSITION_SCALE;
}

export function yawToWire(radians: number): number {
  const steps = Math.round((radians / (2 * Math.PI)) * YAW_STEPS);
  return ((steps % YAW_STEPS) + YAW_STEPS) % YAW_STEPS;
}

export function yawFromWire(steps: number): number {
  return (steps / YAW_STEPS) * 2 * Math.PI;
}

function poseOf(state: PlayerState, time: number): TimedPose {
  return {
    x: fromWireMetres(state.x),
    y: fromWireMetres(state.y),
    z: fromWireMetres(state.z),
    yaw: yawFromWire(state.yaw),
    time,
    flags: state.flags,
    held: state.held,
  };
}

// the short way round
function lerpAngle(from: number, to: number, f: number): number {
  const turn = 2 * Math.PI;
  const delta = ((((to - from) % turn) + turn * 1.5) % turn) - turn / 2;
  return from + delta * f;
}

function poseOnly({ x, y, z, yaw }: TimedPose): PlayerPose {
  return { x, y, z, yaw };
}

function interpolate(poses: TimedPose[], time: number): PlayerPose {
  const first = poses[0];
  if (time <= first.time) return poseOnly(first);
  for (let i = 1; i < poses.length; i++) {
    const after = poses[i];
    if (time <= after.time) {
      const before = poses[i - 1];
      const f = (time - before.time) / (after.time - before.time || 1);
      return {
        x: before.x + (after.x - before.x) * f,
        y: before.y + (after.y - before.y) * f,
        z: before.z + (after.z - before.z) * f,
        yaw: lerpAngle(before.yaw, after.yaw, f),
      };
    }
  }
  return poseOnly(poses[poses.length - 1]); // no newer state: stand still
}

export class Presence {
  private selfId: number | null = null;
  private readonly players = new Map<number, Tracked>();
  // grows when someone enters or leaves, for React; not with their moves
  version = 0;
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // the other players in the world, wherever they are, by name
  names(): { playerId: number; displayName: string }[] {
    return [...this.players.values()]
      .map(({ playerId, displayName }) => ({ playerId, displayName }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  // the name of another player in the world, or null
  nameOf(playerId: number): string | null {
    return this.players.get(playerId)?.displayName ?? null;
  }

  private changed(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  get playerId(): number | null {
    return this.selfId;
  }

  receive(message: WorldMessage, now: number): void {
    switch (message.type) {
      case "Welcome":
        this.clear();
        this.selfId = message.playerId;
        return;
      case "PlayerJoined":
        if (message.playerId === this.selfId) return;
        this.players.set(message.playerId, {
          playerId: message.playerId,
          displayName: message.displayName,
          poses: this.players.get(message.playerId)?.poses ?? [],
        });
        this.changed();
        return;
      case "PlayerLeft":
        this.players.delete(message.playerId);
        this.changed();
        return;
      case "PlayerStates": {
        const listed = new Set<number>();
        for (const state of message.entries) {
          const player = this.players.get(state.playerId);
          if (!player) continue; // the own player never joins (PlayerJoined)
          listed.add(state.playerId);
          player.poses.push(poseOf(state, now));
          if (player.poses.length > KEPT_STATES) player.poses.shift();
        }
        // out of the subscribed regions: not drawn until listed again
        for (const player of this.players.values()) {
          if (!listed.has(player.playerId)) player.poses = [];
        }
        return;
      }
    }
  }

  clear(): void {
    this.selfId = null;
    this.players.clear();
    this.changed();
  }

  // the other players as they stood INTERPOLATION_DELAY_MS ago; players
  // without a state yet are left out
  sample(now: number): RemotePlayer[] {
    const time = now - INTERPOLATION_DELAY_MS;
    const result: RemotePlayer[] = [];
    for (const player of this.players.values()) {
      const latest = player.poses[player.poses.length - 1];
      if (latest === undefined) continue;
      result.push({
        playerId: player.playerId,
        displayName: player.displayName,
        flags: latest.flags,
        held: latest.held,
        ...interpolate(player.poses, time),
      });
    }
    return result;
  }
}
