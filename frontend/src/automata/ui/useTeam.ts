import { useEffect, useState, useSyncExternalStore } from "react";

import type { TeamState } from "../world/team";

const REFRESH_MS = 500;

// renders again with every TeamView
export function useTeam(team: TeamState): void {
  useSyncExternalStore(
    (listener) => team.subscribe(listener),
    () => team.version,
  );
}

// the time, running on while something counts down
export function useNow(running: boolean): number {
  const [, setNow] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(performance.now()), REFRESH_MS);
    return () => clearInterval(timer);
  }, [running]);
  return performance.now();
}
