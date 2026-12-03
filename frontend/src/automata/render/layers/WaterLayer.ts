// The water surface at the sea level (shaders/water.wgsl), from the
// chunks' water quads (#132); drawn last, blended over what lies below.

import type { Camera } from "../camera";
import type { ChunkManager } from "../ChunkManager";
import { DEPTH_FORMAT } from "../depth";
import type { FrameUniforms } from "../frameUniforms";
import { frustumPlanes } from "../frustum";
import type { FrameInfo, RenderLayer } from "../Renderer";
import { CHUNK } from "../selection";
import frameSource from "../shaders/frame.wgsl?raw";
import waterSource from "../shaders/water.wgsl?raw";
import {
  ChunkOffsets,
  MAX_CHUNKS,
  SLOT,
  chunkGroupLayout,
  frameGroupLayout,
} from "./chunkOffsets";

export class WaterLayer implements RenderLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly frameGroup: GPUBindGroup;
  private readonly chunkGroup: GPUBindGroup;
  private readonly offsets: ChunkOffsets;

  constructor(
    device: GPUDevice,
    format: GPUTextureFormat,
    private readonly camera: Camera,
    frame: FrameUniforms,
    private readonly chunks: ChunkManager,
  ) {
    const module = device.createShaderModule({
      label: "water shader",
      code: frameSource + waterSource,
    });
    // explicit layouts: "auto" layouts have no dynamic offsets
    const frameLayout = frameGroupLayout(device, 1);
    const chunkLayout = chunkGroupLayout(device);
    this.pipeline = device.createRenderPipeline({
      label: "water pipeline",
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
        ],
      },
      fragment: {
        module,
        entryPoint: "fs_main",
        targets: [
          {
            format,
            blend: {
              color: {
                srcFactor: "src-alpha",
                dstFactor: "one-minus-src-alpha",
              },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
            },
          },
        ],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: false,
        depthCompare: "less",
      },
    });
    this.offsets = new ChunkOffsets(device, "water chunk offsets");
    this.frameGroup = device.createBindGroup({
      layout: frameLayout,
      entries: [{ binding: 0, resource: { buffer: frame.buffer } }],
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
      .filter((c) => c.waterIndexCount > 0)
      .slice(0, MAX_CHUNKS);
    if (visible.length === 0) return;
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
    visible.forEach((chunk, slot) => {
      if (!chunk.waterPositions || !chunk.waterIndices) return;
      pass.setBindGroup(1, this.chunkGroup, [slot * SLOT]);
      pass.setVertexBuffer(0, chunk.waterPositions);
      pass.setIndexBuffer(chunk.waterIndices, "uint32");
      pass.drawIndexed(chunk.waterIndexCount);
    });
  }

  destroy(): void {
    this.offsets.destroy();
  }
}
