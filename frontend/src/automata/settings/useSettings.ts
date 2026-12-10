// The player's settings in the game view (Task 7b, #138): the synced ones
// read with GetProfile whenever the connection becomes ready and saved with
// SaveSettings; the device's from localStorage (settings.ts). Until the
// profile arrives, and if it cannot be read, the defaults apply. The profile
// also carries the stored display name, which the display-name dialog
// suggests.

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_USER_SETTINGS,
  type UserSettings,
} from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import type { LobbyClient } from "../net/lobby";
import {
  type DeviceSettings,
  loadDeviceSettings,
  saveDeviceSettings,
} from "./settings";

export interface Settings {
  synced: UserSettings;
  device: DeviceSettings;
  storedName: string | null;
  // stores the device settings here and sends the synced ones; the synced
  // settings change once the server has accepted them
  save: (synced: UserSettings, device: DeviceSettings) => Promise<AnswerCode>;
}

function defaults(): UserSettings {
  return { ...DEFAULT_USER_SETTINGS, keys: { ...DEFAULT_USER_SETTINGS.keys } };
}

export function useSettings(lobby: LobbyClient, ready: boolean): Settings {
  const [synced, setSynced] = useState<UserSettings>(defaults);
  const [device, setDevice] = useState<DeviceSettings>(loadDeviceSettings);
  const [storedName, setStoredName] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    let current = true;
    void lobby.getProfile().then((answer) => {
      if (!current || answer.code !== "ok" || !answer.data) return;
      setSynced(answer.data.settings);
      setStoredName(answer.data.displayName ?? null);
    });
    return () => {
      current = false;
    };
  }, [lobby, ready]);

  const save = useCallback(
    async (next: UserSettings, nextDevice: DeviceSettings) => {
      saveDeviceSettings(nextDevice);
      setDevice(nextDevice);
      const answer = await lobby.saveSettings(next);
      if (answer.code === "ok") setSynced(next);
      return answer.code;
    },
    [lobby],
  );

  return { synced, device, storedName, save };
}
