// The item in the player's own hand (#225, held.ts), drawn over the world: it
// takes the nearest slice of the depth buffer, so it never sticks in a wall
// one stands at. Drawn last.

import type { ItemId } from "@learn-sdn-hub/automata-core";

import type { Camera } from "../camera";
import { DEPTH_FORMAT } from "../depth";
import { heldModel } from "../entityModels";
import type { FrameUniforms } from "../frameUniforms";
import { heldMatrix, swingAt } from "../held";
import { PLACEHOLDER_FLOATS } from "../placeholders";
import type { FrameInfo, RenderLayer } from "../Renderer";
import frameSource from "../shaders/frame.wgsl?raw";
import heldSource from "../shaders/held.wgsl?raw";
import type { Underground } from "../underground";

const UNIFORM_SIZE = 64 + 16;
const NEAREST = 0.02; // of the depth range, all within 2 mm of the near plane
const EASE_PER_S = 8; // how fast a swing that ended comes to rest

interface Model {
  vertices: GPUBuffer;
  vertexCount: number;
}

export class HeldLayer implements RenderLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly frameGroup: GPUBindGroup;
  private readonly heldGroup: GPUBindGroup;
  private readonly uniforms: GPUBuffer;
  private readonly models = new Map<ItemId, Model>();
  private item: ItemId | null = null;
  private swinging = false;
  private swungSince = 0; // ms, when the tool began to swing
  private swing = 0;
  private lastTime = 0;

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly camera: Camera,
    frame: FrameUniforms,
    private readonly underground: Underground,
  ) {
    const module = device.createShaderModule({
      label: "held shader",
      code: frameSource + heldSource,
    });
    this.pipeline = device.createRenderPipeline({
      label: "held pipeline",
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
    this.uniforms = device.createBuffer({
      label: "held uniforms",
      size: UNIFORM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.frameGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: frame.buffer } }],
    });
    this.heldGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(1),
      entries: [{ binding: 0, resource: { buffer: this.uniforms } }],
    });
  }

  // what is in hand this frame, and whether it is at work
  update(item: ItemId | null, swinging: boolean): void {
    this.item = item;
    this.swinging = swinging;
  }

  draw(pass: GPURenderPassEncoder, frame: FrameInfo): void {
    const seconds = Math.min(0.1, (frame.time - this.lastTime) / 1000);
    this.lastTime = frame.time;
    if (this.swinging) {
      if (this.swungSince === 0) this.swungSince = frame.time;
      this.swing = swingAt((frame.time - this.swungSince) / 1000);
    } else {
      this.swungSince = 0;
      this.swing = Math.max(0, this.swing - seconds * EASE_PER_S);
    }
    if (this.item === null) return;

    const { camera } = this;
    const data = new Float32Array(UNIFORM_SIZE / 4);
    data.set(heldMatrix(camera.yaw, camera.pitch, this.swing));
    data[16] = this.underground(camera.x, camera.y, camera.z);
    this.device.queue.writeBuffer(this.uniforms, 0, data);
    const model = this.modelFor(this.item);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.frameGroup);
    pass.setBindGroup(1, this.heldGroup);
    pass.setVertexBuffer(0, model.vertices);
    pass.setViewport(0, 0, frame.width, frame.height, 0, NEAREST);
    pass.draw(model.vertexCount);
    pass.setViewport(0, 0, frame.width, frame.height, 0, 1);
  }

  destroy(): void {
    for (const model of this.models.values()) model.vertices.destroy();
    this.uniforms.destroy();
  }

  private modelFor(item: ItemId): Model {
    let model = this.models.get(item);
    if (model === undefined) {
      const data = heldModel(item);
      const vertices = this.device.createBuffer({
        label: `held ${item}`,
        size: data.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(vertices, 0, data);
      model = { vertices, vertexCount: data.length / PLACEHOLDER_FLOATS };
      this.models.set(item, model);
    }
    return model;
  }
}
