// The light of lanterns (#136, Stage 3 Task 10): the nearest lanterns around
// the eye go into the frame's uniforms, and every world layer's shader adds
// them to the sun, the ambient light and the player's own light
// (shaders/frame.wgsl). There are no shadows, so their light also passes
// walls and rock. Beyond MAX_LANTERNS the farthest ones fade out before
// they are left out, so none switches off while one walks; their glass
// glows at any distance.

import { type Entity, entityOrigin } from "@learn-sdn-hub/automata-core";

import type { EntityState } from "../world/entities";
import { LANTERN_LIGHT } from "./buildingPlaceholders";

export const MAX_LANTERNS = 32; // as frame.wgsl's MAX_LANTERNS
export const LANTERN_RADIUS = 14; // metres; as frame.wgsl's
const FADE_FROM = 0.8; // of the distance of the first one left out
const CHOOSE_EVERY = 0.5; // metres the eye moves before choosing again

export interface Light {
  x: number; // world metres
  y: number;
  z: number;
  strength: number; // 0-1
}

type Eye = { x: number; y: number; z: number };

// the lanterns that shine for an eye, the nearest first
export function nearestLights(
  lanterns: readonly Omit<Light, "strength">[],
  eye: Eye,
  distance: number, // metres, beyond which none counts
): Light[] {
  const near = lanterns
    .map((at) => ({
      ...at,
      d: Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z),
    }))
    .filter(({ d }) => d <= distance)
    .sort((a, b) => a.d - b.d);
  const left = near[MAX_LANTERNS]?.d; // the first one left out
  return near.slice(0, MAX_LANTERNS).map(({ x, y, z, d }) => ({
    x,
    y,
    z,
    strength:
      left === undefined
        ? 1
        : Math.min(1, (left - d) / (left * (1 - FADE_FROM) || 1)),
  }));
}

export class LanternLights {
  private lanterns: Omit<Light, "strength">[] = [];
  private version = -1;
  private chosenAt: Eye | null = null;
  lights: readonly Light[] = [];

  constructor(
    private readonly entities: Pick<EntityState, "set" | "version">,
  ) {}

  // once per frame; chooses again when a lantern came or went or the eye
  // moved on
  update(eye: Eye, distance: number): void {
    const changed = this.version !== this.entities.version;
    if (changed) {
      this.version = this.entities.version;
      this.lanterns = [...this.entities.set.values()]
        .filter(({ kind }: Entity) => kind === "lantern")
        .map((entity) => {
          const [x, y, z] = entityOrigin(entity);
          return { x, y: y + LANTERN_LIGHT, z };
        });
    }
    const last = this.chosenAt;
    if (
      !changed &&
      last !== null &&
      Math.hypot(eye.x - last.x, eye.y - last.y, eye.z - last.z) < CHOOSE_EVERY
    ) {
      return;
    }
    this.chosenAt = { x: eye.x, y: eye.y, z: eye.z };
    this.lights = nearestLights(this.lanterns, eye, distance);
  }
}
