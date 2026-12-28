// Footprints, ports and wire anchors of every building (#215-#220, #226,
// catalogue section 12): the shapes the grid places (Stage 3 Task 5) and
// the team's models are built around (automata/assets/README.md). Stage 4
// Task 1 adds the rest of the catalogue around them (#131); ids may change
// with it.
//
// Model space (#51): 1 unit = 1 m = 1 grid cell, +Y up, the front faces +Z,
// the origin is the bottom centre of the footprint. Sizes are in cells:
// width along X (across the front), depth along Z (the direction of flow),
// height along Y (#215).

// +z is the front (outputs), -z the back (inputs, #217)
export type Face = "+z" | "-z" | "+x" | "-x";

// fluid ports carry liquids and gases alike, as pipes do
export type PortKind = "item" | "fluid";

// "both": tanks and vertical pipes only join pipe networks
export type PortFlow = "in" | "out" | "both";

export interface PortSpec {
  readonly face: Face;
  // the cell along the face: from -X on the front and back, from -Z on the
  // sides
  readonly cell: number;
  // the cell row from 0 at the bottom; negative rows count from the top
  // (-1: the top row), for pieces of adjustable height
  readonly row: number;
  readonly kind: PortKind;
  readonly flow: PortFlow;
  // takes fuel (furnace, burner extractor, generators)
  readonly fuel: boolean;
}

export interface BuildingShape {
  // cells: width (X), depth (Z), height (Y); for pieces of adjustable
  // height the smallest one
  readonly size: readonly [width: number, depth: number, height: number];
  // adjustable height in cells: supports (#60), vertical belts and pipes
  readonly heights: readonly [min: number, max: number] | null;
  readonly ports: readonly PortSpec[];
  // wire anchors at the top of the box: none, one at the centre (#220), or
  // two for a switch, one per grid
  readonly wires: 0 | 1 | 2;
  // carries a belt or pipe run through the centre of its top cell (#216)
  readonly carriesRun: boolean;
}

// Profiles in metres (#216, #219). A port's anchor lies PORT_HEIGHT above
// the bottom of its row; a belt's top surface or a pipe's axis passes
// through it. Belts, pipes and item models stay within these sizes.
export const PORT_HEIGHT = 0.5;
export const BELT_WIDTH = 0.8;
export const PIPE_DIAMETER = 0.6;
export const ITEM_SIZE = 0.4;
// port collars (#218) live in this much of the port cell, inside the
// footprint; building models keep that space free
export const COLLAR_DEPTH = 0.25;

// order of the catalogue's sections 5, 2, 6, 7 and 8
export const BUILDING_IDS = [
  // production machines (catalogue section 5)
  "furnace",
  "electricSmelter",
  "constructor",
  "assembler",
  "foundry",
  "mixer",
  "manufacturer",
  "refinery",
  // extractors and pumps (section 2)
  "burnerExtractor",
  "extractorMk2",
  "extractorMk3",
  "extractorMk4",
  "extractorMk5",
  "waterPump",
  "oilPump",
  "gasExtractor",
  "treeFarm",
  // logistics and storage (section 6)
  "woodenSupport",
  "verticalBelt",
  "verticalPipe",
  "splitter",
  "merger",
  "itemSink",
  "fluidVent",
  "tank",
  "compressor",
  "pressureTank",
  "woodenChest",
  "storageContainer",
  "steelContainer",
  // power (section 7)
  "woodenPole",
  "steelPole",
  "powerTower",
  "superconductingTower",
  "powerSwitch",
  "prioritySwitch",
  "coalGenerator",
  "geothermalGenerator",
  "battery",
  "fuelGenerator",
  "gasTurbine",
  "resonanceReactor",
  "teleportBeacon",
  // building pieces (section 8)
  "workbench",
  "engineLink",
  "foundation",
  "ramp",
  "wall",
  "roof",
  "stairs",
  "railing",
  "lantern",
  "window",
  // not in the catalogue: what a removal leaves when its refund does not
  // fit (#89, #94); never placed by players, emptied with E (Stage 3
  // Task 4). Appended, so the other indices on the wire stay.
  "dismantleCrate",
  // runs (#167): no building of their own, but entities on the wire; their
  // cells come from their configuration (grid/runs.ts)
  "beltT1",
  // Stage 3 Task 6: a ground pile of dropped items (#140), and a sapling
  // and the tree it grows into (#41); neither is placed from the build menu
  "groundPile",
  "plantedTree",
  // Task 8: what a player who died had beyond the hotbar (#146)
  "deathCrate",
] as const;

export type BuildingId = (typeof BUILDING_IDS)[number];

const IDS: readonly string[] = BUILDING_IDS;

// a string from outside (the wire, a file) checked before it indexes
// BUILDING_SHAPES, so "constructor" never reaches Object.prototype's
export function isBuildingId(value: string): value is BuildingId {
  return IDS.includes(value);
}

