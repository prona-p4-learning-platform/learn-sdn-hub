import {
  CELL_METRES,
  EXPLORED_TILE_BYTES,
  ExploredArea,
  REVEAL_RADIUS_METRES,
  TILE_CELLS,
  decodeExplored,
  encodeExplored,
} from "../../src/world/explored";

// positions are 1/256 m, like poses on the wire
const M = 256;

function explored(area: ExploredArea): string[] {
  const cells: string[] = [];
  for (const tile of area.tiles()) {
    for (let i = 0; i < TILE_CELLS * TILE_CELLS; i++) {
      if (tile.bits[i >> 3] & (1 << (i & 7))) {
        const cx = tile.tx * TILE_CELLS + (i % TILE_CELLS);
        const cz = tile.tz * TILE_CELLS + Math.floor(i / TILE_CELLS);
        cells.push(`${cx},${cz}`);
      }
    }
  }
  return cells.sort();
}

describe("explored area", () => {
  it("uses 32 m cells, 32 × 32 cells per tile and a 160 m radius", () => {
    expect(CELL_METRES).toBe(32);
    expect(TILE_CELLS).toBe(32);
    expect(EXPLORED_TILE_BYTES).toBe(128);
    expect(REVEAL_RADIUS_METRES).toBe(160);
  });

  it("starts empty", () => {
    const area = new ExploredArea();
    expect(area.tiles()).toEqual([]);
    expect(area.isExplored(0, 0)).toBe(false);
  });

  it("reveals the cells whose centres lie within 160 m", () => {
    const area = new ExploredArea();
    // the centre of cell (0, 0)
    expect(area.reveal(16 * M, 16 * M)).toBe(true);

    expect(area.isExplored(0, 0)).toBe(true);
    // 5 cells east: centre 160 m away, on the radius
    expect(area.isExplored(5, 0)).toBe(true);
    expect(area.isExplored(-5, 0)).toBe(true);
    expect(area.isExplored(0, 5)).toBe(true);
    // 6 cells away: 192 m
    expect(area.isExplored(6, 0)).toBe(false);
    // diagonal 4, 4: 181 m
    expect(area.isExplored(4, 4)).toBe(false);
    // diagonal 3, 4: 160 m
    expect(area.isExplored(3, 4)).toBe(true);

    // pi * 5^2 rounded to lattice points within radius 5: 81
    expect(explored(area)).toHaveLength(81);
  });

  it("reports whether a reveal changed anything", () => {
    const area = new ExploredArea();
    expect(area.reveal(0, 0)).toBe(true);
    expect(area.reveal(0, 0)).toBe(false);
    expect(area.reveal(M, 0)).toBe(false); // the same cells
    expect(area.reveal(40 * M, 0)).toBe(true);
  });

  it("spans tile borders and negative coordinates", () => {
    const area = new ExploredArea();
    // the corner between tiles (-1, -1), (0, -1), (-1, 0) and (0, 0)
    area.reveal(0, 0);
    expect(
      area
        .tiles()
        .map((t) => `${t.tx},${t.tz}`)
        .sort(),
    ).toEqual(["-1,-1", "-1,0", "0,-1", "0,0"]);
    expect(area.isExplored(-1, -1)).toBe(true);
    expect(area.isExplored(-5, -1)).toBe(true);
    expect(area.isExplored(-6, -1)).toBe(false);
    // far west, in tile -9
    area.reveal(-9000 * M, 0);
    expect(area.isExplored(Math.floor(-9000 / 32), 0)).toBe(true);
  });

  it("round-trips through encode and decode", () => {
    const area = new ExploredArea();
    area.reveal(0, 0);
    area.reveal(5000 * M, -7000 * M);
    const bytes = encodeExplored(area);
    const back = decodeExplored(bytes);
    expect(back).not.toBeNull();
    expect(explored(back!)).toEqual(explored(area));
    expect(encodeExplored(new ExploredArea())).toEqual(
      new Uint8Array([0, 0, 0, 0]),
    );
    expect(explored(decodeExplored(new Uint8Array(0))!)).toEqual([]);
  });

  it("adds tiles from the wire, merging bits", () => {
    const area = new ExploredArea();
    area.reveal(0, 0);
    const other = new ExploredArea();
    other.reveal(300 * M, 0);
    for (const tile of other.tiles()) area.addTile(tile);
    expect(area.isExplored(0, 0)).toBe(true);
    expect(area.isExplored(9, 0)).toBe(true);
  });

  it.each([
    ["a truncated count", new Uint8Array([1, 0])],
    ["a truncated tile", new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 1])],
    ["trailing bytes", new Uint8Array([0, 0, 0, 0, 9])],
    [
      "a duplicate tile",
      (() => {
        const bytes = new Uint8Array(4 + 2 * (4 + 128));
        bytes[0] = 2;
        return bytes;
      })(),
    ],
  ])("refuses %s", (_name, bytes) => {
    expect(decodeExplored(bytes)).toBeNull();
  });
});
