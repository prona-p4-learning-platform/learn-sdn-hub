import {
  BUILDING_IDS,
  BUILDING_SHAPES,
  type BuildingId,
  type BuildingShape,
  type PortSpec,
  faceCells,
  isBuildingId,
  portAnchor,
  portRow,
  wireAnchors,
} from "../../src/catalog/shapes";

// footprints, ports and wire anchors (#215-#220, catalogue section 12)

const entries = BUILDING_IDS.map(
  (id) => [id, BUILDING_SHAPES[id]] as [BuildingId, BuildingShape],
);

// the heights a shape can be built at
function heightsOf(shape: BuildingShape): number[] {
  const [min, max] = shape.heights ?? [shape.size[2], shape.size[2]];
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}

// the offset of a port from the face's centre, along the face, in metres
function offset(shape: BuildingShape, port: PortSpec): number {
  const [x, , z] = portAnchor(shape, port);
  return port.face === "+z" || port.face === "-z" ? x : z;
}

function summary(shape: BuildingShape): string {
  const counts = new Map<string, number>();
  for (const port of shape.ports) {
    const key = `${port.kind} ${port.flow}${port.fuel ? " (fuel)" : ""}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([key, count]) => `${count} ${key}`)
    .sort()
    .join(", ");
}

describe("building shapes", () => {
  it("has a shape for every id and nothing else", () => {
    expect(Object.keys(BUILDING_SHAPES).sort()).toEqual(
      [...BUILDING_IDS].sort(),
    );
    expect(new Set(BUILDING_IDS).size).toBe(BUILDING_IDS.length);
  });

  it("checks ids from outside without Object.prototype", () => {
    expect(isBuildingId("constructor")).toBe(true);
    expect(isBuildingId("toString")).toBe(false);
    expect(isBuildingId("__proto__")).toBe(false);
  });

  it.each(entries)("%s has whole cells and a valid height range", (_, s) => {
    for (const cells of s.size) {
      expect(Number.isInteger(cells) && cells >= 1).toBe(true);
    }
    if (s.heights) {
      const [min, max] = s.heights;
      expect(min).toBe(s.size[2]);
      expect(max).toBeGreaterThan(min);
    }
  });

  it.each(entries)("%s has its ports on edge cells, one per face", (_, s) => {
    for (const height of heightsOf(s)) {
      const seen = new Set<string>();
      for (const port of s.ports) {
        expect(Number.isInteger(port.cell)).toBe(true);
        expect(port.cell).toBeGreaterThanOrEqual(0);
        expect(port.cell).toBeLessThan(faceCells(s, port.face));
        const row = portRow(port, height);
        expect(row).toBeGreaterThanOrEqual(0);
        expect(row).toBeLessThan(height);
        const key = `${port.face} ${port.cell} ${row}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
  });

  it.each(entries)("%s follows the port layout (#217)", (id, s) => {
    for (const port of s.ports) {
      // outputs never on the back; inputs on the front only at the link
      if (port.face === "-z") expect(port.flow).not.toBe("out");
      if (port.face === "+z" && id !== "engineLink") {
        expect(port.flow).not.toBe("in");
      }
    }
    for (const face of ["+z", "-z"] as const) {
      const ports = s.ports.filter((port) => port.face === face);
      const width = faceCells(s, face);
      if (width % 2 === 1) {
        // odd faces: one port in the centre, two at -1 and +1
        const offsets = ports
          .map((port) => offset(s, port))
          .sort((a, b) => a - b);
        if (ports.length === 1) expect(offsets).toEqual([0]);
        if (ports.length === 2) expect(offsets).toEqual([-1, 1]);
      } else {
        // even faces: a lone item port left of the centre, a lone fluid
        // port right of it
        for (const kind of ["item", "fluid"] as const) {
          const ofKind = ports.filter((port) => port.kind === kind);
          if (ofKind.length === 1) {
            expect(offset(s, ofKind[0])).toBe(kind === "item" ? -0.5 : 0.5);
          }
        }
      }
    }
  });

  it("matches the ports of catalogue section 5", () => {
    const ports: Partial<Record<BuildingId, string>> = {};
    for (const id of [
      "furnace",
      "electricSmelter",
      "constructor",
      "assembler",
      "foundry",
      "mixer",
      "manufacturer",
      "refinery",
    ] as const) {
      ports[id] = summary(BUILDING_SHAPES[id]);
    }
    expect(ports).toEqual({
      furnace: "1 item in, 1 item in (fuel), 1 item out",
      electricSmelter: "1 item in, 1 item out",
      constructor: "1 item in, 1 item out",
      assembler: "1 item out, 2 item in",
      foundry: "1 item out, 2 item in",
      mixer: "1 fluid out, 1 item out, 2 fluid in, 2 item in",
      manufacturer: "1 item out, 4 item in",
      refinery: "1 fluid in, 1 fluid out, 1 item in, 1 item out",
    });
  });

  it("places anchors at cell-face centres, 0.5 m up (#216)", () => {
    const anchors = (id: BuildingId, height?: number) =>
      BUILDING_SHAPES[id].ports.map((port) =>
        portAnchor(BUILDING_SHAPES[id], port, height),
      );
    expect(anchors("furnace")).toEqual([
      [-0.5, 0.5, -1],
      [0.5, 0.5, -1],
      [-0.5, 0.5, 1],
    ]);
    expect(anchors("mixer")).toEqual([
      [-1, 0.5, -1.5],
      [1, 0.5, -1.5],
      [-1.5, 0.5, -1],
      [1.5, 0.5, -1],
      [-1, 0.5, 1.5],
      [1, 0.5, 1.5],
    ]);
    expect(anchors("manufacturer").map(([x]) => x)).toEqual([
      -1.5, -0.5, 0.5, 1.5, -0.5,
    ]);
    expect(anchors("resonanceReactor")).toEqual([
      [-0.5, 0.5, -4],
      [0.5, 0.5, -4],
    ]);
    // a vertical belt 4 m tall leaves on its top row
    expect(anchors("verticalBelt", 4)).toEqual([
      [0, 0.5, -0.5],
      [0, 3.5, 0.5],
    ]);
  });

  it("puts wire anchors on top of the box (#220)", () => {
    expect(wireAnchors(BUILDING_SHAPES.constructor)).toEqual([[0, 2, 0]]);
    expect(wireAnchors(BUILDING_SHAPES.woodenPole)).toEqual([[0, 6, 0]]);
    expect(wireAnchors(BUILDING_SHAPES.powerSwitch)).toEqual([
      [-0.25, 2, 0],
      [0.25, 2, 0],
    ]);
    expect(wireAnchors(BUILDING_SHAPES.furnace)).toEqual([]);
  });
});
