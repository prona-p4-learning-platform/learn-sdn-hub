// Batched writes of a loaded world (Stage 3 plan, persistence): a change
// marks its record's key with the function that writes it; at most
// BATCH_DELAY_MS after the first change since the last flush, the latest
// write of every marked key runs once. Nothing on the hot path waits for
// the store, and a burst of changes is written once. The world's tick
// calls flush; unloading forces it.

export const BATCH_DELAY_MS = 2000;

export class Batch {
  private readonly writes = new Map<string, () => void>();
  private dueAt: number | null = null;

  constructor(private readonly delayMs = BATCH_DELAY_MS) {}

  get pending(): number {
    return this.writes.size;
  }

  // write reads the record when it runs, so it writes the latest state
  mark(key: string, write: () => void, now: number): void {
    this.writes.set(key, write);
    this.dueAt ??= now + this.delayMs;
  }

  // the key's record is written another way (a player leaving)
  drop(key: string): void {
    this.writes.delete(key);
    if (this.writes.size === 0) this.dueAt = null;
  }

  // runs the writes once due, or now if forced; how many ran
  flush(now: number, force = false): number {
    if (this.dueAt === null || (!force && now < this.dueAt)) return 0;
    const writes = [...this.writes.values()];
    this.writes.clear();
    this.dueAt = null;
    for (const write of writes) write();
    return writes.length;
  }
}
