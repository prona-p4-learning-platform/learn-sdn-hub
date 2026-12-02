// A token bucket per key: up to `capacity` requests at once, then one more
// every `refillMs`. In memory, in the main thread; a restart forgets it.

const PRUNE_ABOVE = 10_000; // keys kept before full buckets are dropped

interface Bucket {
  tokens: number;
  at: number; // ms, when tokens was computed
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly capacity: number,
    private readonly refillMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  // takes one token; false if the key has none left
  take(key: string): boolean {
    const now = this.now();
    const tokens = this.tokens(this.buckets.get(key), now);
    if (this.buckets.size > PRUNE_ABOVE) this.prune(now);

    const allowed = tokens >= 1;
    this.buckets.set(key, { tokens: allowed ? tokens - 1 : tokens, at: now });
    return allowed;
  }

  private tokens(bucket: Bucket | undefined, now: number): number {
    if (bucket === undefined) return this.capacity;
    const refilled = bucket.tokens + (now - bucket.at) / this.refillMs;
    return Math.min(this.capacity, refilled);
  }

  // a full bucket is the same as none
  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (this.tokens(bucket, now) >= this.capacity) this.buckets.delete(key);
    }
  }
}

// invite code redemption per user (#22): 5 at once, then one every 12 s
export function redemptionLimiter(now?: () => number): RateLimiter {
  return new RateLimiter(5, 12_000, now);
}
