// The sky (shaders/sky.wgsl): a gradient from the horizon to the zenith by
// the day cycle, and the sun (#100). Drawn first, behind everything.

import type { Camera } from "../camera";
import { DEPTH_FORMAT } from "../depth";
import type { FrameUniforms } from "../frameUniforms";
import { invert } from "../math";
import type { FrameInfo, RenderLayer } from "../Renderer";
import frameSource from "../shaders/frame.wgsl?raw";
import skySource from "../shaders/sky.wgsl?raw";

export class SkyLayer implements RenderLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly frameGroup: GPUBindGroup;
  private readonly skyGroup: GPUBindGroup;
  private readonly skyBuffer: GPUBuffer;

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly camera: Camera,
    frame: FrameUniforms,
  ) {
    const module = device.createShaderModule({
      label: "sky shader",
      code: frameSource + skySource,
    });
    this.pipeline = device.createRenderPipeline({
      label: "sky pipeline",
      layout: "auto",
      vertex: { module, entryPoint: "vs_main" },
      fragment: { module, entryPoint: "fs_main", targets: [{ format }] },
      primitive: { topology: "triangle-list" },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: false,
        depthCompare: "always",
      },
    });
    this.skyBuffer = device.createBuffer({
      label: "sky uniforms",
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.frameGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: frame.buffer } }],
    });
    this.skyGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(1),
      entries: [{ binding: 0, resource: { buffer: this.skyBuffer } }],
    });
  }

  draw(pass: GPURenderPassEncoder, frame: FrameInfo): void {
    const inverse = invert(
      this.camera.viewProjection(frame.width / frame.height),
    );
    if (inverse === null) return;
    this.device.queue.writeBuffer(this.skyBuffer, 0, inverse);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.frameGroup);
    pass.setBindGroup(1, this.skyGroup);
    pass.draw(3);
  }

  destroy(): void {
    this.skyBuffer.destroy();
  }
}
