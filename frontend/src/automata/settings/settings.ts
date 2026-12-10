// The settings kept on this device (Task 7b, #138): view distance and
// graphics quality depend on the GPU, so they are not synced with the
// player's other settings (core's world/userSettings.ts). They take effect
// the next time a world is entered.

export const VIEW_DISTANCES = [128, 256, 384, 512, 768] as const; // metres
export type ViewDistance = (typeof VIEW_DISTANCES)[number];

export const QUALITIES = ["low", "medium", "high"] as const;
export type Quality = (typeof QUALITIES)[number];

export interface DeviceSettings {
  viewDistance: ViewDistance;
  quality: Quality;
}

// 384 m until Task 8's numbers confirm it
export const DEFAULT_DEVICE_SETTINGS: Readonly<DeviceSettings> = Object.freeze({
  viewDistance: 384,
  quality: "medium",
});

const STORAGE_KEY = "automata.device";

function isViewDistance(value: unknown): value is ViewDistance {
  return (VIEW_DISTANCES as readonly unknown[]).includes(value);
}

function isQuality(value: unknown): value is Quality {
  return (QUALITIES as readonly unknown[]).includes(value);
}

// a stored field that is not valid takes its default
export function loadDeviceSettings(): DeviceSettings {
  let stored: unknown = null;
  try {
    stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    // not JSON: the defaults
  }
  const settings: DeviceSettings = { ...DEFAULT_DEVICE_SETTINGS };
  if (typeof stored !== "object" || stored === null) return settings;
  const { viewDistance, quality } = stored as Record<string, unknown>;
  if (isViewDistance(viewDistance)) settings.viewDistance = viewDistance;
  if (isQuality(quality)) settings.quality = quality;
  return settings;
}

export function saveDeviceSettings(settings: DeviceSettings): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export interface QualityParameters {
  renderScale: number; // canvas pixels per CSS pixel
  objectDistance: number; // metres up to which world objects are drawn
}

export function qualityOf(quality: Quality): QualityParameters {
  switch (quality) {
    case "low":
      return { renderScale: 0.75, objectDistance: 128 };
    case "medium":
      return { renderScale: 1, objectDistance: 192 };
    case "high":
      return {
        renderScale: Math.min(window.devicePixelRatio || 1, 2),
        objectDistance: 256,
      };
  }
}

const ARROWS: Readonly<Record<string, string>> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

// a KeyboardEvent.code as the player reads it on the key: "KeyW" is W,
// "Digit1" is 1, both Shifts are Shift
export function keyName(code: string): string {
  const letter = /^(?:Key|Digit)(.)$/.exec(code);
  if (letter) return letter[1];
  const side = /^(Shift|Control|Alt|Meta)(?:Left|Right)$/.exec(code);
  if (side) return side[1] === "Control" ? "Ctrl" : side[1];
  return ARROWS[code] ?? code.replace(/^Numpad/, "Num ");
}
