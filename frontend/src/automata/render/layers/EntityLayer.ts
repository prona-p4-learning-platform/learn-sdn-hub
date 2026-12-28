// Placed entities (Stage 3 Task 2), drawn with the objects' shader
// (shaders/objects.wgsl): one instance per entity of the placeholder model
// of its kind and height, or a belt's geometry (entityModels.ts), until the team's models (Task
// 10). Instance positions are relative to an anchor near the eye, moved
// when the eye wanders off, so float32 stays exact (#91). The instances
// are rebuilt when the entities change.

import type { EntityState } from "../../world/entities";
import type { Camera } from "../camera";
import { DEPTH_FORMAT } from "../depth";
import {
  ENTITY_INSTANCE_FLOATS,
  type ModelInstances,
  entityInstances,
  entityModel,
} from "../entityModels";
import type { FrameUniforms } from "../frameUniforms";
import { PLACEHOLDER_FLOATS } from "../placeholders";
import type { RenderLayer } from "../Renderer";
import frameSource from "../shaders/frame.wgsl?raw";
import objectsSource from "../shaders/objects.wgsl?raw";

const REANCHOR = 1024; // metres from the anchor before moving it

interface Model {
  vertices: GPUBuffer;
  vertexCount: number;
  instances: GPUBuffer | null;
  capacity: number;
  count: number;
}

export class EntityLayer implements RenderLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly frameGroup: GPUBindGroup;
  private readonly anchorGroup: GPUBindGroup;
  private readonly anchorBuffer: GPUBuffer;
  private readonly models = new Map<string, Model>();
  private anchorX = Number.NaN;
  private anchorZ = Number.NaN;
  private builtVersion = -1;
  instances = 0;

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly camera: Camera,
    frame: FrameUniforms,
    private readonly entities: EntityState,
  ) {
    const module = device.createShaderModule({
      label: "entities shader",
      code: frameSource + objectsSource,
    });
    this.pipeline = device.createRenderPipeline({
      label: "entities pipeline",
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
      fragment: { module, entryPoint: "fs_main", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "back" },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "less",
      },
    });
    this.anchorBuffer = device.createBuffer({
      label: "entities anchor",
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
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
    const { camera } = this;
    const moved =
      Number.isNaN(this.anchorX) ||
      Math.hypot(camera.x - this.anchorX, camera.z - this.anchorZ) > REANCHOR;
    if (moved) {
      this.anchorX = Math.round(camera.x);
      this.anchorZ = Math.round(camera.z);
    }
    if (moved || this.builtVersion !== this.entities.version) this.rebuild();
    if (this.instances === 0) return;

    this.device.queue.writeBuffer(
      this.anchorBuffer,
      0,
      Float32Array.from([
        this.anchorX - camera.x,
        -camera.y,
        this.anchorZ - camera.z,
        0,
      ]),
    );
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.frameGroup);
    pass.setBindGroup(1, this.anchorGroup);
    for (const model of this.models.values()) {
      if (model.count === 0 || !model.instances) continue;
      pass.setVertexBuffer(0, model.vertices);
      pass.setVertexBuffer(1, model.instances);
      pass.draw(model.vertexCount, model.count);
    }
  }

  destroy(): void {
    for (const model of this.models.values()) {
      model.vertices.destroy();
      model.instances?.destroy();
    }
    this.anchorBuffer.destroy();
  }

  private modelFor(key: string, group: ModelInstances): Model {
    let model = this.models.get(key);
    if (model === undefined) {
      const vertices = entityModel(group.kind, group.height, group.config);
      const buffer = this.device.createBuffer({
        label: `entity ${key}`,
        size: vertices.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(buffer, 0, vertices);
      model = {
        vertices: buffer,
        vertexCount: vertices.length / PLACEHOLDER_FLOATS,
        instances: null,
        capacity: 0,
        count: 0,
      };
      this.models.set(key, model);
    }
    return model;
  }

  private rebuild(): void {
    this.builtVersion = this.entities.version;
    for (const model of this.models.values()) model.count = 0;
    let total = 0;
    const groups = entityInstances(
      this.entities.set.values(),
      this.anchorX,
      this.anchorZ,
    );
    for (const [key, group] of groups) {
      const { data } = group;
      const model = this.modelFor(key, group);
      model.count = data.length / ENTITY_INSTANCE_FLOATS;
      total += model.count;
      if (model.count > model.capacity || !model.instances) {
        model.instances?.destroy();
        model.capacity = Math.max(16, model.count * 2);
        model.instances = this.device.createBuffer({
          label: `entity instances ${key}`,
          size: model.capacity * ENTITY_INSTANCE_FLOATS * 4,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
      }
      this.device.queue.writeBuffer(
        model.instances,
        0,
        Float32Array.from(data),
      );
    }
    this.instances = total;
  }
}
