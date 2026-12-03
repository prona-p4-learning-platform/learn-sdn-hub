// The depth buffer of the main pass: a texture the size of the canvas,
// recreated whenever the canvas is resized. Every pipeline that draws into
// the main pass declares DEPTH_FORMAT.

export const DEPTH_FORMAT: GPUTextureFormat = "depth24plus";

export class DepthTarget {
  private texture: GPUTexture | null = null;
  private textureView: GPUTextureView | null = null;

  constructor(private readonly device: GPUDevice) {}

  view(width: number, height: number): GPUTextureView {
    if (
      !this.texture ||
      !this.textureView ||
      this.texture.width !== width ||
      this.texture.height !== height
    ) {
      this.texture?.destroy();
      this.texture = this.device.createTexture({
        label: "depth",
        size: { width, height },
        format: DEPTH_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
      this.textureView = this.texture.createView();
    }
    return this.textureView;
  }

  destroy(): void {
    this.texture?.destroy();
    this.texture = null;
    this.textureView = null;
  }
}
