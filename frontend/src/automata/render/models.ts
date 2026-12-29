// The team's models (#51, #111, #174): GLB files in ../assets/models, named
// by their id (automata/assets/README.md), with one shared palette (#222).
// They are read once, before a world is drawn, and laid out as the
// placeholders built in code, which stand in for every model that does not
// exist yet or cannot be read. Known names: the items and what is held of
// them (<item>_held), buildings of a fixed size, the collars and the
// avatar. Belts and pieces of adjustable height keep their placeholders
// until their parts are loaded one by one (#226).

import { parseGlb } from "./gltf/glb";
import { type Palette, bakeModel } from "./gltf/palette";

const urls = (files: Record<string, string>): Map<string, string> =>
  new Map(
    Object.entries(files).map(([path, url]) => [
      path.replace(/^.*\//, "").replace(/\.\w+$/, ""),
      url,
    ]),
  );

export const MODEL_FILES = urls(
  import.meta.glob<string>("../assets/models/*.glb", {
    eager: true,
    query: "?url",
    import: "default",
  }),
);
const PALETTE_FILES = urls(
  import.meta.glob<string>("../assets/palette.png", {
    eager: true,
    query: "?url",
    import: "default",
  }),
);

const models = new Map<string, Float32Array>();
let loading: Promise<void> | null = null;

// the model of a name, or null while there is none
export function assetModel(name: string): Float32Array | null {
  return models.get(name) ?? null;
}

async function loadPalette(): Promise<Palette | null> {
  const url = PALETTE_FILES.get("palette");
  if (url === undefined) return null;
  const blob = await (await fetch(url)).blob();
  const image = await createImageBitmap(blob, { colorSpaceConversion: "none" });
  const { width, height } = image;
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (context === null) return null;
  context.drawImage(image, 0, 0);
  image.close();
  return context.getImageData(0, 0, width, height);
}

// reads every model; one that fails is left out, so its placeholder stays
export function loadModels(): Promise<void> {
  loading ??= (async () => {
    if (MODEL_FILES.size === 0) return;
    const palette = await loadPalette().catch((error: unknown) => {
      console.warn("[automata] the palette cannot be read:", error);
      return null;
    });
    await Promise.all(
      [...MODEL_FILES].map(async ([name, url]) => {
        try {
          const bytes = await (await fetch(url)).arrayBuffer();
          models.set(name, bakeModel(parseGlb(bytes), palette));
        } catch (error) {
          console.warn(`[automata] the model ${name} cannot be read:`, error);
        }
      }),
    );
  })();
  return loading;
}
