// The work of a terrain worker, apart from the worker's message plumbing,
// so tests can call it directly (jsdom has no workers).

import {
  type ColumnSummary,
  ONE,
  ObjectKind,
  type Terrain,
  type WorldObject,
  classifyChunk,
  columnSummary,
  createTerrain,
  meshChunk,
  sampleChunk,
  terrainSelfTest,
} from "@learn-sdn-hub/automata-core";

import { renderMapTile } from "../render/map/mapTiles";
import type {
  ChunkData,
  ColumnInfo,
  PlacedObject,
  TerrainRequest,
  TerrainResult,
  ToTerrainWorker,
} from "./messages";

// the slope under an object that lies on the ground: the surface's
// height a metre either side (objects stand at whole metres), as the
// terrain's mesh shows it
export function placeObject(terrain: Terrain, o: WorldObject): PlacedObject {
  if (o.kind !== ObjectKind.stone && o.kind !== ObjectKind.branch) {
    return { ...o, slopeX: 0, slopeZ: 0 };
  }
  const height = (x: number, z: number) => terrain.surfaceHeightQ(x, z) / ONE;
  return {
    ...o,
    slopeX: (height(o.x + 1, o.z) - height(o.x - 1, o.z)) / 2,
    slopeZ: (height(o.x, o.z + 1) - height(o.x, o.z - 1)) / 2,
  };
}

export interface Handled {
  reply: TerrainResult;
  transfer: ArrayBuffer[];
}

export class TerrainHandler {
  private terrain: Terrain | null = null;

  // creates the world's terrain; the self-test's mismatches, if asked
  init(message: Extract<ToTerrainWorker, { op: "init" }>): string[] {
    this.terrain = createTerrain(message.settings, message.generatorVersion);
    return message.selfTest ? terrainSelfTest() : [];
  }

  handle(request: TerrainRequest): Handled {
    const terrain = this.terrain;
    if (terrain === null) throw new Error("terrain worker not initialised");
    switch (request.op) {
      case "column": {
        const summary = columnSummary(terrain, request.cx, request.cz);
        return {
          reply: {
            op: "column",
            info: {
              minSurface: summary.minSurfaceQ / ONE,
              maxSurface: summary.maxSurfaceQ / ONE,
              caveMinY: summary.caveMinY,
              caveMaxY: summary.caveMaxY,
            },
          },
          transfer: [],
        };
      }
      case "chunk":
        return this.chunk(
          terrain,
          request.cx,
          request.cy,
          request.cz,
          request.column,
        );
      case "mapTile": {
        const { tx, tz, scale } = request;
        const pixels = renderMapTile(terrain, tx, tz, scale);
        return {
          reply: { op: "mapTile", tile: { tx, tz, scale, pixels } },
          transfer: [pixels.buffer],
        };
      }
      case "region": {
        const { rx, rz } = request;
        return {
          reply: {
            op: "region",
            region: {
              rx,
              rz,
              objects: terrain
                .objectsIn(rx, rz)
                .map((o) => placeObject(terrain, o)),
              ruins: terrain.ruinsIn(rx, rz),
              deposits: terrain.depositsIn(rx, rz),
            },
          },
          transfer: [],
        };
      }
    }
  }

  private chunk(
    terrain: Terrain,
    cx: number,
    cy: number,
    cz: number,
    column: ColumnInfo | undefined,
  ): Handled {
    const start = performance.now();
    const summary =
      column === undefined ? columnSummary(terrain, cx, cz) : summaryOf(column);
    const kind = classifyChunk(summary, cy);
    const empty = {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      attributes: new Uint8Array(0),
      indices: new Uint32Array(0),
      waterPositions: new Float32Array(0),
      waterIndices: new Uint32Array(0),
    };
    // full and empty chunks have no surface; water lies in mixed ones
    const mesh =
      kind === "mixed"
        ? meshChunk(terrain, cx, cy, cz, sampleChunk(terrain, cx, cy, cz))
        : empty;
    const chunk: ChunkData = {
      cx,
      cy,
      cz,
      positions: mesh.positions,
      normals: mesh.normals,
      attributes: mesh.attributes,
      indices: mesh.indices,
      waterPositions: mesh.waterPositions,
      waterIndices: mesh.waterIndices,
      ms: performance.now() - start,
    };
    return {
      reply: { op: "chunk", chunk },
      transfer: [
        chunk.positions.buffer,
        chunk.normals.buffer,
        chunk.attributes.buffer,
        chunk.indices.buffer,
        chunk.waterPositions.buffer,
        chunk.waterIndices.buffer,
      ] as ArrayBuffer[],
    };
  }
}

// a column's summary back from the info the main thread keeps: the
// heights went out as Q16.16 / ONE, which a double holds exactly, so they
// come back unchanged
export function summaryOf(info: ColumnInfo): ColumnSummary {
  const minSurfaceQ = info.minSurface * ONE;
  return {
    minSurfaceQ,
    maxSurfaceQ: info.maxSurface * ONE,
    caveMinY: info.caveMinY,
    caveMaxY: info.caveMaxY,
    water: minSurfaceQ < 0,
  };
}
