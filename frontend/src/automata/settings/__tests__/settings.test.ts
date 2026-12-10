import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_DEVICE_SETTINGS,
  VIEW_DISTANCES,
  keyName,
  loadDeviceSettings,
  qualityOf,
  saveDeviceSettings,
} from "../settings";

// the settings kept on this device (Task 7b, #138): view distance and
// graphics quality depend on the GPU, so they are not synced

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe("device settings", () => {
  it("starts at 384 m and medium quality", () => {
    expect(loadDeviceSettings()).toEqual({
      viewDistance: 384,
      quality: "medium",
    });
    expect(DEFAULT_DEVICE_SETTINGS).toEqual({
      viewDistance: 384,
      quality: "medium",
    });
    expect(VIEW_DISTANCES).toEqual([128, 256, 384, 512, 768]);
  });

  it("keeps what was saved", () => {
    saveDeviceSettings({ viewDistance: 768, quality: "high" });
    expect(loadDeviceSettings()).toEqual({
      viewDistance: 768,
      quality: "high",
    });
  });

  it.each([
    ["not JSON", "{"],
    ["an unknown distance", JSON.stringify({ viewDistance: 300 })],
    ["an unknown quality", JSON.stringify({ quality: "ultra" })],
    ["not an object", "3"],
  ])("falls back to the defaults for a stored value that is %s", (_n, raw) => {
    window.localStorage.setItem("automata.device", raw);
    expect(loadDeviceSettings()).toEqual(DEFAULT_DEVICE_SETTINGS);
  });

  it("keeps a valid field when another is missing", () => {
    window.localStorage.setItem(
      "automata.device",
      JSON.stringify({ quality: "low" }),
    );
    expect(loadDeviceSettings()).toEqual({ viewDistance: 384, quality: "low" });
  });

  it("names keys as they read on the keyboard", () => {
    expect(
      ["KeyW", "Digit1", "ShiftLeft", "ControlRight", "Space", "ArrowUp"].map(
        keyName,
      ),
    ).toEqual(["W", "1", "Shift", "Ctrl", "Space", "↑"]);
  });

  it("maps the quality to a render scale and an object distance", () => {
    vi.stubGlobal("devicePixelRatio", 3);
    expect(qualityOf("low")).toEqual({
      renderScale: 0.75,
      objectDistance: 128,
    });
    expect(qualityOf("medium")).toEqual({
      renderScale: 1,
      objectDistance: 192,
    });
    expect(qualityOf("high")).toEqual({ renderScale: 2, objectDistance: 256 });
    vi.stubGlobal("devicePixelRatio", 1.25);
    expect(qualityOf("high").renderScale).toBe(1.25);
  });
});
