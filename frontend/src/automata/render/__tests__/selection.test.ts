import { describe, expect, it } from "vitest";

import type { ColumnInfo } from "../../workers/messages";
import {
  BAND_MARGIN,
  CHUNK,
  NEAR_RADIUS,
  keepChunk,
  selectChunks,
} from "../selection";

// review B7: the surface band within the view distance plus every chunk
// near the player, nearest first

const flat = (height: number): ColumnInfo => ({
  minSurface: height,
  maxSurface: height,
  caveMinY: null,
  caveMaxY: null,
});

describe("chunk selection", () => {
  it("asks for missing column summaries, nearest first", () => {
    const { columns, chunks } = selectChunks(10, 20, 10, 96, () => undefined);
    expect(chunks.every((c) => Math.abs(c.cy) <= 3)).toBe(true);
    expect(columns[0]).toEqual([0, 0]);
    expect(columns.length).toBeGreaterThan(20);
  });

  it("takes the surface band and the near chunks, not the rock between", () => {
    const ground = 100;
    const { chunks } = selectChunks(0, ground + 2, 0, 256, () => flat(ground));
    const levels = new Set(
      chunks.filter((c) => Math.hypot(c.cx, c.cz) > 4).map((c) => c.cy),
    );
    // far away only the band around the ground
    expect([...levels].sort()).toEqual(
      [
        Math.floor((ground - BAND_MARGIN) / CHUNK),
        Math.floor((ground + BAND_MARGIN) / CHUNK),
      ].filter((v, i, a) => a.indexOf(v) === i),
    );
    // near the player every direction, also below the band
    const below = chunks.filter((c) => c.cx === 0 && c.cz === 0 && c.cy < 2);
    expect(below.length).toBeGreaterThan(0);
    for (const c of chunks) {
      const far = Math.hypot(c.cx * CHUNK, c.cz * CHUNK) > 256 + CHUNK * 2;
      expect(far).toBe(false);
    }
    expect(NEAR_RADIUS).toBeLessThan(256);
  });

  it("puts nearer chunks and chunks in view first", () => {
    const inView = (cx: number) => cx >= 0;
    const { chunks } = selectChunks(0, 10, 0, 160, () => flat(0), inView);
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i].priority).toBeGreaterThanOrEqual(chunks[i - 1].priority);
    }
    const behind = chunks.find((c) => c.cx === -2 && c.cz === 0 && c.cy === 0);
    const ahead = chunks.find((c) => c.cx === 1 && c.cz === 0 && c.cy === 0);
    expect(ahead?.priority).toBeLessThan(behind?.priority ?? 0);
  });

  it("keeps chunks a margin beyond the view distance", () => {
    expect(keepChunk(0, 0, 0, 256, 9, 0, 0)).toBe(true); // 288 m
    expect(keepChunk(0, 0, 0, 256, 11, 0, 0)).toBe(false); // 352 m
  });
});
