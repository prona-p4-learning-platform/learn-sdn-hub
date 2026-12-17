import { useCallback, useSyncExternalStore } from "react";

import type { InventoryState } from "../world/inventory";

// re-renders the caller whenever the inventory changes
export function useInventory(inventory: InventoryState): number {
  const subscribe = useCallback(
    (listener: () => void) => inventory.subscribe(listener),
    [inventory],
  );
  return useSyncExternalStore(subscribe, () => inventory.version);
}
