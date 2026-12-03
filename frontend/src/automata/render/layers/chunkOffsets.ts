// Per-chunk uniforms with dynamic offsets: the chunk's origin minus the eye,
// computed in float64 each frame (#91) and written in one go.

export const SLOT = 256; // minUniformBufferOffsetAlignment
export const MAX_CHUNKS = 4096;

export class ChunkOffsets {
  readonly buffer: GPUBuffer;
  private readonly data = new Float32Array((SLOT / 4) * MAX_CHUNKS);

  constructor(
    private readonly device: GPUDevice,
    label: string,
  ) {
    this.buffer = device.createBuffer({
      label,
      size: SLOT * MAX_CHUNKS,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  set(slot: number, x: number, y: number, z: number): void {
    this.data.set([x, y, z, 0], (slot * SLOT) / 4);
  }

  flush(slots: number): void {
    if (slots === 0) return;
    this.device.queue.writeBuffer(
      this.buffer,
      0,
      this.data,
      0,
      (slots * SLOT) / 4,
    );
  }

  destroy(): void {
    this.buffer.destroy();
  }
}

// the layout of a chunk group: one uniform with a dynamic offset
export function chunkGroupLayout(device: GPUDevice): GPUBindGroupLayout {
  return device.createBindGroupLayout({
    label: "chunk offset layout",
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX,
        buffer: { type: "uniform", hasDynamicOffset: true, minBindingSize: 16 },
      },
    ],
  });
}

// the layout of the frame group: the frame uniforms and, for the terrain,
// the biome palette
export function frameGroupLayout(
  device: GPUDevice,
  bindings: number,
): GPUBindGroupLayout {
  return device.createBindGroupLayout({
    label: "frame layout",
    entries: Array.from({ length: bindings }, (_, binding) => ({
      binding,
      visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
      buffer: { type: "uniform" as const },
    })),
  });
}
