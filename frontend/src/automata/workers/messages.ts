// Messages between the main thread and the terrain workers (spec section
// 10). Meshes travel as transferable buffers (no SharedArrayBuffer).

import type { MapScale } from "../render/map/mapTiles";
import type {
  Deposit,
  Ruin,
  WorldObject,
  WorldSettings,
} from "@learn-sdn-hub/automata-core";

export type TerrainRequest =
  | { op: "column"; cx: number; cz: number }
  // a chunk; with its column's info, when the main thread has it, the
  // worker classifies the chunk without summarising the column again
  | { op: "chunk"; cx: number; cy: number; cz: number; column?: ColumnInfo }
  | { op: "region"; rx: number; rz: number }
  // a map tile (Task 7a); scale in metres per pixel: 2, 8 or 32
  | { op: "mapTile"; tx: number; tz: number; scale: MapScale };

export type ToTerrainWorker =
  | {
      op: "init";
      settings: WorldSettings;
      generatorVersion: number;
      selfTest: boolean;
    }
  | ({ id: number } & TerrainRequest);

// what a column of chunks needs to choose its chunks, in metres
export interface ColumnInfo {
  minSurface: number;
  maxSurface: number;
  caveMinY: number | null;
  caveMaxY: number | null;
}

export interface ChunkData {
  cx: number;
  cy: number;
  cz: number;
  positions: Float32Array;
  normals: Float32Array;
  attributes: Uint8Array;
  indices: Uint32Array;
  waterPositions: Float32Array;
  waterIndices: Uint32Array;
  ms: number; // time to sample and mesh it in the worker
}

// a world object as the workers send it: lying objects (loose stones and
// branches) carry the ground's slope under them, so they are drawn lying
// on it instead of upright; trees and formations stand upright (0, 0)
export interface PlacedObject extends WorldObject {
  slopeX: number; // metres up per metre east
  slopeZ: number; // metres up per metre south
}

export interface RegionData {
  rx: number;
  rz: number;
  objects: PlacedObject[];
  ruins: Ruin[];
  deposits: Deposit[];
}

// MAP_TILE_PIXELS² RGBA pixels, north-west first
export interface MapTileData {
  tx: number;
  tz: number;
  scale: MapScale;
  pixels: Uint8ClampedArray;
}

export type TerrainResult =
  | { op: "column"; info: ColumnInfo }
  | { op: "chunk"; chunk: ChunkData }
  | { op: "region"; region: RegionData }
  | { op: "mapTile"; tile: MapTileData };

export type FromTerrainWorker =
  | { op: "ready"; selfTest: string[] }
  | ({ id: number } & TerrainResult)
  | { op: "error"; id: number; message: string };
