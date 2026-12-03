// Day and night (#100, #102): purely visual, one cycle for everyone in a
// world, computed from the real time since the world was created, so it
// runs while the world is unloaded and needs no catch-up. The cycle starts
// at sunrise; a new world starts in the morning.

export const DAY_CYCLE_MS = 1_800_000; // 30 minutes
export const DAY_MS = 1_200_000; // 20 of them day
export const NEW_WORLD_DAY_TIME_MS = 120_000; // two minutes after sunrise

// milliseconds into the cycle at a time (ms since the epoch); before the
// world's creation it is the creation's time of day
export function dayTimeAt(createdAtMs: number, nowMs: number): number {
  const since = Math.max(0, nowMs - createdAtMs);
  return (NEW_WORLD_DAY_TIME_MS + since) % DAY_CYCLE_MS;
}
