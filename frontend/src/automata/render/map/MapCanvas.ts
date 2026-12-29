// Drawing the map and the minimap on a 2D canvas (Stage 2 Task 7a): the
// terrain tiles from the terrain workers, the fog over every cell the
// player has not explored, their markers and death crates, their team's
// pings (Stage 3 Task 9), and an arrow where they stand.
// North is up. The map overlay and the minimap share this; only their
// view (centre and zoom) differs.

import {
  CELL_METRES,
  type ExploredArea,
  type MapCrate,
  type MapMarker,
  TILE_CELLS,
} from "@learn-sdn-hub/automata-core";

import type { TerrainWorkerPool } from "../../workers/TerrainWorkerPool";
import type { MapPose } from "../../world/mapState";
import type { ShownPing } from "../../world/pings";
import {
  MAP_SCALES,
  MAP_TILE_PIXELS,
  type MapScale,
  mapTileKey,
  scaleFor,
  tileMetres,
} from "./mapTiles";

// a map tile's image, if it is ready; asks for it otherwise
export interface TileSource {
  tile(scale: MapScale, tx: number, tz: number): CanvasImageSource | null;
  // the image if it is ready, without asking for it
  cached(scale: MapScale, tx: number, tz: number): CanvasImageSource | null;
}

const MAX_TILES = 96; // cached images, about 25 MB
// after every chunk, objects and ruins the view needs (ChunkManager's
// priorities are metres)
const TILE_PRIORITY = 1_000_000;

// tile images rendered by the terrain workers, least recently used first
export class MapTiles implements TileSource {
  private readonly images = new Map<string, ImageBitmap>();
  private readonly pending = new Set<string>();
  private destroyed = false;

  constructor(private readonly pool: TerrainWorkerPool) {}

  tile(scale: MapScale, tx: number, tz: number): ImageBitmap | null {
    const key = mapTileKey(scale, tx, tz);
    const image = this.images.get(key);
    if (image) {
      this.images.delete(key); // most recently used last
      this.images.set(key, image);
      return image;
    }
    if (!this.pending.has(key)) this.load(key, scale, tx, tz);
    return null;
  }

  cached(scale: MapScale, tx: number, tz: number): ImageBitmap | null {
    return this.images.get(mapTileKey(scale, tx, tz)) ?? null;
  }

  destroy(): void {
    this.destroyed = true;
    for (const image of this.images.values()) image.close();
    this.images.clear();
    this.pool.retain((key) => !key.startsWith("map:"));
  }

  private load(key: string, scale: MapScale, tx: number, tz: number): void {
    this.pending.add(key);
    void this.pool
      .request(key, { op: "mapTile", tx, tz, scale }, TILE_PRIORITY)
      .then(async (result) => {
        if (result?.op !== "mapTile" || this.destroyed) return;
        const { pixels } = result.tile;
        const image = await createImageBitmap(
          new ImageData(
            new Uint8ClampedArray(pixels.buffer),
            MAP_TILE_PIXELS,
            MAP_TILE_PIXELS,
          ),
        );
        if (this.destroyed) {
          image.close();
          return;
        }
        this.images.set(key, image);
        while (this.images.size > MAX_TILES) {
          const [oldest, old] = this.images.entries().next().value as [
            string,
            ImageBitmap,
          ];
          old.close();
          this.images.delete(oldest);
        }
      })
      .catch((err: unknown) => {
        console.error("[automata] map tile failed:", err);
      })
      .finally(() => this.pending.delete(key));
  }
}

export interface MapView {
  width: number; // CSS pixels
  height: number;
  centreX: number; // metres
  centreZ: number;
  metresPerPixel: number;
}

export interface MapContent {
  tiles: TileSource | null;
  explored: ExploredArea;
  exploredVersion: number;
  markers: readonly MapMarker[];
  crates: readonly MapCrate[];
  crateLabel: string;
  pings: readonly ShownPing[];
  ownPing: string; // the label of the player's own
  pose: MapPose;
}

