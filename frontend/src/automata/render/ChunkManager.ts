// Streams terrain around the player (spec section 10, review B7): asks the
// worker pool for column summaries, chunks and regions by the selection
// rule, uploads the meshes and unloads what is far away. Layers draw from
// the chunks and regions it holds. It also has the world server follow the
// player: the entities and players of the regions within the view
// distance (Stage 3 Task 2, world/entities.ts).

import type {
  ChunkData,
  ColumnInfo,
  RegionData,
  TerrainResult,
} from "../workers/messages";
import type { TerrainWorkerPool } from "../workers/TerrainWorkerPool";
import { boxInFrustum, type Planes } from "./frustum";
import { CHUNK, chunkKey, keepChunk, selectChunks } from "./selection";

export const REGION = 64; // metres, as core's generation regions

export interface LoadedChunk {
  cx: number;
  cy: number;
  cz: number;
  indexCount: number;
  waterIndexCount: number;
  positions: GPUBuffer | null;
  normals: GPUBuffer | null;
  attributes: GPUBuffer | null;
  indices: GPUBuffer | null;
  waterPositions: GPUBuffer | null;
  waterIndices: GPUBuffer | null;
}

// what subscribes to regions as they come into view
export interface RegionFollower {
  follow(x: number, z: number, distance: number): void;
}

export interface ChunkTiming {
  count: number;
  totalMs: number;
  samples: number[]; // the last 512, for percentiles
}

function upload(
  device: GPUDevice,
  data: ArrayBufferView,
  usage: number,
  label: string,
): GPUBuffer | null {
  if (data.byteLength === 0) return null;
  // buffers are sized in multiples of 4 bytes
  const size = Math.ceil(data.byteLength / 4) * 4;
  const buffer = device.createBuffer({
    label,
    size,
    usage,
    mappedAtCreation: true,
  });
  new Uint8Array(buffer.getMappedRange()).set(
    new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  );
  buffer.unmap();
  return buffer;
}

export class ChunkManager {
  private readonly columns = new Map<string, ColumnInfo>();
  private readonly chunks = new Map<string, LoadedChunk>();
  private readonly regions = new Map<string, RegionData>();
  private readonly wanted = new Set<string>(); // keys asked for
  private regionsVersion = 0;
  readonly timing: ChunkTiming = { count: 0, totalMs: 0, samples: [] };

  constructor(
    private readonly device: GPUDevice,
    private readonly pool: TerrainWorkerPool,
    public viewDistance: number,
    public objectDistance: number,
    private readonly follower: RegionFollower | null = null,
  ) {}

  // a number that changes whenever the loaded regions change
  get regionStamp(): number {
    return this.regionsVersion;
  }

  loadedRegions(): IterableIterator<RegionData> {
    return this.regions.values();
  }

  // decides what to load and unload around the eye (x, y, z in metres)
  update(x: number, y: number, z: number, planes: Planes | null): void {
    this.follower?.follow(x, z, this.viewDistance);
    const inView = (cx: number, cy: number, cz: number) =>
      planes === null ||
      boxInFrustum(
        planes,
        cx * CHUNK - x,
        cy * CHUNK - y,
        cz * CHUNK - z,
        (cx + 1) * CHUNK - x,
        (cy + 1) * CHUNK - y,
        (cz + 1) * CHUNK - z,
      );
    const selection = selectChunks(
      x,
      y,
      z,
      this.viewDistance,
      (cx, cz) => this.columns.get(`${cx},${cz}`),
      inView,
    );

    const keep = new Set<string>();
    selection.columns.forEach(([cx, cz], index) => {
      const key = `column:${cx},${cz}`;
      keep.add(key);
      this.ask(key, { op: "column", cx, cz }, index);
    });
    for (const { cx, cy, cz, priority } of selection.chunks) {
      const key = chunkKey(cx, cy, cz);
      keep.add(`chunk:${key}`);
      if (!this.chunks.has(key)) {
        const column = this.columns.get(`${cx},${cz}`);
        this.ask(`chunk:${key}`, { op: "chunk", cx, cy, cz, column }, priority);
      }
    }

    // regions of objects and ruins within the object distance
    const reach = Math.ceil(this.objectDistance / REGION);
    const [prx, prz] = [Math.floor(x / REGION), Math.floor(z / REGION)];
    for (let rx = prx - reach; rx <= prx + reach; rx++) {
      for (let rz = prz - reach; rz <= prz + reach; rz++) {
        const gx = Math.max(rx * REGION - x, 0, x - (rx + 1) * REGION);
        const gz = Math.max(rz * REGION - z, 0, z - (rz + 1) * REGION);
        const distance = Math.hypot(gx, gz);
        if (distance > this.objectDistance) continue;
        const key = `region:${rx},${rz}`;
        keep.add(key);
        if (!this.regions.has(`${rx},${rz}`)) {
          this.ask(key, { op: "region", rx, rz }, distance + CHUNK);
        }
      }
    }

    // map tiles (map:…) share the pool; their owner drops its own
    this.pool.retain((key) => keep.has(key) || key.startsWith("map:"));
    for (const key of this.wanted) if (!keep.has(key)) this.wanted.delete(key);

    // unload what is far away
    for (const [key, chunk] of this.chunks) {
      if (
        !keepChunk(x, y, z, this.viewDistance, chunk.cx, chunk.cy, chunk.cz)
      ) {
        this.release(chunk);
        this.chunks.delete(key);
      }
    }
    for (const [key, region] of this.regions) {
      const far = this.objectDistance + REGION * 2;
      const gx = Math.max(
        region.rx * REGION - x,
        0,
        x - (region.rx + 1) * REGION,
      );
      const gz = Math.max(
        region.rz * REGION - z,
        0,
        z - (region.rz + 1) * REGION,
      );
      if (Math.hypot(gx, gz) > far) {
        this.regions.delete(key);
        this.regionsVersion++;
      }
    }
  }

