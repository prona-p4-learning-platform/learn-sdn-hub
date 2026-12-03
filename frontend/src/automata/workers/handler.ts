// The work of a terrain worker, apart from the worker's message plumbing,
// so tests can call it directly (jsdom has no workers).

import {
  ONE,
  type Terrain,
  classifyChunk,
  columnSummary,
  createTerrain,
  meshChunk,
  sampleChunk,
  terrainSelfTest,
} from "@learn-sdn-hub/automata-core";

import type {
  ChunkData,
  TerrainRequest,
  TerrainResult,
  ToTerrainWorker,
} from "./messages";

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
        return this.chunk(terrain, request.cx, request.cy, request.cz);
      case "region": {
        const { rx, rz } = request;
        return {
          reply: {
            op: "region",
            region: {
              rx,
              rz,
              objects: terrain.objectsIn(rx, rz),
              ruins: terrain.ruinsIn(rx, rz),
              deposits: terrain.depositsIn(rx, rz),
            },
          },
          transfer: [],
        };
      }
    }
  }

  private chunk(terrain: Terrain, cx: number, cy: number, cz: number): Handled {
    const start = performance.now();
    const kind = classifyChunk(columnSummary(terrain, cx, cz), cy);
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