const UNEXPLORED = "#20252b";
const BACKGROUND = "#30363d"; // explored, while its tile loads
const PLAYER = "#ffffff";
const MARKER = "#e0453a";
const DEATH_CRATE = "#f2a33a";
const CRATE_HALF = 6; // pixels
const PING = "#4fc3f7";
const PING_RADIUS = 9;
const UNITS = 256; // marker positions are 1/256 m

// world metres to canvas pixels
export function toScreen(
  view: MapView,
  x: number,
  z: number,
): { sx: number; sy: number } {
  return {
    sx: (x - view.centreX) / view.metresPerPixel + view.width / 2,
    sy: (z - view.centreZ) / view.metresPerPixel + view.height / 2,
  };
}

export function toWorld(
  view: MapView,
  sx: number,
  sy: number,
): { x: number; z: number } {
  return {
    x: view.centreX + (sx - view.width / 2) * view.metresPerPixel,
    z: view.centreZ + (sy - view.height / 2) * view.metresPerPixel,
  };
}

// the marker under a canvas point, within a few pixels
export function markerAt(
  view: MapView,
  markers: readonly MapMarker[],
  sx: number,
  sy: number,
  radius = 10,
): MapMarker | null {
  let best: MapMarker | null = null;
  let bestDistance = radius;
  for (const marker of markers) {
    const at = toScreen(view, marker.x / UNITS, marker.z / UNITS);
    const distance = Math.hypot(at.sx - sx, at.sy - sy);
    if (distance <= bestDistance) {
      best = marker;
      bestDistance = distance;
    }
  }
  return best;
}

// fog masks per explored tile: one pixel per cell, opaque where unexplored
class FogMasks {
  private readonly masks = new Map<string, HTMLCanvasElement>();
  private version = -1;

  mask(
    explored: ExploredArea,
    version: number,
    tx: number,
    tz: number,
  ): HTMLCanvasElement | null {
    if (version !== this.version) {
      this.masks.clear();
      this.version = version;
    }
    const key = `${tx},${tz}`;
    const cached = this.masks.get(key);
    if (cached) return cached;

    const canvas = document.createElement("canvas");
    canvas.width = TILE_CELLS;
    canvas.height = TILE_CELLS;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const image = ctx.createImageData(TILE_CELLS, TILE_CELLS);
    const [r, g, b] = [0x20, 0x25, 0x2b];
    for (let j = 0; j < TILE_CELLS; j++) {
      for (let i = 0; i < TILE_CELLS; i++) {
        const at = (j * TILE_CELLS + i) * 4;
        const seen = explored.isExplored(
          tx * TILE_CELLS + i,
          tz * TILE_CELLS + j,
        );
        image.data[at] = r;
        image.data[at + 1] = g;
        image.data[at + 2] = b;
        image.data[at + 3] = seen ? 0 : 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    this.masks.set(key, canvas);
    return canvas;
  }
}

// one per canvas, so its fog masks are cached between frames
export class MapPainter {
  private readonly fog = new FogMasks();

  draw(
    ctx: CanvasRenderingContext2D,
    view: MapView,
    content: MapContent,
  ): void {
    const { width, height, metresPerPixel: mpp } = view;
    ctx.save();
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;

    const west = view.centreX - (width / 2) * mpp;
    const north = view.centreZ - (height / 2) * mpp;
    const east = west + width * mpp;
    const south = north + height * mpp;

    // terrain tiles; a missing tile shows a coarser one if it is cached
    if (content.tiles) {
      const scale = scaleFor(mpp);
      const side = tileMetres(scale);
      for (let tz = Math.floor(north / side); tz * side < south; tz++) {
        for (let tx = Math.floor(west / side); tx * side < east; tx++) {
          const { sx, sy } = toScreen(view, tx * side, tz * side);
          const size = side / mpp;
          const image = content.tiles.tile(scale, tx, tz);
          if (image) {
            ctx.drawImage(image, sx, sy, size, size);
          } else {
            this.coarser(
              ctx,
              view,
              content.tiles,
              scale,
              tx * side,
              tz * side,
              side,
            );
          }
        }
      }
    }

    // fog, per tile of explored cells
    const fogSide = TILE_CELLS * CELL_METRES;
    ctx.fillStyle = UNEXPLORED;
    for (let tz = Math.floor(north / fogSide); tz * fogSide < south; tz++) {
      for (let tx = Math.floor(west / fogSide); tx * fogSide < east; tx++) {
        const { sx, sy } = toScreen(view, tx * fogSide, tz * fogSide);
        const size = fogSide / mpp;
        // +1: no seams between neighbouring tiles
        const mask = this.fog.mask(
          content.explored,
          content.exploredVersion,
          tx,
          tz,
        );
        if (mask) ctx.drawImage(mask, sx, sy, size + 1, size + 1);
        else ctx.fillRect(sx, sy, size + 1, size + 1);
      }
    }

    ctx.font = "12px sans-serif";
    ctx.textAlign = "center";
    const label = (text: string, sx: number, sy: number) => {
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
      ctx.strokeText(text, sx, sy);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, sx, sy);
    };
    const visible = (sx: number, sy: number) =>
      sx >= -50 && sy >= -50 && sx <= width + 50 && sy <= height + 50;

    // death crates: a crossed square, where markers are round (#146)
    for (const crate of content.crates) {
      const { sx, sy } = toScreen(view, crate.x / UNITS, crate.z / UNITS);
      if (!visible(sx, sy)) continue;
      const [x0, y0, size] = [sx - CRATE_HALF, sy - CRATE_HALF, 2 * CRATE_HALF];
      ctx.fillStyle = DEATH_CRATE;
      ctx.fillRect(x0, y0, size, size);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#000000";
      ctx.beginPath();
      ctx.rect(x0, y0, size, size);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + size, y0 + size);
      ctx.moveTo(x0 + size, y0);
      ctx.lineTo(x0, y0 + size);
      ctx.stroke();
      label(content.crateLabel, sx, sy - CRATE_HALF - 4);
    }

    // markers
    for (const marker of content.markers) {
      const { sx, sy } = toScreen(view, marker.x / UNITS, marker.z / UNITS);
      if (!visible(sx, sy)) continue;
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, 2 * Math.PI);
      ctx.fillStyle = MARKER;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      if (marker.label !== "") label(marker.label, sx, sy - 9);
    }

