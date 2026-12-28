import { useCallback, useSyncExternalStore } from "react";
import type { Health } from "@learn-sdn-hub/automata-core";

import type { HealthState } from "../world/health";

// the player's health as last sent; renders again when it changes
export function useHealth(health: HealthState): Health {
  useSyncExternalStore(
    useCallback((listener) => health.subscribe(listener), [health]),
    () => health.version,
  );
  return health.view;
}
