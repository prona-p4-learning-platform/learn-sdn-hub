// The terrain (shaders/terrain.wgsl): every loaded chunk in view, coloured
// by biome, slope and depth, lit by the day cycle, dark in caves with the
// player's light (#100, #136). Positions relative to the eye (#91).

import { GROUND_COLOURS } from "@learn-sdn-hub/automata-core";

import type { Camera } from "../camera";
import type { ChunkManager } from "../ChunkManager";
import { DEPTH_FORMAT } from "../depth";
import type { FrameUniforms } from "../frameUniforms";
import { frustumPlanes } from "../frustum";
import type { FrameInfo, RenderLayer } from "../Renderer";
import { CHUNK } from "../selection";
import frameSource from "../shaders/frame.wgsl?raw";
import terrainSource from "../shaders/terrain.wgsl?raw";
import {
  ChunkOffsets,
  MAX_CHUNKS,
  SLOT,
  chunkGroupLayout,
  frameGroupLayout,
} from "./chunkOffsets";

export class TerrainLayer implements RenderLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly frameGroup: GPUBindGroup;
  private readonly chunkGroup: GPUBindGroup;
  private readonly palette: GPUBuffer;
  private readonly offsets: ChunkOffsets;
  drawn = 0; // chunks drawn in the last frame
  triangles = 0;

  constructor(
    device: GPUDevice,
    format: GPUTextureFormat,
    private readonly camera: Camera,
    frame: FrameUniforms,
    private readonly chunks: ChunkManager,
  ) {
    const module = device.createShaderModule({
      label: "terrain shader",
      code: frameSource + terrainSource,
    });
    // explicit layouts: "auto" layouts have no dynamic offsets
    const frameLayout = frameGroupLayout(device, 2);
    const chunkLayout = chunkGroupLayout(device);
    this.pipeline = device.createRenderPipeline({
      label: "terrain pipeline",
      layout: device.createPipelineLayout({
        bindGroupLayouts: [frameLayout, chunkLayout],
      }),
      vertex: {
        module,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: 12,
            attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }],
          },
          {
            arrayStride: 12,
            attributes: [{ shaderLocation: 1, offset: 0, format: "float32x3" }],
          },
          {
            arrayStride: 4,
            attributes: [{ shaderLocation: 2, offset: 0, format: "uint8x4" }],
          },
        ],
      },
      fragment: { module, entryPoint: "fs_main", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "back" },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "less",
      },
    });

    this.palette = device.createBuffer({
      label: "biome palette",
      size: 5 * 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(
      this.palette,
      0,
      Float32Array.from(
        GROUND_COLOURS.flatMap(([r, g, b]) => [r / 255, g / 255, b / 255, 1]),
      ),
    );
    this.offsets = new ChunkOffsets(device, "terrain chunk offsets");
    this.frameGroup = device.createBindGroup({
      layout: frameLayout,
      entries: [
        { binding: 0, resource: { buffer: frame.buffer } },
        { binding: 1, resource: { buffer: this.palette } },
      ],
    });
    this.chunkGroup = device.createBindGroup({
      layout: chunkLayout,
      entries: [
        { binding: 0, resource: { buffer: this.offsets.buffer, size: 16 } },
      ],
    });
  }

  draw(pass: GPURenderPassEncoder, frame: FrameInfo): void {
    const { camera } = this;
    const planes = frustumPlanes(
      camera.viewProjection(frame.width / frame.height),
    );
    const visible = this.chunks
      .visible(camera.x, camera.y, camera.z, planes)
      .filter((c) => c.indexCount > 0)
      .slice(0, MAX_CHUNKS);
    visible.forEach((chunk, slot) =>
      this.offsets.set(
        slot,
        chunk.cx * CHUNK - camera.x,
        chunk.cy * CHUNK - camera.y,
        chunk.cz * CHUNK - camera.z,
      ),
    );
    this.offsets.flush(visible.length);

    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.frameGroup);
    let triangles = 0;
    visible.forEach((chunk, slot) => {
      if (
        !chunk.positions ||
        !chunk.normals ||
        !chunk.attributes ||
        !chunk.indices
      )
        return;
      pass.setBindGroup(1, this.chunkGroup, [slot * SLOT]);
      pass.setVertexBuffer(0, chunk.positions);
      pass.setVertexBuffer(1, chunk.normals);
      pass.setVertexBuffer(2, chunk.attributes);
      pass.setIndexBuffer(chunk.indices, "uint32");
      pass.drawIndexed(chunk.indexCount);
      triangles += chunk.indexCount / 3;
    });
    this.drawn = visible.length;
    this.triangles = triangles;
  }

  destroy(): void {
    this.palette.destroy();
    this.offsets.destroy();
  }
}