    // pings: a ring around a dot (#252)
    for (const ping of content.pings) {
      const { sx, sy } = toScreen(view, ping.x, ping.z);
      if (!visible(sx, sy)) continue;
      ctx.fillStyle = PING;
      ctx.beginPath();
      ctx.arc(sx, sy, 3, 0, 2 * Math.PI);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = PING;
      ctx.beginPath();
      ctx.arc(sx, sy, PING_RADIUS, 0, 2 * Math.PI);
      ctx.stroke();
      label(ping.name ?? content.ownPing, sx, sy - PING_RADIUS - 4);
    }

    // the player: an arrow pointing where they look
    const { sx, sy } = toScreen(view, content.pose.x, content.pose.z);
    ctx.translate(sx, sy);
    ctx.rotate(content.pose.yaw);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fillStyle = PLAYER;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#000000";
    ctx.stroke();
    ctx.restore();
  }

  // the part of a coarser cached tile that covers a missing one
  private coarser(
    ctx: CanvasRenderingContext2D,
    view: MapView,
    tiles: TileSource,
    scale: MapScale,
    x: number,
    z: number,
    side: number,
  ): void {
    for (const coarse of MAP_SCALES) {
      if (coarse <= scale) continue;
      const coarseSide = tileMetres(coarse);
      const ctx0 = Math.floor(x / coarseSide);
      const ctz0 = Math.floor(z / coarseSide);
      // only a cached one: do not ask for more tiles
      const image = tiles.cached(coarse, ctx0, ctz0);
      if (!image) continue;
      const px = (x - ctx0 * coarseSide) / coarse;
      const pz = (z - ctz0 * coarseSide) / coarse;
      const { sx, sy } = toScreen(view, x, z);
      const size = side / view.metresPerPixel;
      ctx.drawImage(
        image,
        px,
        pz,
        side / coarse,
        side / coarse,
        sx,
        sy,
        size,
        size,
      );
      return;
    }
  }
}
