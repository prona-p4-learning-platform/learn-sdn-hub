import { BATCH_DELAY_MS, Batch } from "../../../src/world/Batch";

// batched writes per world (Stage 3 plan, persistence): at most 2 s after
// a change, the latest write of each key, without a store round trip on
// the hot path

describe("Batch", () => {
  it("writes within 2 s of the first change, once per key", () => {
    const batch = new Batch();
    const written: string[] = [];
    batch.mark("alice", () => written.push("alice 1"), 1000);
    batch.mark("team", () => written.push("team"), 1500);
    batch.mark("alice", () => written.push("alice 2"), 2900);

    expect(BATCH_DELAY_MS).toBe(2000);
    expect(batch.flush(2999)).toBe(0);
    expect(written).toEqual([]);
    expect(batch.flush(3000)).toBe(2);
    expect(written).toEqual(["alice 2", "team"]);
    expect(batch.flush(10_000)).toBe(0);
  });

  it("starts the next window with the next change", () => {
    const batch = new Batch();
    const written: number[] = [];
    batch.mark("a", () => written.push(1), 0);
    batch.flush(2000);
    batch.mark("a", () => written.push(2), 5000);
    expect(batch.flush(6999)).toBe(0);
    expect(batch.flush(7000)).toBe(1);
    expect(written).toEqual([1, 2]);
  });

  it("drops a key whose record is written another way", () => {
    const batch = new Batch();
    const written: string[] = [];
    batch.mark("alice", () => written.push("alice"), 0);
    batch.mark("bob", () => written.push("bob"), 0);
    batch.drop("alice");
    batch.flush(2000);
    expect(written).toEqual(["bob"]);
    batch.drop("nobody");
    expect(batch.pending).toBe(0);
  });

  it("writes everything at once when forced (unload)", () => {
    const batch = new Batch();
    const written: string[] = [];
    batch.mark("a", () => written.push("a"), 0);
    expect(batch.flush(1, true)).toBe(1);
    expect(written).toEqual(["a"]);
  });
});
