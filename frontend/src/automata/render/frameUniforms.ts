// The per-frame uniforms every world layer shares (shaders: struct Frame):
// the view-projection, the light of the day cycle, the fog and the
// player's light. One buffer, written once per frame.

import type { Lighting } from "./lighting";
import { PLAYER_LIGHT_RADIUS } from "./lighting";
import type { Mat4 } from "./math";

export const FRAME_UNIFORM_SIZE = 64 + 6 * 16;

export class FrameUniforms {
  readonly buffer: GPUBuffer;
  private readonly data = new Float32Array(FRAME_UNIFORM_SIZE / 4);

  constructor(private readonly device: GPUDevice) {
    this.buffer = device.createBuffer({
      label: "frame uniforms",
      size: FRAME_UNIFORM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  // camera: the eye in world metres; patterns use it modulo 1024 m
  write(
    viewProjection: Mat4,
    light: Lighting,
    camera: { x: number; y: number; z: number },
    viewDistance: number,
  ): void {
    const d = this.data;
    d.set(viewProjection, 0);
    d.set([...light.sunDirection, light.daylight], 16);
    d.set([...light.sun, 0], 20);
    d.set([...light.ambient, 0], 24);
    d.set([...light.skyHorizon, viewDistance], 28);
    const wrap = (v: number) => ((v % 1024) + 1024) % 1024;
    d.set(
      [wrap(camera.x), wrap(camera.y), wrap(camera.z), PLAYER_LIGHT_RADIUS],
      32,
    );
    d.set([...light.skyTop, 0], 36);
    this.device.queue.writeBuffer(this.buffer, 0, d);
  }

  destroy(): void {
    this.buffer.destroy();
  }
}
