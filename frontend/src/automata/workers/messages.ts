// Messages between the main thread and the terrain workers (spec section
// 10). Meshes travel as transferable buffers (no SharedArrayBuffer).

import type {
  Deposit,
  Ruin,
  WorldObject,
  WorldSettings,
} from "@learn-sdn-hub/automata-core";

export type TerrainRequest =
  | { op: "column"; cx: number; cz: number }
  | { op: "chunk"; cx: number; cy: number; cz: number }
  | { op: "region"; rx: number; rz: number };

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

export interface RegionData {
  rx: number;
  rz: number;
  objects: WorldObject[];
  ruins: Ruin[];
  deposits: Deposit[];
}

export type TerrainResult =
  | { op: "column"; info: ColumnInfo }
  | { op: "chunk"; chunk: ChunkData }
  | { op: "region"; region: RegionData };

export type FromTerrainWorker =
  | { op: "ready"; selfTest: string[] }
  | ({ id: number } & TerrainResult)
  | { op: "error"; id: number; message: string };
