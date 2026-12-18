import {
  BUILDING_IDS,
  BUILDING_SHAPES,
  type BuildingId,
  faceNormal,
} from "../../src/catalog/shapes";
import { regionKey } from "../../src/gen/regions";
import {
  REGION_SIZE,
  type Rotation,
  SUBSCRIPTION_DISTANCE,
  footprint,
  footprintCells,
  isValidHeight,
  modelOrigin,
  placedPorts,
  regionCoords,
  regionOfCell,
  regionWithin,
  regionsWithin,
  turnFace,
  turnXZ,
} from "../../src/grid/cells";
import { MAX_SUBSCRIBED_REGIONS } from "../../src/protocol/binary";

// the building grid (spec section 12, #36, #215-#217): footprints and
// ports after rotation, and the 64 m regions

const ROTATIONS: Rotation[] = [0, 1, 2, 3];

function heightsOf(kind: BuildingId): number[] {
  const shape = BUILDING_SHAPES[kind];
  const [min, max] = shape.heights ?? [shape.size[2], shape.size[2]];
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}

const cases = BUILDING_IDS.flatMap((kind) =>
  ROTATIONS.map((rotation) => [kind, rotation] as [BuildingId, Rotation]),
);

describe("rotation", () => {
  it("turns clockwise seen from above, as ruins do", () => {
    // the front (+z, south) faces west after a quarter turn
    expect(turnXZ(0, 1, 1)).toEqual([-1, 0]);
    expect(turnXZ(0, 1, 2)).toEqual([0, -1]);
    expect(turnXZ(0, 1, 3)).toEqual([1, 0]);
    expect(turnXZ(3, -2, 0)).toEqual([3, -2]);
    expect(turnFace("+z", 1)).toBe("-x");
    expect(turnFace("-x", 1)).toBe("-z");
    expect(turnFace("+x", 3)).toBe("-z");
  });

  it("turns faces as it turns their normals", () => {
    for (const face of ["+z", "-z", "+x", "-x"] as const) {
      for (const rotation of ROTATIONS) {
        const [x, , z] = faceNormal(face);
        const [tx, tz] = turnXZ(x, z, rotation);
        expect(faceNormal(turnFace(face, rotation))).toEqual([tx, 0, tz]);
      }
    }
  });

  it("knows the heights of fixed and adjustable pieces", () => {
    expect(isValidHeight("furnace", 2)).toBe(true);
    expect(isValidHeight("furnace", 3)).toBe(false);
    expect(isValidHeight("woodenSupport", 1)).toBe(true);
    expect(isValidHeight("woodenSupport", 8)).toBe(true);
    expect(isValidHeight("woodenSupport", 9)).toBe(false);
    expect(isValidHeight("verticalBelt", 16)).toBe(true);
    expect(isValidHeight("verticalBelt", 1.5)).toBe(false);
  });
});

describe("footprints", () => {
  it.each(cases)("%s turned %i covers its box once", (kind, rotation) => {
    const cell = { x: 62, y: -3, z: -2 };
    for (const height of heightsOf(kind)) {
      const size = footprint(BUILDING_SHAPES[kind], rotation, height);
      const [width, depth] = BUILDING_SHAPES[kind].size;
      expect([size.width, size.depth]).toEqual(
        rotation % 2 === 0 ? [width, depth] : [depth, width],
      );
      const cells = footprintCells(kind, cell, rotation, height);
      expect(cells).toHaveLength(size.width * size.depth * height);
      expect(new Set(cells.map((c) => `${c.x},${c.y},${c.z}`)).size).toBe(
        cells.length,
      );
      for (const c of cells) {
        expect(c.x - cell.x).toBeGreaterThanOrEqual(0);
        expect(c.x - cell.x).toBeLessThan(size.width);
        expect(c.y - cell.y).toBeGreaterThanOrEqual(0);
        expect(c.y - cell.y).toBeLessThan(height);
        expect(c.z - cell.z).toBeGreaterThanOrEqual(0);
        expect(c.z - cell.z).toBeLessThan(size.depth);
      }
      // the model's origin is the bottom centre of the footprint
      expect(modelOrigin(kind, cell, rotation)).toEqual([
        cell.x + size.width / 2,
        cell.y,
        cell.z + size.depth / 2,
      ]);
    }
  });
});

