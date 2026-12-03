import { walkPlannedCaves } from "./walk";

// #214: every planned cave system can be walked, tunnel by tunnel, to the
// end of each chain of tunnels and back, with the physics body: no lips
// where tunnels meet, no holes where they pass each other, no trenches
// across chambers (#209). The other four of the eight seeds (caves.test.ts).

describe("walkable caves (#214)", () => {
  it.each([99, 1234, 65_535, 4_000_000_000])(
    "walks every tunnel chain there and back, seed %d",
    (seed) => {
      const { stuck, walked } = walkPlannedCaves(seed);
      expect(stuck).toEqual([]);
      expect(walked).toBeGreaterThan(20);
    },
  );
});
