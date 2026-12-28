// Planting a sapling (Stage 3 Task 6, #41): with a sapling in hand the
// crosshair picks the ground within the interaction reach, core's
// plantVerdict, the one the server runs, says whether a sapling may stand
// there, and the right mouse button plants it. The hint under the crosshair
// shows the answer (ui/PlantHint.tsx).

import {
  type BuildOp,
  type EntitySet,
  type PlacementWorld,
  type PlantCode,
  type Point,
  plantVerdict,
} from "@learn-sdn-hub/automata-core";

import { aimHit } from "../build/aim";
import type { AnswerCode } from "../net/GameConnection";
import { REACH, type Vec3 } from "./interaction";

export interface PlantInput {
  eye: Vec3; // metres
  dir: Vec3;
  body: Point; // the same eyes as the server measures from, 1/256 m
  world: PlacementWorld;
  entities: EntitySet;
}

export interface PlantTarget {
  x: number; // the cell's column
  z: number;
  code: PlantCode | "ok";
}

// the cell a sapling would go into, or null where the crosshair meets a
// building or no ground within reach
export function plantAim(input: PlantInput): PlantTarget | null {
  const { eye, dir, body, world, entities } = input;
  const hit = aimHit(eye, dir, world, entities, REACH);
  if (hit === null || hit.building !== null) return null;
  const x = Math.floor(hit.x);
  const z = Math.floor(hit.z);
  const verdict = plantVerdict(x, z, { world, entities, eye: body });
  return { x, z, code: verdict.ok ? "ok" : verdict.code };
}

export class Planting {
  private current: PlantTarget | null = null;
  // grows when the target or its answer changes, for React
  version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly send: (op: BuildOp) => Promise<AnswerCode>,
    private readonly onRefused: (code: AnswerCode) => void,
  ) {}

  get target(): PlantTarget | null {
    return this.current;
  }

  // the aim of this frame; null without a sapling in hand
  update(input: PlantInput | null): void {
    const next = input === null ? null : plantAim(input);
    const old = this.current;
    this.current = next;
    if (next?.x === old?.x && next?.z === old?.z && next?.code === old?.code) {
      return;
    }
    this.version++;
    for (const listener of this.listeners) listener();
  }

  // the right mouse button with a sapling in hand
  plant(): void {
    const target = this.current;
    if (target === null || target.code !== "ok") {
      this.onRefused(target?.code ?? "build.reach");
      return;
    }
    const { x, z } = target;
    void this.send({ op: "plant", x, z }).then((code) => {
      if (code !== "ok") this.onRefused(code);
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
