import {
  DEFAULT_SETTINGS,
  GROUND_COLOURS,
  ONE,
  createTerrain,
} from "@learn-sdn-hub/automata-core";
import { describe, expect, it } from "vitest";

import { TerrainHandler } from "../../../workers/handler";
import {
  MAP_TILE_PIXELS,
  mapTileKey,
  renderMapTile,
  scaleFor,
  tileMetres,
} from "../mapTiles";
import { markerAt, toScreen, toWorld } from "../MapCanvas";

const settings = { seed: 42, ...DEFAULT_SETTINGS };
const terrain = createTerrain(settings, 1);

describe("map tiles (Task 7a)", () => {
  it("covers 256 pixels at 2, 8 or 32 m per pixel", () => {
    expect(tileMetres(2)).toBe(512);
    expect(tileMetres(32)).toBe(8192);
    expect(scaleFor(0.5)).toBe(2);
    expect(scaleFor(4)).toBe(2);
    expect(scaleFor(8)).toBe(8);
    expect(scaleFor(100)).toBe(32);
    expect(mapTileKey(8, -1, 2)).toBe("map:8:-1,2");
  });

  it("is rendered by the terrain worker as transferable RGBA", () => {
    const handler = new TerrainHandler();
    handler.init({
      op: "init",
      settings,
      generatorVersion: 1,
      selfTest: false,
    });
    const { reply, transfer } = handler.handle({
      op: "mapTile",
      tx: 0,
      tz: 0,
      scale: 8,
    });
    expect(reply.op).toBe("mapTile");
    if (reply.op !== "mapTile") return;
    expect(reply.tile.pixels.length).toBe(MAP_TILE_PIXELS ** 2 * 4);
    expect(transfer).toEqual([reply.tile.pixels.buffer]);
  });

  it("is the same each time, opaque, land in biome colours and sea in blue", () => {
    const a = renderMapTile(terrain, -1, -1, 32);
    expect(renderMapTile(terrain, -1, -1, 32)).toEqual(a);

    // the pixel at the spawn (land) and one far out at sea
    const spawnX = Math.floor(terrain.spawn.x / 256);
    const spawnZ = Math.floor(terrain.spawn.z / 256);
    const tile = renderMapTile(
      terrain,
      Math.floor(spawnX / 8192),
      Math.floor(spawnZ / 8192),
      32,
    );
    const px = Math.floor((spawnX - Math.floor(spawnX / 8192) * 8192) / 32);
    const pz = Math.floor((spawnZ - Math.floor(spawnZ / 8192) * 8192) / 32);
    const at = (pz * MAP_TILE_PIXELS + px) * 4;
    expect(tile[at + 3]).toBe(255);
    expect(terrain.heights.heightQ(spawnX, spawnZ) / ONE).toBeGreaterThan(0);
    const biome = GROUND_COLOURS[terrain.biomeAt(spawnX, spawnZ)];
    // shading scales the colour, so the channels keep their order
    expect(Math.sign(tile[at] - tile[at + 2])).toBe(
      Math.sign(biome[0] - biome[2]),
    );

    const far = terrain.radius + 4000; // beyond the coast
    const sea = renderMapTile(terrain, Math.floor(far / 8192), 0, 32);
    const sx = Math.floor((far - Math.floor(far / 8192) * 8192) / 32);
    const s = sx * 4;
    expect(sea[s + 2]).toBeGreaterThan(sea[s]); // blue over red
  });
});

describe("map view maths", () => {
  const view = {
    width: 200,
    height: 100,
    centreX: 50,
    centreZ: -20,
    metresPerPixel: 2,
  };

  it("maps metres to canvas pixels and back, north up", () => {
    expect(toScreen(view, 50, -20)).toEqual({ sx: 100, sy: 50 });
    expect(toScreen(view, 50, -40)).toEqual({ sx: 100, sy: 40 }); // north: up
    expect(toWorld(view, 110, 60)).toEqual({ x: 70, z: 0 });
  });

  it("finds the marker under a point", () => {
    const markers = [
      { id: 1, x: 50 * 256, z: -20 * 256, label: "" },
      { id: 2, x: 60 * 256, z: -20 * 256, label: "" },
    ];
    expect(markerAt(view, markers, 101, 50)?.id).toBe(1);
    expect(markerAt(view, markers, 104, 50)?.id).toBe(2);
    expect(markerAt(view, markers, 150, 90)).toBeNull();
  });
});
