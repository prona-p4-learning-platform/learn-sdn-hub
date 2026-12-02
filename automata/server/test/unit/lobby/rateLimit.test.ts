import { RateLimiter, redemptionLimiter } from "../../../src/lobby/rateLimit";

describe("RateLimiter", () => {
  let now: number;
  beforeEach(() => {
    now = 0;
  });

  it("allows the capacity at once, then one per refill interval", () => {
    const limiter = new RateLimiter(3, 1000, () => now);
    expect([1, 2, 3, 4].map(() => limiter.take("a"))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    now = 999;
    expect(limiter.take("a")).toBe(false);
    now = 1500; // 0.999 tokens by 999, 1.5 by 1500
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
  });

  it("keeps keys apart and refills no further than the capacity", () => {
    const limiter = new RateLimiter(2, 1000, () => now);
    limiter.take("a");
    limiter.take("a");
    expect(limiter.take("b")).toBe(true);

    now = 60_000;
    expect([1, 2, 3].map(() => limiter.take("a"))).toEqual([true, true, false]);
  });

  it("limits invite code redemption to 5 at once, then one every 12 s (#22)", () => {
    const limiter = redemptionLimiter(() => now);
    for (let i = 0; i < 5; i++) expect(limiter.take("u")).toBe(true);
    expect(limiter.take("u")).toBe(false);
    now = 12_000;
    expect(limiter.take("u")).toBe(true);
  });

  it("forgets full buckets once it holds many keys", () => {
    const limiter = new RateLimiter(1, 1000, () => now);
    for (let i = 0; i <= 10_001; i++) limiter.take(`u${i}`);
    now = 1000; // every bucket is full again
    limiter.take("last");
    expect(
      (limiter as unknown as { buckets: Map<string, unknown> }).buckets.size,
    ).toBe(1);
  });
});
