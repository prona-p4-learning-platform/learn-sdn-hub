// Hazard zones (#143), as data: heat in the desert caves and cold in the
// tundra caves below the depth where pyrelith and rimeglass start. A zone
// is a function of biome and depth and needs no stored data. What it costs
// and which suit protects is in rules/health.ts.

import { Biome } from "./biomes";

export type HazardZone = "heat" | "cold";

// the zone at height y (metres) in a biome, with zones below depth
export function hazardZoneIn(
  biome: Biome,
  y: number,
  depth: number,
): HazardZone | null {
  if (y >= depth) return null;
  if (biome === Biome.desert) return "heat";
  if (biome === Biome.tundra) return "cold";
  return null;
}