describe("ports after rotation", () => {
  it.each(cases)(
    "%s turned %i has its ports on its faces",
    (kind, rotation) => {
      const cell = { x: -7, y: 12, z: 130 };
      for (const height of heightsOf(kind)) {
        const size = footprint(BUILDING_SHAPES[kind], rotation, height);
        const cells = new Set(
          footprintCells(kind, cell, rotation, height).map(
            (c) => `${c.x},${c.y},${c.z}`,
          ),
        );
        const ports = placedPorts(kind, cell, rotation, height);
        expect(ports).toHaveLength(BUILDING_SHAPES[kind].ports.length);
        for (const port of ports) {
          const { anchor, face } = port;
          // the port's cell is part of the footprint, next to its face
          expect(
            cells.has(`${port.cell.x},${port.cell.y},${port.cell.z}`),
          ).toBe(true);
          expect(face).toBe(turnFace(port.spec.face, rotation));
          // the anchor lies on the face, at the middle of the cell's edge
          // and PORT_HEIGHT above the bottom of its row
          const [nx, , nz] = faceNormal(face);
          expect(anchor[1]).toBe(port.cell.y + 0.5);
          expect(anchor[0]).toBe(port.cell.x + 0.5 + nx / 2);
          expect(anchor[2]).toBe(port.cell.z + 0.5 + nz / 2);
          if (face === "+x") expect(anchor[0]).toBe(cell.x + size.width);
          if (face === "-x") expect(anchor[0]).toBe(cell.x);
          if (face === "+z") expect(anchor[2]).toBe(cell.z + size.depth);
          if (face === "-z") expect(anchor[2]).toBe(cell.z);
        }
      }
    },
  );

  it("puts a furnace's output on the west after a quarter turn", () => {
    const out = placedPorts("furnace", { x: 10, y: 5, z: 20 }, 1).find(
      (port) => port.spec.flow === "out",
    );
    expect(out?.face).toBe("-x");
    expect(out?.cell).toEqual({ x: 10, y: 5, z: 20 });
    expect(out?.anchor).toEqual([10, 5.5, 20.5]);
  });

  it("keeps an assembler's output in the middle of its long side", () => {
    // 3 wide and 2 deep: turned, 2 along x and 3 along z
    const out = placedPorts("assembler", { x: 0, y: 0, z: 0 }, 1).find(
      (port) => port.spec.flow === "out",
    );
    expect(out?.face).toBe("-x");
    expect(out?.cell).toEqual({ x: 0, y: 0, z: 1 });
    expect(out?.anchor).toEqual([0, 0.5, 1.5]);
  });

  it("puts a vertical belt's output on its top row", () => {
    const [input, output] = placedPorts(
      "verticalBelt",
      { x: 3, y: 1, z: 3 },
      2,
      6,
    );
    expect(input.cell.y).toBe(1);
    expect(output.cell.y).toBe(6);
    expect(output.face).toBe("-z");
  });
});

describe("regions", () => {
  it("are generation's 64 m squares, with negative coordinates", () => {
    expect(REGION_SIZE).toBe(64);
    expect(regionOfCell({ x: 63, z: 0 })).toBe(regionKey(0, 0));
    expect(regionOfCell({ x: 64, z: -1 })).toBe(regionKey(1, -1));
    expect(regionOfCell({ x: -64, z: -65 })).toBe(regionKey(-1, -2));
    for (const [rx, rz] of [
      [0, 0],
      [-1, 5],
      [300, -301],
      [-16_384, 16_384],
    ]) {
      expect(regionCoords(regionKey(rx, rz))).toEqual([rx, rz]);
    }
  });

  it("lists the regions within a distance, nearest first", () => {
    const found = regionsWithin(10.5, -3, 150);
    expect(found[0]).toEqual([0, -1]);
    expect(found).toContainEqual([2, 1]);
    expect(found).not.toContainEqual([3, 0]); // 182 m away
    for (const [rx, rz] of found) {
      expect(regionWithin(rx, rz, 10.5, -3, 150)).toBe(true);
    }
    const distances = found.map(([rx, rz]) =>
      Math.hypot((rx + 0.5) * 64 - 10.5, (rz + 0.5) * 64 + 3),
    );
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
  });

  it("fits a subscription at the largest distance and its slack into one message", () => {
    const found = regionsWithin(31.9, -32.1, SUBSCRIPTION_DISTANCE + 128);
    expect(found.length).toBeLessThanOrEqual(MAX_SUBSCRIBED_REGIONS);
    expect(found.length).toBeGreaterThan(500);
  });
});
