// WebGPU setup shared by every render layer

export interface GpuContext {
  device: GPUDevice;
  context: GPUCanvasContext;
  format: GPUTextureFormat;
  canvas: HTMLCanvasElement;
}

// reason: a string-table key (#173); detail: the browser's own message
export type GpuProblem = "gpu.missing" | "gpu.noAdapter" | "gpu.deviceFailed";

export type GpuDeviceResult =
  | { ok: true; device: GPUDevice }
  | { ok: false; reason: GpuProblem; detail?: string };

export function isWebGpuAvailable(): boolean {
  return "gpu" in navigator;
}

export async function requestGpuDevice(): Promise<GpuDeviceResult> {
  if (!isWebGpuAvailable()) {
    return { ok: false, reason: "gpu.missing" };
  }

  const adapter = await navigator.gpu.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) {
    return { ok: false, reason: "gpu.noAdapter" };
  }

  try {
    return { ok: true, device: await adapter.requestDevice() };
  } catch (error) {
    return { ok: false, reason: "gpu.deviceFailed", detail: String(error) };
  }
}

export function configureCanvas(
  canvas: HTMLCanvasElement,
  device: GPUDevice,
): GpuContext | null {
  const context = canvas.getContext("webgpu");
  if (!context) return null;

  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });

  return { device, context, format, canvas };
}

// scale: canvas pixels per CSS pixel (the graphics quality, Task 7b)
export function syncCanvasSize(
  gpu: GpuContext,
  scale = window.devicePixelRatio,
): boolean {
  const { canvas, device } = gpu;
  const maxSize = device.limits.maxTextureDimension2D;
  const clamp = (value: number) => Math.max(1, Math.min(value, maxSize));

  const rect = canvas.getBoundingClientRect();
  const width = clamp(Math.round(rect.width * scale));
  const height = clamp(Math.round(rect.height * scale));

  if (canvas.width === width && canvas.height === height) return false;
  canvas.width = width;
  canvas.height = height;
  return true;
}
