// The flat placeholder plane of Stage 1 (shaders/ground.wgsl).

import type { Camera } from "../camera";
import { DEPTH_FORMAT } from "../depth";
import type { FrameInfo, RenderLayer } from "../Renderer";
import shaderSource from "../shaders/ground.wgsl?raw";

const UNIFORM_SIZE = 64 + 16 + 16;
const GRID_PERIOD = 64; // metres; a multiple of both grid spacings
const HALF_SIZE = 600; // metres around the camera

export class GroundLayer implements RenderLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly uniformBuffer: GPUBuffer;
  private readonly bindGroup: GPUBindGroup;
  private readonly uniformData = new Float32Array(UNIFORM_SIZE / 4);

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly camera: Camera,
    private readonly sky: GPUColorDict,
  ) {
    const module = device.createShaderModule({
      label: "ground shader",
      code: shaderSource,
    });

    this.pipeline = device.createRenderPipeline({
      label: "ground pipeline",
      layout: "auto",
      vertex: { module, entryPoint: "vs_main" },
      fragment: { module, entryPoint: "fs_main", targets: [{ format }] },
      primitive: { topology: "triangle-strip" },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: "less",
      },
    });

    this.uniformBuffer = device.createBuffer({
      label: "ground uniforms",
      size: UNIFORM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.bindGroup = device.createBindGroup({
      label: "ground bind group",
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }],
    });
  }

  draw(pass: GPURenderPassEncoder, frame: FrameInfo): void {
    const { camera } = this;
    const modulo = (value: number) =>
      ((value % GRID_PERIOD) + GRID_PERIOD) % GRID_PERIOD;

    this.uniformData.set(camera.viewProjection(frame.width / frame.height), 0);
    this.uniformData.set(
      [modulo(camera.x), modulo(camera.z), camera.y, HALF_SIZE],
      16,
    );
    this.uniformData.set([this.sky.r, this.sky.g, this.sky.b, 1], 20);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformData);

    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(4);
  }

  destroy(): void {
    this.uniformBuffer.destroy();
  }
}
