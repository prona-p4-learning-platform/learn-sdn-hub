// Light from the day cycle (#100, #102): the sun rises at the start of the
// cycle and sets after 20 minutes; the night keeps 70 % of the day's
// ambient light, tinted like moonlight, so building and status stay
// readable (#100). "Always day" pins noon.
// Caves are dark below the surface (shaders: depth), lit by the player's
// light. Purely visual: floats are fine here.

import { DAY_CYCLE_MS, DAY_MS } from "@learn-sdn-hub/automata-core";

export type Rgb = [number, number, number];

export interface Lighting {
  sunDirection: [number, number, number]; // towards the sun, unit
  sun: Rgb; // direct light
  ambient: Rgb;
  skyTop: Rgb;
  skyHorizon: Rgb;
  daylight: number; // 0 at night to 1 at noon
}

export const NIGHT_AMBIENT_SHARE = 0.7;
export const PLAYER_LIGHT_RADIUS = 16; // metres
const DAY_AMBIENT: Rgb = [0.52, 0.55, 0.6];
const MOONLIGHT: Rgb = [0.85, 0.9, 1.1];
const NIGHT_AMBIENT: Rgb = DAY_AMBIENT.map(
  (v, i) => v * NIGHT_AMBIENT_SHARE * MOONLIGHT[i],
) as Rgb;
const SUN: Rgb = [1.0, 0.96, 0.88];
const SKY_TOP_DAY: Rgb = [0.33, 0.55, 0.85];
const SKY_HORIZON_DAY: Rgb = [0.7, 0.8, 0.9];
const SKY_TOP_NIGHT: Rgb = [0.03, 0.05, 0.1];
const SKY_HORIZON_NIGHT: Rgb = [0.1, 0.12, 0.2];

const mix = (a: Rgb, b: Rgb, t: number): Rgb =>
  [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;

export function lightingAt(dayTimeMs: number, alwaysDay = false): Lighting {
  const time = alwaysDay
    ? DAY_MS / 2
    : ((dayTimeMs % DAY_CYCLE_MS) + DAY_CYCLE_MS) % DAY_CYCLE_MS;
  // the sun's path over the day: east at sunrise, south at noon, west at
  // sunset; below the horizon at night
  const angle =
    time < DAY_MS
      ? (Math.PI * time) / DAY_MS
      : Math.PI + (Math.PI * (time - DAY_MS)) / (DAY_CYCLE_MS - DAY_MS);
  const elevation = Math.sin(angle);
  const sunDirection: [number, number, number] = [
    Math.cos(angle) * 0.8,
    elevation,
    0.45,
  ];
  const length = Math.hypot(...sunDirection);
  sunDirection.forEach((_, i) => (sunDirection[i] /= length));

  const daylight = Math.max(0, Math.min(1, elevation * 2.5));
  return {
    sunDirection,
    sun: SUN.map((v) => v * daylight) as Rgb,
    ambient: mix(NIGHT_AMBIENT, DAY_AMBIENT, daylight),
    skyTop: mix(SKY_TOP_NIGHT, SKY_TOP_DAY, daylight),
    skyHorizon: mix(SKY_HORIZON_NIGHT, SKY_HORIZON_DAY, daylight),
    daylight,
  };
}
