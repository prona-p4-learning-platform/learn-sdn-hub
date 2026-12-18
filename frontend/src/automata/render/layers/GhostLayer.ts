// The build mode's ghost (Stage 3 Task 4): the chosen building where it
// would stand, see-through, green if it may stand there and red if not
// (build/BuildMode.ts). One instance of the kind's placeholder boxes
// (entityModels.ts ghostModel), drawn with the objects' vertex shader and
// a blending fragment shader (shaders/ghost.wgsl) after the opaque layers;
// it tests depth but does not write it, so it shows through nothing.

import { type BuildingId, modelOrigin } from "@learn-sdn-hub/automata-core";

import type { BuildMode } from "../../build/BuildMode";
import type { Camera } from "../camera";
import { DEPTH_FORMAT } from "../depth";
import { ENTITY_INSTANCE_FLOATS, ghostModel } from "../entityModels";
import type { FrameUniforms } from "../frameUniforms";
import { PLACEHOLDER_FLOATS } from "../placeholders";
import type { RenderLayer } from "../Renderer";
import frameSource from "../shaders/frame.wgsl?raw";
import ghostSource from "../shaders/ghost.wgsl?raw";
import objectsSource from "../shaders/objects.wgsl?raw";

export const GHOST_VALID: [number, number, number] = [0.3, 0.95, 0.4];
export const GHOST_INVALID: [number, number, number] = [1, 0.25, 0.2];

interface Model {
  vertices: GPUBuffer;
  vertexCount: number;
}

export class GhostLayer implements RenderLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly frameGroup: GPUBindGroup;
  private readonly anchorGroup: GPUBindGroup;
  private readonly anchorBuffer: GPUBuffer;
  private readonly instanceBuffer: GPUBuffer;
  private readonly models = new Map<string, Model>();

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly camera: Camera,
    frame: FrameUniforms,
    private readonly build: BuildMode,
  ) {
    const module = device.createShaderModule({
      label: "ghost shader",
      code: frameSource + objectsSource + ghostSource,
    });
    this.pipeline = device.createRenderPipeline({
      label: "ghost pipeline",
      layout: "auto",
      vertex: {
        module,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: PLACEHOLDER_FLOATS * 4,
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x3" },
              { shaderLocation: 1, offset: 12, format: "float32x3" },
              { shaderLocation: 2, offset: 24, format: "float32x3" },
              { shaderLocation: 3, offset: 36, format: "float32" },
            ],
          },
          {
            arrayStride: ENTITY_INSTANCE_FLOATS * 4,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 4, offset: 0, format: "float32x4" },
              { shaderLocation: 5, offset: 16, format: "float32x4" },
              { shaderLocation: 6, offset: 32, format: "float32x4" },
            ],
          },
        ],
      },
      fragment: {
        module,
        entryPoint: "fs_ghost",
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
      primitive: { topology: "triangle-list", cullMode: "back" },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: false,
        depthCompare: "less-equal",
      },
    });
    this.anchorBuffer = device.createBuffer({
      label: "ghost anchor",
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    // the ghost is placed relative to the eye: the anchor is the eye
    device.queue.writeBuffer(this.anchorBuffer, 0, new Float32Array(4));
    this.instanceBuffer = device.createBuffer({
      label: "ghost instance",
      size: ENTITY_INSTANCE_FLOATS * 4,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.frameGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: frame.buffer } }],
    });
    this.anchorGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(1),
      entries: [{ binding: 0, resource: { buffer: this.anchorBuffer } }],
    });
  }

  draw(pass: GPURenderPassEncoder): void {
    const ghost = this.build.ghost;
    if (ghost === null) return;
    const model = this.modelFor(ghost.kind, ghost.height);
    const [x, y, z] = modelOrigin(ghost.kind, ghost.cell, ghost.rotation);
    const colour = ghost.code === "ok" ? GHOST_VALID : GHOST_INVALID;
    const { camera } = this;
    this.device.queue.writeBuffer(
      this.instanceBuffer,
      0,
      Float32Array.from([
        x - camera.x,
        // a hair above, so it does not flicker against what it stands on
        y - camera.y + 0.01,
        z - camera.z,
        (ghost.rotation * Math.PI) / 2,
        ...colour,
        1,
        0,
        0,
        0,
        0,
      ]),
    );
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.frameGroup);
    pass.setBindGroup(1, this.anchorGroup);
    pass.setVertexBuffer(0, model.vertices);
    pass.setVertexBuffer(1, this.instanceBuffer);
    pass.draw(model.vertexCount, 1);
  }

  destroy(): void {
    for (const model of this.models.values()) model.vertices.destroy();
    this.anchorBuffer.destroy();
    this.instanceBuffer.destroy();
  }

  private modelFor(kind: BuildingId, height: number): Model {
    const key = `${kind}:${height}`;
    let model = this.models.get(key);
    if (model === undefined) {
      const vertices = ghostModel(kind, height);
      const buffer = this.device.createBuffer({
        label: `ghost ${key}`,
        size: vertices.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(buffer, 0, vertices);
      model = {
        vertices: buffer,
        vertexCount: vertices.length / PLACEHOLDER_FLOATS,
      };
      this.models.set(key, model);
    }
    return model;
  }
}
