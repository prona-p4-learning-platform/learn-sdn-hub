// The shared palette of the team's models (#222): palette.png, 256 x 256
// pixels in 16 x 16 swatches. Every face's UVs lie on the centre of its
// swatch, so a model needs no texture: its vertices take the swatch's
// colour once, when it is loaded, and are laid out as the placeholders'
// (placeholders.ts). Row 14 is tinted with the instance's colour, row 15
// glows; models with vertex colours instead of UVs have plain surfaces.

import { SURFACE } from "../placeholders";
import type { GlbPart } from "./glb";

const SWATCHES = 16; // per row and column
const TINTED_ROW = 14; // from the top of the image
const GLOWING_ROW = 15;

// as ImageData has it: RGBA, row by row from the top
export interface Palette {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

function swatchAt(uv: number): number {
  return Math.min(SWATCHES - 1, Math.max(0, Math.floor(uv * SWATCHES)));
}

// glTF's vertex colours are linear, the renderer's are as displayed
function displayed(linear: number): number {
  return linear <= 0.003_130_8
    ? linear * 12.92
    : 1.055 * linear ** (1 / 2.4) - 0.055;
}

// the vertices of a model, its moving parts at rest
export function bakeModel(
  parts: readonly GlbPart[],
  palette: Palette | null,
): Float32Array {
  const out: number[] = [];
  for (const { name, positions, normals, uvs, colours } of parts) {
    if (colours === null && (uvs === null || palette === null)) {
      throw new Error(
        uvs === null
          ? `${name} has neither palette UVs nor vertex colours`
          : `${name} needs the palette`,
      );
    }
    for (let v = 0; v < positions.length / 3; v++) {
      out.push(...positions.subarray(v * 3, v * 3 + 3));
      out.push(...normals.subarray(v * 3, v * 3 + 3));
      if (uvs !== null && palette !== null) {
        const col = swatchAt(uvs[v * 2]);
        const row = swatchAt(uvs[v * 2 + 1]);
        const x = Math.floor(((col + 0.5) * palette.width) / SWATCHES);
        const y = Math.floor(((row + 0.5) * palette.height) / SWATCHES);
        const at = (y * palette.width + x) * 4;
        for (let c = 0; c < 3; c++) out.push(palette.data[at + c] / 255);
        out.push(
          row === TINTED_ROW
            ? SURFACE.tinted
            : row === GLOWING_ROW
              ? SURFACE.glowing
              : SURFACE.plain,
        );
      } else if (colours !== null) {
        for (let c = 0; c < 3; c++) out.push(displayed(colours[v * 3 + c]));
        out.push(SURFACE.plain);
      }
    }
  }
  return Float32Array.from(out);
}