function port(
  kind: PortKind,
  flow: PortFlow,
  face: Face,
  cell: number,
  row = 0,
  fuel = false,
): PortSpec {
  return { face, cell, row, kind, flow, fuel };
}

const itemIn = (face: Face, cell: number, row = 0) =>
  port("item", "in", face, cell, row);
const itemOut = (face: Face, cell: number, row = 0) =>
  port("item", "out", face, cell, row);
const fuelIn = (face: Face, cell: number) =>
  port("item", "in", face, cell, 0, true);
const fluidIn = (face: Face, cell: number) => port("fluid", "in", face, cell);
const fluidOut = (face: Face, cell: number) => port("fluid", "out", face, cell);
const fluidFuelIn = (face: Face, cell: number) =>
  port("fluid", "in", face, cell, 0, true);
const fluidBoth = (face: Face, cell: number, row = 0) =>
  port("fluid", "both", face, cell, row);

interface ShapeOptions {
  wires?: 0 | 1 | 2;
  heights?: readonly [number, number];
  carriesRun?: boolean;
}

function shape(
  size: readonly [number, number, number],
  ports: readonly PortSpec[] = [],
  options: ShapeOptions = {},
): BuildingShape {
  return {
    size,
    heights: options.heights ?? null,
    ports,
    wires: options.wires ?? 0,
    carriesRun: options.carriesRun ?? false,
  };
}

const powered = { wires: 1 } as const;

// Port cells by #217: on a face of even width, items sit left of the
// centre (x = -0.5) and fluids right of it (x = +0.5); on an odd face one
// port takes the centre and two take -1 and +1.
export const BUILDING_SHAPES: Readonly<Record<BuildingId, BuildingShape>> =
  Object.freeze({
    furnace: shape(
      [2, 2, 2],
      [itemIn("-z", 0), fuelIn("-z", 1), itemOut("+z", 0)],
    ),
    electricSmelter: shape(
      [2, 2, 2],
      [itemIn("-z", 0), itemOut("+z", 0)],
      powered,
    ),
    constructor: shape([2, 2, 2], [itemIn("-z", 0), itemOut("+z", 0)], powered),
    assembler: shape(
      [3, 2, 2],
      [itemIn("-z", 0), itemIn("-z", 2), itemOut("+z", 1)],
      powered,
    ),
    foundry: shape(
      [3, 3, 3],
      [itemIn("-z", 0), itemIn("-z", 2), itemOut("+z", 1)],
      powered,
    ),
    // the fluid inputs take the back cell of each side
    mixer: shape(
      [3, 3, 3],
      [
        itemIn("-z", 0),
        itemIn("-z", 2),
        fluidIn("-x", 0),
        fluidIn("+x", 0),
        itemOut("+z", 0),
        fluidOut("+z", 2),
      ],
      powered,
    ),
    manufacturer: shape(
      [4, 3, 3],
      [
        itemIn("-z", 0),
        itemIn("-z", 1),
        itemIn("-z", 2),
        itemIn("-z", 3),
        itemOut("+z", 1),
      ],
      powered,
    ),
    refinery: shape(
      [4, 4, 5],
      [itemIn("-z", 1), fluidIn("-z", 2), itemOut("+z", 1), fluidOut("+z", 2)],
      powered,
    ),

    burnerExtractor: shape([2, 2, 3], [fuelIn("-z", 0), itemOut("+z", 0)]),
    extractorMk2: shape([3, 3, 4], [itemOut("+z", 1)], powered),
    extractorMk3: shape([3, 3, 4], [itemOut("+z", 1)], powered),
    extractorMk4: shape([3, 3, 4], [itemOut("+z", 1)], powered),
    extractorMk5: shape([3, 3, 4], [itemOut("+z", 1)], powered),
    waterPump: shape([2, 2, 2], [fluidOut("+z", 1)], powered),
    oilPump: shape([3, 3, 4], [fluidOut("+z", 1)], powered),
    gasExtractor: shape([3, 3, 4], [fluidOut("+z", 1)], powered),
    treeFarm: shape([4, 4, 4], [fluidIn("-z", 2), itemOut("+z", 1)], powered),

    woodenSupport: shape([1, 1, 1], [], { heights: [1, 8], carriesRun: true }),
    // in on the bottom row, out on the top row; stacked pieces continue the
    // shaft through their top and bottom (Stage 3 Task 5)
    verticalBelt: shape([1, 1, 1], [itemIn("-z", 0), itemOut("+z", 0, -1)], {
      heights: [1, 16],
    }),
    verticalPipe: shape(
      [1, 1, 1],
      [fluidBoth("-z", 0), fluidBoth("+z", 0, -1)],
      { heights: [1, 16] },
    ),
    splitter: shape(
      [1, 1, 1],
      [itemIn("-z", 0), itemOut("+z", 0), itemOut("-x", 0), itemOut("+x", 0)],
    ),
    merger: shape(
      [1, 1, 1],
      [itemIn("-z", 0), itemIn("-x", 0), itemIn("+x", 0), itemOut("+z", 0)],
    ),
    itemSink: shape([1, 1, 1], [itemIn("-z", 0)]),
    fluidVent: shape([1, 1, 2], [fluidIn("-z", 0)]),
    tank: shape([3, 3, 3], [fluidBoth("-z", 1), fluidBoth("+z", 1)]),
    compressor: shape(
      [2, 2, 2],
      [fluidIn("-z", 1), fluidOut("+z", 1)],
      powered,
    ),
    pressureTank: shape([3, 3, 4], [fluidBoth("-z", 1), fluidBoth("+z", 1)]),
    woodenChest: shape([1, 1, 1], [itemIn("-z", 0), itemOut("+z", 0)]),
    storageContainer: shape([2, 2, 2], [itemIn("-z", 0), itemOut("+z", 0)]),
    steelContainer: shape([3, 2, 2], [itemIn("-z", 1), itemOut("+z", 1)]),

    woodenPole: shape([1, 1, 6], [], powered),
    steelPole: shape([1, 1, 10], [], powered),
    powerTower: shape([2, 2, 20], [], powered),
    superconductingTower: shape([2, 2, 30], [], powered),
    powerSwitch: shape([1, 1, 2], [], { wires: 2 }),
    prioritySwitch: shape([1, 1, 2], [], { wires: 2 }),
    coalGenerator: shape(
      [3, 3, 3],
      [fuelIn("-z", 0), fluidIn("-z", 2)],
      powered,
    ),
    // stands on a geothermal vent
    geothermalGenerator: shape([4, 4, 4], [], powered),
    battery: shape([2, 2, 2], [], powered),
    fuelGenerator: shape([3, 4, 3], [fluidFuelIn("-z", 1)], powered),
    gasTurbine: shape([5, 3, 3], [fluidFuelIn("-z", 2)], powered),
    // resonance cells in, water in
    resonanceReactor: shape(
      [8, 8, 8],
      [port("item", "in", "-z", 3, 0, true), fluidIn("-z", 4)],
      powered,
    ),
    teleportBeacon: shape([2, 2, 3], [], powered),

    workbench: shape([2, 1, 1]),
    // one input on each face (#79), at -0.5 along it
    engineLink: shape(
      [4, 4, 5],
      [itemIn("-z", 1), itemIn("+z", 1), itemIn("-x", 1), itemIn("+x", 1)],
    ),
    foundation: shape([4, 4, 1]),
    ramp: shape([4, 4, 1]),
    wall: shape([4, 1, 4]),
    roof: shape([4, 4, 1]),
    stairs: shape([4, 4, 4]),
    railing: shape([4, 1, 1]),
    lantern: shape([1, 1, 1]),
    window: shape([4, 1, 4]),
    dismantleCrate: shape([1, 1, 1]),
    beltT1: shape([1, 1, 1]), // one metre of it
    groundPile: shape([1, 1, 1]),
    plantedTree: shape([1, 1, 4]), // the trunk's room, from planting on
    deathCrate: shape([1, 1, 1]),
  });

