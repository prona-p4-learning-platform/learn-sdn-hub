// Saplings (Stage 3 Task 6; #20, #41, #72, #83): planted on natural ground
// (rules/planting.ts), a sapling is an entity of its team and grows into a
// tree 10 minutes after it was planted, whether its world is loaded or not.
// The server keeps the planting time and marks the entity as grown, so the
// client needs no server clock. The tree is felled as a generated one
// (rules/gathering.ts), by its team and the world owner.
//
// The configuration: biome (the leaves' colour), rise (how far above its
// cell's bottom the ground lies, grid/entities.ts), and grown once it is.

import type { BuildingId } from "../catalog/shapes";
import type { Entity, EntityConfig } from "../grid/entities";
import { U32_MAX } from "../protocol/fields";
import { type Biome, LEAF_COLOURS } from "../terrain/biomes";

export const PLANT_KIND: BuildingId = "plantedTree";
export const GROW_MS = 10 * 60_000; // #41

export function isPlanted(entity: Pick<Entity, "kind">): boolean {
  return entity.kind === PLANT_KIND;
}

// a planted sapling that has become a tree?
export function isGrownTree(entity: Pick<Entity, "kind" | "config">): boolean {
  return isPlanted(entity) && entity.config.grown === true;
}

// has a sapling planted then grown by now? (ms since the epoch)
export function hasGrown(plantedAt: number, now: number): boolean {
  return now - plantedAt >= GROW_MS;
}

// the biome a tree was planted in; the first one for a configuration
// without
export function treeBiome(config: EntityConfig): Biome {
  const { biome } = config;
  return typeof biome === "number" && biome in LEAF_COLOURS
    ? (biome as Biome)
    : 0;
}

// --- as a gathering target (Gather start, GatherProgress) --------------------

const PLANTED_ID = /^planted:([1-9]\d{0,9})$/;

export function plantedId(entityId: number): string {
  return `planted:${entityId}`;
}

// the entity a planted tree's target id names, or null for any other id
export function parsePlantedId(id: string): number | null {
  const match = PLANTED_ID.exec(id);
  if (match === null) return null;
  const entityId = Number(match[1]);
  return entityId <= U32_MAX ? entityId : null;
}
