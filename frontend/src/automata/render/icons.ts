// The icons of items and buildings (#111, #224; Stage 3 Task 10): PNG files
// in ../assets/icons, named by their id, and until the team's exist pictures
// of the models, drawn here in software with one fixed camera and light, so
// an icon always looks like what it stands for. 128 x 128 pixels with a
// transparent background. Each is drawn once, when it is first shown.

import {
  BUILDING_SHAPES,
  type BuildingId,
  type ItemId,
  isItemId,
  isRunKind,
} from "@learn-sdn-hub/automata-core";

import { entityModel, itemModel } from "./entityModels";
import {
  Builder,
  PLACEHOLDER_FLOATS,
  SURFACE,
  type Vec3,
} from "./placeholders";

export type IconId = ItemId | BuildingId;

export const ICON_PIXELS = 128;
const SAMPLES = 2; // per pixel and axis, for smooth edges
const MARGIN = 0.05; // of the picture, left free on each side

const ICON_FILES = import.meta.glob<string>("../assets/icons/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});

// the camera looks at the front, from the right and from above
const YAW = -0.6;
const PITCH = 0.55;
const LIGHT: Vec3 = [0.36, 0.8, 0.48]; // unit, in model space
// what rises towards its front shows its steps from behind
const FROM_BEHIND: readonly IconId[] = ["ramp", "stairs"];
const LEAVES: Vec3 = [0.35, 0.6, 0.25]; // what is tinted, the sapling's tree

// a model as RGBA pixels, row by row from the top
export function drawIcon(
  model: Float32Array,
  pixels = ICON_PIXELS,
): Uint8ClampedArray {
  const size = pixels * SAMPLES;
  const [sy, cy] = [Math.sin(YAW), Math.cos(YAW)];
  const [sp, cp] = [Math.sin(PITCH), Math.cos(PITCH)];
  // right, up and towards the viewer
  const seen = (x: number, y: number, z: number): Vec3 => {
    const right = x * cy + z * sy;
    const near = z * cy - x * sy;
    return [right, y * cp - near * sp, near * cp + y * sp];
  };
  const count = model.length / PLACEHOLDER_FLOATS;
  const points: Vec3[] = [];
  const low = [Infinity, Infinity];
  const high = [-Infinity, -Infinity];
  for (let v = 0; v < count; v++) {
    const at = v * PLACEHOLDER_FLOATS;
    const p = seen(model[at], model[at + 1], model[at + 2]);
    points.push(p);
    for (const axis of [0, 1]) {
      low[axis] = Math.min(low[axis], p[axis]);
      high[axis] = Math.max(high[axis], p[axis]);
    }
  }
  const extent = Math.max(high[0] - low[0], high[1] - low[1], 1e-6);
  const scale = (size * (1 - 2 * MARGIN)) / extent;
  const [mx, my] = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2];

  const depth = new Float32Array(size * size).fill(-Infinity);
  const colours = new Float32Array(size * size * 3);
  for (let v = 0; v + 2 < count; v += 3) {
    const [a, b, c] = [points[v], points[v + 1], points[v + 2]].map(
      ([x, y, z]): Vec3 => [
        size / 2 + (x - mx) * scale,
        size / 2 - (y - my) * scale,
        z,
      ],
    );
    // counter-clockwise faces the viewer; y grows downwards here
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (area >= 0) continue;
    const at = v * PLACEHOLDER_FLOATS;
    const facing =
      model[at + 3] * LIGHT[0] +
      model[at + 4] * LIGHT[1] +
      model[at + 5] * LIGHT[2];
    const surface = model[at + 9];
    const light =
      surface === SURFACE.glowing ? 1 : 0.55 + 0.55 * Math.max(facing, 0);
    const colour = [0, 1, 2].map(
      (i) =>
        model[at + 6 + i] *
        light *
        (surface === SURFACE.tinted ? LEAVES[i] : 1),
    );
    const from = (axis: 0 | 1) =>
      Math.max(0, Math.floor(Math.min(a[axis], b[axis], c[axis])));
    const to = (axis: 0 | 1) =>
      Math.min(size - 1, Math.ceil(Math.max(a[axis], b[axis], c[axis])));
    for (let y = from(1); y <= to(1); y++) {
      for (let x = from(0); x <= to(0); x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const wa =
          ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
        const wb =
          ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
        const wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        const z = wa * a[2] + wb * b[2] + wc * c[2];
        const pixel = y * size + x;
        if (z <= depth[pixel]) continue;
        depth[pixel] = z;
        colours.set(colour, pixel * 3);
      }
    }
  }

  const out = new Uint8ClampedArray(pixels * pixels * 4);
  for (let y = 0; y < pixels; y++) {
    for (let x = 0; x < pixels; x++) {
      const sum = [0, 0, 0];
      let hits = 0;
      for (let s = 0; s < SAMPLES * SAMPLES; s++) {
        const row = y * SAMPLES + Math.floor(s / SAMPLES);
        const pixel = row * size + x * SAMPLES + (s % SAMPLES);
        if (depth[pixel] === -Infinity) continue;
        hits++;
        for (let c = 0; c < 3; c++) sum[c] += colours[pixel * 3 + c];
      }
      if (hits === 0) continue;
      const at = (y * pixels + x) * 4;
      for (let c = 0; c < 3; c++) out[at + c] = (sum[c] / hits) * 255;
      out[at + 3] = (hits / (SAMPLES * SAMPLES)) * 255;
    }
  }
  return out;
}

// what an icon shows: pieces of adjustable height 2 m tall, a belt 2 m long
export function iconModel(id: IconId): Float32Array {
  if (isItemId(id)) return itemModel(id);
  const { heights, size } = BUILDING_SHAPES[id];
  const model = entityModel(
    id,
    heights === null ? size[2] : 2,
    isRunKind(id) ? { length: 2, rise: 0 } : {},
  );
  return FROM_BEHIND.includes(id)
    ? new Builder().add(model, { turn: [0, Math.PI, 0] }).build()
    : model;
}

const drawn = new Map<IconId, string | null>();

// an address for <img>, or null where nothing can be drawn (tests)
export function iconUrl(id: IconId): string | null {
  const file = ICON_FILES[`../assets/icons/${id}.png`];
  if (file !== undefined) return file;
  let url = drawn.get(id);
  if (url === undefined) {
    url = picture(id);
    drawn.set(id, url);
  }
  return url;
}

function picture(id: IconId): string | null {
  if (typeof ImageData === "undefined") return null; // jsdom
  const canvas = document.createElement("canvas");
  canvas.width = ICON_PIXELS;
  canvas.height = ICON_PIXELS;
  const context = canvas.getContext("2d");
  if (context === null) return null;
  const image = context.createImageData(ICON_PIXELS, ICON_PIXELS);
  image.data.set(drawIcon(iconModel(id)));
  context.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}
