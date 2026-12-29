// The collars at a building's ports (#218): a dark opening in a coloured
// frame at the outer face of each port's cell, drawn by the code at the
// ports core gives (catalog/shapes.ts), so in and out look the same on
// every building. A frame around what goes in has a brow, one around what
// comes out a lip, so colour is not the only sign. A collar's origin is the
// port's anchor and it faces +z, out of the building; it stays within the
// 0.25 m of the port's cell that models leave free. The team's models
// collar_belt_in, collar_belt_out and collar_pipe replace them.

import {
  type BuildingId,
  BUILDING_SHAPES,
  COLLAR_DEPTH,
  type Face,
  type PortSpec,
  portAnchor,
} from "@learn-sdn-hub/automata-core";

import { assetModel } from "./models";
import {
  Builder,
  PLACEHOLDER_FLOATS,
  SURFACE,
  type Vec3,
} from "./placeholders";

// the ports' colours, as the asset brief's blockouts have them
const PORT_IN: Vec3 = [0.15, 0.4, 0.95];
const PORT_OUT: Vec3 = [1, 0.5, 0.05];
const PORT_BOTH: Vec3 = [0.2, 0.75, 0.3];
const PORT_FUEL: Vec3 = [0.9, 0.15, 0.1];
const OPENING: Vec3 = [0.09, 0.09, 0.11];

// yaw, radians, that turns +z to a face's outward normal
const FACE_YAW: Record<Face, number> = {
  "+z": 0,
  "+x": Math.PI / 2,
  "-z": Math.PI,
  "-x": -Math.PI / 2,
};

export type CollarName = "collar_belt_in" | "collar_belt_out" | "collar_pipe";

export const COLLAR_NAMES: readonly CollarName[] = [
  "collar_belt_in",
  "collar_belt_out",
  "collar_pipe",
];

export function portColour({ flow, fuel }: PortSpec): Vec3 {
  if (fuel) return PORT_FUEL;
  if (flow === "both") return PORT_BOTH;
  return flow === "in" ? PORT_IN : PORT_OUT;
}

function collarName({ kind, flow }: PortSpec): CollarName {
  if (kind === "fluid") return "collar_pipe";
  return flow === "in" ? "collar_belt_in" : "collar_belt_out";
}

const OUTER = 0.45; // half the frame's width
const INNER = 0.37;
const FRAME = 0.05; // its depth: neighbours round a corner do not touch
// the brow's and the lip's depth: they stand out in front of the frame,
// which is set back by as much
const PROUD = 0.03;

function collar(port: PortSpec): Builder {
  const colour = portColour(port);
  const back = -FRAME - PROUD;
  const bar = (min: [number, number], max: [number, number], front: number) =>
    builder.box([min[0], min[1], back], [max[0], max[1], front], colour);
  const builder = new Builder();
  builder.box([-INNER, -0.28, -COLLAR_DEPTH], [INNER, 0.42, back], OPENING);
  bar([-OUTER, -0.36], [-INNER, 0.49], -PROUD);
  bar([INNER, -0.36], [OUTER, 0.49], -PROUD);
  bar([-INNER, 0.42], [INNER, 0.49], port.flow === "out" ? -PROUD : 0);
  bar([-INNER, -0.36], [INNER, -0.28], port.flow === "in" ? -PROUD : 0);
  return builder;
}

export function addCollars(
  builder: Builder,
  kind: BuildingId,
  height: number,
): void {
  const shape = BUILDING_SHAPES[kind];
  for (const port of shape.ports) {
    const [x, y, z] = portAnchor(shape, port, height);
    const own = assetModel(collarName(port));
    const model = own === null ? collar(port) : tinted(own, portColour(port));
    builder.add(model, { at: [x, y, z], turn: [0, FACE_YAW[port.face], 0] });
  }
}

// the tinted vertices of a team's collar in its port's colour
function tinted(model: Float32Array, colour: Vec3): Float32Array {
  const out = model.slice();
  for (let i = 0; i < out.length; i += PLACEHOLDER_FLOATS) {
    if (out[i + 9] !== SURFACE.tinted) continue;
    for (let c = 0; c < 3; c++) out[i + 6 + c] *= colour[c];
    out[i + 9] = SURFACE.plain;
  }
  return out;
}
