// Whether this device shows the minimap (Stage 2 Task 7a), in localStorage
// until the synced settings take it over (Task 7b).

const STORAGE_KEY = "automata.minimap";

// whether this device shows the minimap; on unless switched off
export function loadMinimapShown(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveMinimapShown(shown: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, shown ? "on" : "off");
  } catch {
    // private browsing without storage: the choice lasts this stay
  }
}