export type ModelPoint = readonly [number, number, number];

// the unit vector pointing out of a face
export function faceNormal(face: Face): ModelPoint {
  switch (face) {
    case "+z":
      return [0, 0, 1];
    case "-z":
      return [0, 0, -1];
    case "+x":
      return [1, 0, 0];
    case "-x":
      return [-1, 0, 0];
  }
}

// the number of cells along a face
export function faceCells(shape: BuildingShape, face: Face): number {
  return face === "+z" || face === "-z" ? shape.size[0] : shape.size[1];
}

// the row a port sits on at a given height
export function portRow(port: PortSpec, height: number): number {
  return port.row < 0 ? height + port.row : port.row;
}

// a port's anchor in model space, in metres: the centre of its cell's
// outer face, PORT_HEIGHT above its row's bottom (#216); every coordinate
// is a multiple of 0.5, exact in floating point
export function portAnchor(
  shape: BuildingShape,
  port: PortSpec,
  height = shape.size[2],
): ModelPoint {
  const [width, depth] = shape.size;
  const y = portRow(port, height) + PORT_HEIGHT;
  const along = (cells: number) => port.cell + 0.5 - cells / 2;
  switch (port.face) {
    case "+z":
      return [along(width), y, depth / 2];
    case "-z":
      return [along(width), y, -depth / 2];
    case "+x":
      return [width / 2, y, along(depth)];
    case "-x":
      return [-width / 2, y, along(depth)];
  }
}

// the wire anchors in model space, in metres, on top of the box (#220)
export function wireAnchors(
  shape: BuildingShape,
  height = shape.size[2],
): ModelPoint[] {
  if (shape.wires === 0) return [];
  if (shape.wires === 1) return [[0, height, 0]];
  return [
    [-0.25, height, 0],
    [0.25, height, 0],
  ];
}
