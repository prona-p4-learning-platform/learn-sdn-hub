import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_USER_SETTINGS } from "@learn-sdn-hub/automata-core";

import { fakeLobby } from "../../ui/__tests__/fakeLobby";
import { loadDeviceSettings } from "../settings";
import { useSettings } from "../useSettings";

// synced settings come from GetProfile and go out with SaveSettings; the
// device's stay in localStorage (Task 7b)

afterEach(() => window.localStorage.clear());

const stored = {
  ...DEFAULT_USER_SETTINGS,
  keys: { ...DEFAULT_USER_SETTINGS.keys, forward: "KeyI" },
  fieldOfView: 100,
};

describe("useSettings", () => {
  it("reads the profile once the connection is ready", async () => {
    const lobby = fakeLobby();
    lobby.getProfile.mockResolvedValue({
      code: "ok",
      data: { displayName: "Ada", settings: stored },
    });
    const { result, rerender } = renderHook(
      ({ ready }) => useSettings(lobby, ready),
      { initialProps: { ready: false } },
    );
    expect(result.current.synced).toEqual(DEFAULT_USER_SETTINGS);
    expect(lobby.getProfile).not.toHaveBeenCalled();

    rerender({ ready: true });
    await waitFor(() => expect(result.current.synced).toEqual(stored));
    expect(result.current.storedName).toBe("Ada");
  });

  it("keeps the defaults when the profile cannot be read", async () => {
    const lobby = fakeLobby();
    lobby.getProfile.mockResolvedValue({ code: "client.timeout" });
    const { result } = renderHook(() => useSettings(lobby, true));
    await waitFor(() => expect(lobby.getProfile).toHaveBeenCalled());
    expect(result.current.synced).toEqual(DEFAULT_USER_SETTINGS);
    expect(result.current.storedName).toBeNull();
  });

  it("sends synced settings and keeps device settings on the device", async () => {
    const lobby = fakeLobby();
    const { result } = renderHook(() => useSettings(lobby, true));
    let code = "";
    await act(async () => {
      code = await result.current.save(stored, {
        viewDistance: 128,
        quality: "high",
      });
    });
    expect(code).toBe("ok");
    expect(lobby.saveSettings).toHaveBeenCalledWith(stored);
    expect(result.current.synced).toEqual(stored);
    expect(result.current.device).toEqual({
      viewDistance: 128,
      quality: "high",
    });
    expect(loadDeviceSettings()).toEqual({
      viewDistance: 128,
      quality: "high",
    });
  });

  it("goes back to the saved settings when the server refuses", async () => {
    const lobby = fakeLobby();
    lobby.saveSettings.mockResolvedValue({ code: "server.unavailable" });
    const { result } = renderHook(() => useSettings(lobby, true));
    await waitFor(() => expect(lobby.getProfile).toHaveBeenCalled());
    let code = "";
    await act(async () => {
      code = await result.current.save(stored, result.current.device);
    });
    expect(code).toBe("server.unavailable");
    expect(result.current.synced).toEqual(DEFAULT_USER_SETTINGS);
  });
});