  // are the chunks within `radius` metres of a point loaded?
  readyAround(x: number, y: number, z: number, radius: number): boolean {
    for (
      let cx = Math.floor((x - radius) / CHUNK);
      cx <= Math.floor((x + radius) / CHUNK);
      cx++
    ) {
      for (
        let cz = Math.floor((z - radius) / CHUNK);
        cz <= Math.floor((z + radius) / CHUNK);
        cz++
      ) {
        if (!this.columns.has(`${cx},${cz}`)) return false;
        for (
          let cy = Math.floor((y - radius) / CHUNK);
          cy <= Math.floor((y + radius) / CHUNK);
          cy++
        ) {
          if (!this.chunks.has(chunkKey(cx, cy, cz))) return false;
        }
      }
    }
    return true;
  }

  // the loaded chunks whose box touches the frustum
  visible(x: number, y: number, z: number, planes: Planes): LoadedChunk[] {
    const out: LoadedChunk[] = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.indexCount === 0 && chunk.waterIndexCount === 0) continue;
      const minX = chunk.cx * CHUNK - x;
      const minY = chunk.cy * CHUNK - y;
      const minZ = chunk.cz * CHUNK - z;
      if (
        boxInFrustum(
          planes,
          minX,
          minY,
          minZ,
          minX + CHUNK,
          minY + CHUNK,
          minZ + CHUNK,
        )
      ) {
        out.push(chunk);
      }
    }
    return out;
  }

  destroy(): void {
    for (const chunk of this.chunks.values()) this.release(chunk);
    this.chunks.clear();
    this.regions.clear();
    this.columns.clear();
  }

  private ask(
    key: string,
    request: Parameters<TerrainWorkerPool["request"]>[1],
    priority: number,
  ): void {
    const fresh = !this.wanted.has(key);
    this.wanted.add(key);
    const answer = this.pool.request(key, request, priority);
    if (fresh) void answer.then((result) => this.receive(key, result));
  }

  private receive(key: string, result: TerrainResult | null): void {
    this.wanted.delete(key);
    if (result === null) return;
    switch (result.op) {
      case "column":
        this.columns.set(key.slice("column:".length), result.info);
        return;
      case "chunk":
        this.store(result.chunk);
        return;
      case "region":
        this.regions.set(
          `${result.region.rx},${result.region.rz}`,
          result.region,
        );
        this.regionsVersion++;
        return;
    }
  }

  private store(data: ChunkData): void {
    const key = chunkKey(data.cx, data.cy, data.cz);
    const old = this.chunks.get(key);
    if (old) this.release(old);
    const { device } = this;
    const vertex = GPUBufferUsage.VERTEX;
    const index = GPUBufferUsage.INDEX;
    this.chunks.set(key, {
      cx: data.cx,
      cy: data.cy,
      cz: data.cz,
      indexCount: data.indices.length,
      waterIndexCount: data.waterIndices.length,
      positions: upload(device, data.positions, vertex, "chunk positions"),
      normals: upload(device, data.normals, vertex, "chunk normals"),
      attributes: upload(device, data.attributes, vertex, "chunk attributes"),
      indices: upload(device, data.indices, index, "chunk indices"),
      waterPositions: upload(
        device,
        data.waterPositions,
        vertex,
        "water positions",
      ),
      waterIndices: upload(device, data.waterIndices, index, "water indices"),
    });
    if (data.indices.length > 0) {
      const t = this.timing;
      t.count++;
      t.totalMs += data.ms;
      t.samples.push(data.ms);
      if (t.samples.length > 512) t.samples.shift();
    }
  }

  private release(chunk: LoadedChunk): void {
    for (const buffer of [
      chunk.positions,
      chunk.normals,
      chunk.attributes,
      chunk.indices,
      chunk.waterPositions,
      chunk.waterIndices,
    ]) {
      buffer?.destroy();
    }
  }
}
