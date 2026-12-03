# Automata Stage 2 — World, Movement and Map Implementation Plan

> **Refine before execution (#176):** this plan is at task level. At the start of the stage, expand each task into steps (failing test → implementation → gates → commit) as in Stage 1, against the code as it exists then.

**Goal:** Players walk, sprint, jump, wade and swim through a deterministic world generated from its stored settings and seed: five biomes, sea and lakes, caves with entrances, deposits, trees, stones, branches, rock and wall formations, and ruins. Hazard zones exist as data. The server checks movement against the same terrain. Day and night run, and the map and minimap show the explored area. Nothing can be harvested or built yet.

**Spec:** sections 9, 10, 11 (movement), 21.
**Decisions covered:** #14, #15, #19, #38, #40, #69–#71, #91, #95, #96, #100, #102, #104 (terrain part), #105 (walking, sprinting), #106, #132, #138 (first settings), #143 (zones as data), #157, #158, #168; review B5 (golden vectors per version), B7, determinism lint.
**Depends on:** Stage 1 merged.
**Target:** 2027-01-17.

## Global constraints

- Everything the server checks uses integer and fixed-point math (lint rule from Stage 1); floats only in client rendering.
- Terrain, biomes, deposits, objects and ruins are never stored or sent; only the world settings, seed and `generatorVersion` are.
- Workers exchange transferable `ArrayBuffer`s; no `SharedArrayBuffer`.
- Generation numbers (deposit density, purity, spawn distances, vault counts) come from catalogue sections 2 and 10.

## Review focus

- **Determinism:** golden vectors for noise, density, biome map, deposits, objects and ruins, committed per `generatorVersion`; changing them is a deliberate version bump (B5).
- **Guarantees:** a test over sampled seeds and every combination of world size and biome size checks every biome present and within the distance bound (#71, #96), cave entrances (#69), spawn guarantees (#158), vault counts and zone placement (#157), spawn on land (#132).
- **Server/client agreement:** a dev-build self-test in the terrain worker compares golden values at startup.
- **Performance:** ≤ 5 ms per chunk in a worker; 60 fps on an integrated GPU at the default view distance; numbers in the review comment.

---

### Task 1: Fixed-point math and noise (core)

`automata/core/src/math/{fixed.ts,hash.ts}`, `src/terrain/noise.ts`. Q16.16 helpers, `Math.imul` lattice hashing, 2D/3D gradient noise with fixed-point interpolation, fractal sums, inputs up to ±32 768 m (#91). Tests: golden vectors, bounds, no `NaN`, repeatability.

### Task 2: Biomes and terrain (core)

`src/terrain/{biomes.ts,density.ts,sea.ts,caves.ts,spawn.ts}`.

- Biome map from seed and biome size; five biomes with relief, colours and densities (#38); every biome present and within the bound (#71, #96).
- `density(x, y, z)`: surface by biome relief and the relief setting; sea level 0, terrain lowered towards the radius (#132, #168); caves as tunnels and chambers, every system with a walkable entrance that a belt or pipe can follow (#69); bedrock and ceiling.
- `surfaceHeight`, `findGround`, `isWater`, `hazardZone(x, y, z)` (#143), `spawnPoint` (grassland or forest, on land).
- Tests: golden vectors; the guarantee test of the review focus.

### Task 3: Chunks and meshing (core)

`src/terrain/{chunk.ts,surfaceNets.ts}`: 32³ chunks (+1 border), surface nets, normals from the gradient, per-vertex biome and depth attributes. Tests: closed sphere, no cracks between neighbours, empty and full chunks, unit normals.

### Task 4: Generation of deposits, objects and ruins (core)

`src/gen/{deposits.ts,objects.ts,ruins.ts,regions.ts}`.

- Deposits per 64 × 64 m region: Poisson disc, kinds by biome and depth, purity distribution, density setting (catalogue section 2); flat footprint; ids `dep:<rx>:<rz>:<i>`; spawn guarantees (#158).
- Objects: trees, loose stones, branches, rock formations, wall formations in caves, by biome and the surface-resources setting (#14, #19, #70); stable ids so harvested state can be stored in Stage 3.
- Ruins: wrecks, vaults (≥ 3 per biome within the bound, desert and tundra vaults inside their zones, #157), ancient seals; footprints kept clear of deposits.
- Tests: determinism, minimum distances, guarantees.

### Task 5: Client terrain streaming and rendering

`frontend/src/automata/workers/terrainWorker.ts`, `render/{ChunkManager.ts,layers/TerrainLayer.ts,layers/WaterLayer.ts,layers/ObjectLayer.ts,layers/RuinLayer.ts,layers/SkyLayer.ts}`, shaders.

- Worker pool `min(4, hardwareConcurrency − 1)`; chunk selection rule: the surface band within the view distance plus every chunk within a smaller radius around the player in all directions (B7); priority by distance; unload far chunks.
- Camera-relative positions (#91); triplanar terrain colour by biome, slope and depth; water surface; instanced trees (leaf colour by biome), stones, branches, formations, deposits, ruins (placeholders built in code, #111).
- Sky, sun and ambient light from the shared 30-minute cycle computed from world time (#100, #102); nights bright enough to read status; caves dark with the player's light.
- Dev self-test of golden values in the worker.

### Task 6: Movement, swimming and the server check

`automata/core/src/physics/capsule.ts`, `frontend/src/automata/input/FirstPersonControls.ts`, `automata/server/src/world/{MovementCheck.ts,DensityCache.ts}`, protocol (`PositionCorrection`, protocol version 2).

- Capsule against the density field; walking 5 m/s, sprinting 8 m/s, jump, step-up; wading and slow swimming at the surface (#105, #132); client prediction with `Move{seq}`.
- Server: spawn at `spawnPoint`; accepts moves within speed and penetration tolerance, otherwise `PositionCorrection`; LRU density cache (B7); swimmers stopped a set distance beyond the radius; fall heights recorded for Stage 3's health (#143).
- Tests: cannot pass through solid, walks gentle slopes, swims at the surface, server rejects teleport-sized moves.

### Task 7: Map, minimap and settings

`frontend/src/automata/ui/{MapOverlay.tsx,Minimap.tsx,SettingsDialog.tsx}`, `render/map/*`, server: explored-area mask per player in `automata_players` (#106).

- Map (key M) drawn from the biome and height functions, explored area only, water shaded, the player's own markers; minimap top right, north up, can be hidden. Later stages add buildings, team members, the engine, ruins, scanner hits and beacons.
- Settings (#138): key bindings, mouse sensitivity, field of view, view distance, graphics quality (per device), always day, minimap on/off; synced settings in `automata_profiles`.

### Task 8: Verification

- All gates; performance numbers in the review comment.
- Two users: identical terrain, deposits, objects and ruins at the same coordinates; walking into a cave through its entrance; swimming in a lake; the same time of day; corrections rare in normal play.

## Acceptance criteria

- Golden vectors and guarantee tests green for every size combination.
- Two clients and the server agree on the world (visual check and dev self-test).
- Budgets met or the gap documented with a plan.
