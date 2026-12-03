// The other players as boxes (shaders/presence.wgsl), one instance each.
// Positions come relative to the camera (#91).

import {
  CROUCH_HEIGHT,
  HEIGHT,
  MOVE_FLAGS,
} from "@learn-sdn-hub/automata-core";

import { POSITION_SCALE, type RemotePlayer } from "../../world/presence";
import type { Camera } from "../camera";
import { DEPTH_FORMAT } from "../depth";
import type { FrameInfo, RenderLayer } from "../Renderer";
import shaderSource from "../shaders/presence.wgsl?raw";

const UNIFORM_SIZE = 64;
const INSTANCE_FLOATS = 8; // offset (xyz, yaw), colour (rgb), height

// a unit cube as 12 triangles: position and normal per vertex
function cube(): Float32Array {
  const faces: [number[], number[], number[]][] = [
    // normal, then two edge directions spanning the face
    [
      [1, 0, 0],
      [0, 0, -1],
      [0, 1, 0],
    ],
    [
      [-1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, -1],
    ],
    [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, -1],
      [-1, 0, 0],
      [0, 1, 0],
    ],
  ];
  const data: number[] = [];
  for (const [n, u, v] of faces) {
    const corner = (a: number, b: number) =>
      [0, 1, 2].map((i) => n[i] * 0.5 + u[i] * a * 0.5 + v[i] * b * 0.5);
    const quad = [
      corner(-1, -1),
      corner(1, -1),
      corner(1, 1),
      corner(-1, -1),
      corner(1, 1),
      corner(-1, 1),
    ];
    for (const p of quad) data.push(...p, ...n);
  }
  return new Float32Array(data);
}

// a stable colour per player
function colorOf(playerId: number): [number, number, number] {
  const hue = (playerId * 0.618_034) % 1;
  const k = (n: number) => (n + hue * 6) % 6;
  const f = (n: number) =>
    0.75 - 0.5 * Math.max(Math.min(k(n), 4 - k(n), 1), 0);
  return [f(5), f(3), f(1)];
}

export class PresenceLayer implements RenderLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly uniformBuffer: GPUBuffer;
  private readonly vertexBuffer: GPUBuffer;
  private readonly bindGroup: GPUBindGroup;
  private readonly vertexCount: number;
  private instanceBuffer: GPUBuffer;
  private instanceData: Float32Array;
  private capacity = 16;
  private count = 0;

  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
    private readonly camera: Camera,
  ) {
    const module = device.createShaderModule({
      label: "presence shader",
      code: shaderSource,
    });

    this.pipeline = device.createRenderPipeline({
      label: "presence pipeline",
      layout: "auto",
      vertex: {
        module,
        entryPoint: "vs_main",
        buffers: [
          {
            arrayStride: 6 * 4,
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x3" },
              { shaderLocation: 1, offset: 12, format: "float32x3" },
            ],
          },
          {
            arrayStride: INSTANCE_FLOATS * 4,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 2, offset: 0, format: "float32x4" },
              { shaderLocation: 3, offset: 16, format: "float32x4" },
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

    const vertices = cube();
    this.vertexCount = vertices.length / 6;
    this.vertexBuffer = device.createBuffer({
      label: "presence cube",
      size: vertices.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.vertexBuffer, 0, vertices);

    this.instanceData = new Float32Array(this.capacity * INSTANCE_FLOATS);
    this.instanceBuffer = this.createInstanceBuffer();

    this.uniformBuffer = device.createBuffer({
      label: "presence uniforms",
      size: UNIFORM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.bindGroup = device.createBindGroup({
      label: "presence bind group",
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }],
    });
  }

  // the players to draw this frame, in world metres
  update(players: readonly RemotePlayer[]): void {
    if (players.length > this.capacity) {
      while (this.capacity < players.length) this.capacity *= 2;
      this.instanceBuffer.destroy();
      this.instanceData = new Float32Array(this.capacity * INSTANCE_FLOATS);
      this.instanceBuffer = this.createInstanceBuffer();
    }
    const { camera } = this;
    players.forEach((player, i) => {
      const [r, g, b] = colorOf(player.playerId);
      this.instanceData.set(
        [
          player.x - camera.x,
          player.y - camera.y,
          player.z - camera.z,
          player.yaw,
          r,
          g,
          b,
          // crouching players are lower (#208)
          ((player.flags & MOVE_FLAGS.crouched) !== 0
            ? CROUCH_HEIGHT
            : HEIGHT) / POSITION_SCALE,
        ],
        i * INSTANCE_FLOATS,
      );
    });
    this.count = players.length;
  }

  draw(pass: GPURenderPassEncoder, frame: FrameInfo): void {
    if (this.count === 0) return;
    this.device.queue.writeBuffer(
      this.uniformBuffer,
      0,
      this.camera.viewProjection(frame.width / frame.height),
    );
    this.device.queue.writeBuffer(
      this.instanceBuffer,
      0,
      this.instanceData,
      0,
      this.count * INSTANCE_FLOATS,
    );

    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.setVertexBuffer(0, this.vertexBuffer);
    pass.setVertexBuffer(1, this.instanceBuffer);
    pass.draw(this.vertexCount, this.count);
  }

  destroy(): void {
    this.uniformBuffer.destroy();
    this.vertexBuffer.destroy();
    this.instanceBuffer.destroy();
  }

  private createInstanceBuffer(): GPUBuffer {
    return this.device.createBuffer({
      label: "presence instances",
      size: this.instanceData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
  }
}
