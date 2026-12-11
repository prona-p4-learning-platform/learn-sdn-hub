# Automata Stage 2 — World, Movement and Map Implementation Plan

> **Refined on 2026-12-03 (#176)** against the code after Stage 1 (`3b5e643`): each task is broken into steps (failing test → implementation → gates → commit), as in Stage 1. Numbers marked _starting value_ are proposals. Each one goes into the decision log with the task that implements it, under "Proposed, awaiting confirmation".

**Goal:** Players walk, sprint, crouch, jump, wade and swim through a deterministic world generated from its stored settings and seed. The world has five biomes, sea and lakes, caves with entrances, deposits, trees, stones, branches, rock and wall formations, and ruins. Hazard zones exist as data. The server checks movement against the same terrain and the same colliders. Day and night run, and the map and minimap show the explored area. Players re-enter a world where they left it and can return to the spawn when stuck; platform admins can fly. Nothing can be harvested or built yet.

**Spec:** sections 7 (protocol), 8.4 (`automata_players`, `automata_profiles`), 9, 10, 11 (movement), 21.
**Decisions covered:** #14, #15, #19, #38, #40, #69–#71, #91, #95, #96, #100, #102, #104 (terrain part), #105 (walking, sprinting), #106, #132, #138 (first settings), #143 (zones as data), #157, #158, #168, #203–#213; review B5 (golden vectors per version), B7, determinism lint.
**Depends on:** Stage 1, finished and reviewed (#200).
**Target:** 2027-01-17.

## Global constraints

- Committed on `feature/lax-trauty-automata`, one commit per task, no stage branch (#202). Conventional Commits; English only. No push unless the author says so.
- `automata/core` stays free of Node and DOM APIs (`lib: ["ES2020"]`, `types: []`). Everything the server checks uses integers and Q16.16 fixed point. JS numbers only ever hold integers below 2^53 there, so every `+ - * /` followed by `Math.floor` is exact on every platform. Floats appear only in client rendering data (mesh vertices, normals, colours).
- The determinism lint (`no-restricted-properties`) grows. It now covers `src/math/**` and `src/physics/**` next to `src/terrain/**`, `src/gen/**`, `src/grid/**` and `src/sim/**`, and restricts `Math.sqrt`, `Math.hypot`, `Math.atan2`, `Math.cbrt` and the `**` operator as well. `Math.sqrt` is allowed only in `src/math/fixed.ts`, through a file override in `eslint.config.mjs` with its reason: `isqrt` corrects its result to the exact integer floor. No inline `eslint-disable`.
- Terrain, biomes, deposits, objects and ruins are never stored or sent. Only the world settings, seed and `generatorVersion` are stored and sent (B5).
- **Generator version:** `GENERATOR_VERSION` stays 1. Stage 1 worlds generated nothing, so v1 is the first generator. Its golden vectors live in `automata/core/test/golden/v1/`. They may be regenerated within Stage 2 as tasks add features; from Stage 2's last commit on, any change to them is a deliberate version bump (B5). The generator refuses versions it does not know.
- **Protocol version 2:** introduced in Task 5 and extended until Stage 2's last commit; no world server or frontend outside this branch speaks it.
- Workers exchange transferable `ArrayBuffer`s; no `SharedArrayBuffer`.
- Generation numbers for deposits (density, purity, kinds by biome and depth), spawn distances and ruin counts come from catalogue sections 2 and 10. The rest are starting values (see the note at the top).
- New dependencies only as listed in spec section 24; ask before adding anything else.
- Every UI text goes through the string table (#173); the server sends reason codes, never text (#166).
- Gates at the end of every task, for each workspace it touches, with the output quoted in the stage's review comment (#202). Core and server: `npm test`, `npm run lint`, `npm run type-check`; the server also `npm run test:integration`. Frontend: `npm run lint`, `npm test`, `npm run type-check`, `npm run build`. Backend, if touched: `npm test`, `npm run lint`, `npm run type-check`.
- Browser checks (Tasks 5–8) use the headless Chromium with WebGPU (SwiftShader) driven over CDP, as in Stage 1 Task 9. Run `ss -ltnp` first and use ports 3100–3102. Never stop or touch the author's running stack.

## Review focus

- **Determinism:** golden vectors for noise, heights, biomes, density, caves, chunk meshes, deposits, objects and ruins, committed per `generatorVersion`; changing them is a deliberate version bump (B5).
- **Guarantees by construction, pinned by tests** over sampled seeds and every combination of world size and biome size: every biome present and within 1.5 / 2 / 3 km (#71, #96, #206); deep caves under desert and tundra (#71); every cave system has a walkable entrance on land with room for a belt or pipe (#69, #132); spawn guarantees (#158); ≥ 3 vaults per biome within the bound, desert and tundra vaults in their zones (#157); a seal within 3 km; spawn on land at the clearing's edge (#132, #203).
- **Server/client agreement:** core's capsule and the server's check use the same terrain and colliders (#205). A dev-build self-test in the terrain worker compares golden values at startup.
- **Movement check:** teleports, flying, clipping into terrain or colliders and speed hacks get a `PositionCorrection`; normal play gets none. Only platform admins fly (#212), and the fly flag from anyone else changes nothing.
- **Performance:** ≤ 5 ms per chunk in a worker; 60 fps on an integrated GPU at the default view distance; numbers in the review comment.

---

### Task 1: Fixed-point math, hashing and noise (core)

**Files:**

- Create: `automata/core/src/math/fixed.ts`, with Q16.16 helpers and exact integer operations:
  - `ONE = 65536`, `mulQ(a, b)`, `divQ(a, b)`, `lerpQ(a, b, t)`;
  - `fadeQ(t)`, the quintic 6t⁵ − 15t⁴ + 10t³, rounded down once from the exact value (16-bit limbs keep every product below 2^53), so it is monotone;
  - `floorDiv`, `mod`;
  - `isqrt(n)`, the exact floor for 0 ≤ n < 2^52.
- Create: `automata/core/src/math/hash.ts`: `hash1`, `hash2(seed, x, z)`, `hash3(seed, x, y, z)` (MurmurHash3 x86-32 over the words, Math.imul), `deriveSeed(seed, salt)`, `unitQ(hash)` (Q16 in [0, ONE)), `rangeInt(hash, min, max)`, a seeded `Rng` (mulberry32 on Math.imul) for sequences.
- Create: `automata/core/src/terrain/noise.ts`: `noise2Q(seed, xq, zq)` and `noise3Q(seed, xq, yq, zq)` (gradient noise on Q16.16 lattice coordinates; integer gradients from the hash; fixed-point fade and lerps; output Q16 in [−ONE, ONE]), `latticeQ(units, wavelength)` (integer metres up to ±32 768, #91), `fractal2Q`/`fractal3Q` (octaves, gain by halving).
- Create: `automata/core/src/math/index.ts`, `automata/core/src/terrain/index.ts`; modify `automata/core/src/index.ts`.
- Create: `automata/core/eslint.determinism.cjs`, the lint of the global constraints, included by `automata/core/eslint.config.mjs` (modified). `automata/core/jest.config.cjs` gains the `cjs` extension. `automata/core/test/tsconfig.json` adds Node's types for the tests; `@types/node` comes with jest, and `src` keeps `types: []`.
- Create: `automata/core/test/golden/{golden.ts,README.md}`. `golden.ts` loads `v<N>/*.json` and writes them when the test runs with `AUTOMATA_GOLDEN=write`; a missing file fails, and CI never writes. The README says when a change is a version bump.
- Test: `automata/core/test/math/{fixed,hash}.test.ts`, `automata/core/test/terrain/noise.test.ts`, `automata/core/test/golden/v1/noise.json`, `automata/core/test/lint.test.ts`. The test uses ESLint's API with `eslint.determinism.cjs`, since ESLint cannot load the `.mjs` config inside jest: every restricted call and `**` fails in each deterministic folder and passes in `src/math/fixed.ts` (`Math.sqrt` only). A temporary probe file checked once that the real config flags them too.

- [x] **Step 1:** Failing tests.
  - `mulQ`, `divQ`, `lerpQ` and `isqrt` equal a BigInt reference over 10 000 seeded inputs, including the extremes: ±32 768 m in Q16, perfect squares ± 1, 2^52 − 1. `fadeQ` equals the exact polynomial at all 65 537 inputs. The first version rounded three times and fell by up to 10/65 536 in 9 694 places.
  - Hash sanity: flipping one input bit flips 16 ± 4 output bits on average; buckets are uniform within 5 %.
  - Noise: outputs are integers in [−ONE, ONE], with no `NaN`, over 10^5 samples up to ±32 768 m; zero on lattice points (normalised from −0); repeatable; a different seed gives different values; continuous (a step of 1/16 lattice cell changes the value by less than 3/8).
  - Golden vectors (200 samples per function).
  - The lint fixtures.
- [x] **Step 2:** Implement; write `v1/noise.json` once with `AUTOMATA_GOLDEN=write` and check it in.
- [x] **Step 3:** Gates (core). **Commit** `feat(automata): fixed-point math, hashing and gradient noise`

### Task 2: World plan, biomes and terrain (core)

**Files:**

- Create: `automata/core/src/terrain/params.ts`: the numbers below, one frozen table per generator version (`generatorParams(version)` throws for an unknown one).
- Create: `automata/core/src/math/directions.ts`: 16 compass headings as integer vectors, for directions without trigonometry.
- Create: `automata/core/src/terrain/biomes.ts`: `Biome` in stored order (grassland, forest, highlands, desert, tundra; never reordered), ground and leaf colours (#14, #38; render data), and `BiomeMap`:
  - `biomeAt(x, z)`, the nearest site's biome;
  - `weights(x, z)`, the blended shares summing to ONE, continuous also where three cells meet.
- Create: `automata/core/src/terrain/plan.ts`: `planWorld(...)`, computed once per world. It holds:
  - the forced biome sites and their lifts;
  - the spawn and its yaw;
  - the guaranteed pond;
  - one planned cave system per forced site with that biome's 3 vault chambers, plus the seal chamber under the origin.
    The spawn's guaranteed deposits are added by Task 4.
- Create: `automata/core/src/terrain/height.ts`: `HeightField`, the heightfield on a 2 m lattice, interpolated bilinearly. In order: biome relief, lakes, coast, lifts, clearing, pond; Task 4 adds flat discs on top in `Terrain.surfaceHeightQ`.
- Create: `automata/core/src/terrain/caves.ts`: `Caves`:
  - random systems per 512 m cave region (`regionSystem`) and the planned systems;
  - `fieldQ` at a lattice point and `piecesIn(box)` for chunks;
  - the exact tunnel and chamber fields.
- Create: `automata/core/src/terrain/density.ts`:
  - `densityAtQ` on the 1 m lattice and `densityBlockQ`, the chunk fast path that gives the same values;
  - `sampleDensityQ`, trilinear at positions in 1/256 m;
  - `findGroundIn`.
- Create: `automata/core/src/terrain/water.ts`: `SEA_LEVEL = 0`, open water over a column's ground.
- Create: `automata/core/src/terrain/zones.ts`: `hazardZoneIn(biome, y, depth)` → `"heat" | "cold" | null` (#143).
- Create: `automata/core/src/terrain/terrain.ts`: `createTerrain(settings, generatorVersion)` returns a `Terrain`, the one object the client worker, the server and the tests use. It holds the spawn pose in wire units.
- Test: `automata/core/test/terrain/{biomes,height,caves,density,plan,guarantees,terrain}.test.ts`, `automata/core/test/terrain/fixtures.ts`, `automata/core/test/golden/v1/terrain.json`.

Starting values (decision log, "Stage 2 Task 2" entry):

- **Biome sites:** a jittered grid of 768 / 1024 / 1536 m by biome size (#206), with ±25 % jitter, so every point within a quarter cell of a site lies in that site's biome.
  - The origin's site lies at the origin and is grassland or forest (seeded, #203).
  - Its four axis neighbours take the other four biomes in a seeded order. Every biome therefore lies within about 1.3 cells of the spawn, inside 1.5 / 2 / 3 km (#96, #206).
  - All other sites take their biome from climate noise (temperature, moisture, ruggedness) at a wavelength of 4 cells. Thresholds come from the noise's quantiles, so each biome covers about a fifth of a world on average.
  - Relief and colours blend over 64 m at cell borders.
- **Relief** (base height ± amplitude of one shared noise field, times 0.6 / 1 / 1.5 for gentle / normal / rugged): grassland +8 ± 10 m, forest +12 ± 18 m, highlands +40 ± 50 m plus ±15 m ridges, desert +6 ± 8 m plus ±3 m dunes (40 m wavelength), tundra +16 ± 24 m. Heights stay between −24 m and +160 m (the ceiling is +192 m, #168).
- **Sea and lakes (#132):** the sea level is y = 0. From 85 % of the radius the terrain blends down to −24 m at the radius and stays there beyond it.
  - Inland basins form where a low-frequency basin noise is high, down to −12 m: about 5 % of the land.
  - A guaranteed pond (24 m radius, 3 m deep) lies 260–340 m from the spawn (#158).
  - Open water is the space between a column's ground and the sea level.
- **Clearing and spawn (#203):** the clearing is flat within 48 m of the origin, at the height there but at least +4 m, and blends into the terrain over the next 32 m. The spawn lies 56 m from the origin in one of 16 seeded directions, facing the origin. The origin is lifted to at least +2 m within 160 m, and the axis sites within 64 m, so all of them are land.
- **Caves (#69, #70, #71):**
  - **Random systems:** a 512 m cave region holds one system with a 60 % chance (80 % in highlands), inland within 80 % of the radius. It has 2–5 chambers, kept 32 m apart. Regions within reach of a planned chamber hold none, so nothing random cuts into a vault's or the seal's floor.
  - **Entrances:** a random system tries up to 12 mouths, each on land at ≥ +4 m, rising at most 4 m within 8 m, 160 m from the origin and 80 m from the pond. A planned system's mouth lies on its site's lift (under the origin: 112 m out, opposite the spawn) and spirals down.
  - **Tunnels:** steps of 16 m with a sideways wiggle of up to a quarter step, a radius of 2.5–4 m per path, sloping at most 1:2 (#60), checked in integers. A path drops more steeply on an octagon spiral of 20 m radius. Paths are built downwards, so a spiral sits above the lower chamber's floor. Tunnels join a chamber 0.6 of its radius from the centre, with their floor at the chamber's floor, so the middle of a floor stays flat.
  - **Chambers:** 8–16 m radius (vaults 12 m, the seal 16 m), with flat floors.
  - **Dry caves:** apart from entrance tunnels, every tunnel and chamber stays below −18 m, at least 6 m under the deepest lake floor. An entrance tunnel stays under land columns until it is that deep.
  - **Depth:** down to −150 m, never into bedrock (−160 m). The deepest chamber centre is −60 m in grassland, −100 m in forest and highlands, and −140 m in desert and tundra.
  - **Planned chambers:** the 3 vault chambers per biome lie within a quarter cell of the biome's site, below −60 m with their whole volume for desert and tundra (#157). The seal chamber lies 150–180 m from the origin, its floor below −100 m (catalogue section 10).
- **Density** (Q16 metres, solid > 0): the smaller of the heightfield term (surface height − y) and the cave field (distance − radius; chambers also solid below their floor). Caves end above bedrock, so it is always solid; above the highest ground is always air.

- [x] **Step 1:** Failing tests.
  - **Unit behaviour:**
    - The forced biomes; sites within a quarter cell; shares sum to ONE and change by at most ONE/32 per metre; the same answers in any order.
    - The clearing is flat within 48 m; heights are integers between −24 and +160 m.
    - The sea floor lies at the radius; lifts and the pond hold.
    - Rugged is rougher than normal, normal rougher than gentle.
    - Tunnel fields equal a float distance to 1/128 m; chamber floors are flat.
    - Random systems stay within reach of their region, are the same in any order, are absent near the coast, and stay below the cave ceiling except at entrances.
    - A density block equals per-point density; `sampleDensityQ` equals `densityQ` at lattice points.
    - `findGround` lands on the surface and on the middle of every planned chamber's floor.
    - Caves are dry; `hazardZone` is `"heat"` exactly in the desert below −60 m and `"cold"` exactly in the tundra.
    - `createTerrain` throws for version 2.
  - **Golden vectors** (`terrain.json`): plan, spawn, heights, biome shares, density samples and cave-system checksums for five worlds.
  - **Guarantees:** 8 seeds × 3 world sizes × 3 biome sizes, relief normal plus one rugged and one gentle seed.
    - Every biome has land within its bound.
    - The spawn is on land in grassland or forest outside the clearing, and the pond lies within 500 m.
    - Deep chambers exist under desert and tundra.
    - For every planned system, and every random system within 3 km of the spawn (one seed per combination):
      - the mouth is on land, with the first tunnel's floor at the ground;
      - entrance tunnels stay under land;
      - every tunnel slopes at most 1:2 and is at least 2.5 m wide in radius;
      - its line is air, 1 m below and above it too;
      - chambers lie between −150 m and the ceiling, and every one is reachable from the mouth;
      - the middle of every planned chamber's floor is flat ground.
- [x] **Step 2:** Implement; write `v1/terrain.json`. While doing so:
  - lakes were too rare (0.5 % of land) and highlands too (6–10 %), so the lake and climate thresholds were retuned;
  - the clearing's lattice nodes are flat two steps beyond 48 m, so the interpolated surface is flat within it;
  - tunnels joining a chamber's centre cut ramps into its floor, so they join off-centre and are built downwards;
  - random systems could cut under a planned vault, so they keep away from planned chambers.
- [x] **Step 3:** Record the starting values of this task in the decision log ("Stage 2 Task 2" entry, proposed).
- [x] **Step 4:** Gates (core). **Commit** `feat(automata): world plan, biomes, terrain, sea and caves`

### Task 3: Chunks and meshing (core)

**Files:**

- Create: `automata/core/src/terrain/chunk.ts`, integer code under the determinism lint:
  - `CHUNK_SIZE = 32`, chunk keys and sample boxes;
  - `columnSummary(terrain, cx, cz)`: the lowest and highest ground under a column's samples, how far caves reach into it, and whether it has water;
  - `classifyChunk(summary, cy)`: empty, full or mixed;
  - `sampleChunk(terrain, cx, cy, cz)`: 34³ density samples, one beyond each side.
- Create: `automata/core/src/mesh/surfaceNets.ts`: positions rounded to 1/256 m, so a vertex shared by two chunks is bit-identical in world space. Normals are unit vectors from the density gradient. Quads come from the edges that start inside the chunk, counter-clockwise seen from outside. Each vertex also carries its lattice cell.
- Create: `automata/core/src/mesh/chunkMesh.ts`: `meshChunk(terrain, cx, cy, cz)` adds per-vertex attributes (biome, second biome, the first's share, depth below the ground in metres). The chunk below the sea level gets water quads over every 1 m cell with open water at a corner, merged along x.
- `src/mesh` holds rendering data only: floats and the square root for normals. It lies outside the lint's deterministic folders, which is why the plan's `src/terrain/surfaceNets.ts` moved there; the server never meshes.
- Test: `automata/core/test/mesh/{surfaceNets,chunkMesh,chunkTiming}.test.ts`, `automata/core/test/golden/v1/mesh.json` (vertex and triangle counts and checksums of 6 chunks).

- [x] **Step 1:** Failing tests.
  - **Sphere field:** a closed mesh, with every edge in two triangles once each way; vertices within 0.5 m of the sphere; unit normals pointing out; every triangle counter-clockwise from outside; positions in 1/256 m.
  - **Neighbours:** neighbouring terrain chunks (surface and cave, along each axis) share every inner edge exactly twice, and a shared vertex's cell has the same position in both chunks (no cracks).
  - **Empty and full:** chunks give no triangles, and `classifyChunk` agrees with the samples.
  - **Terrain vertices:** normals point out of the rock for at least 98 % of surface vertices. Attributes carry the column's biome and depth 0 at the surface; cave vertices are deep.
  - **Water:** quads lie at the sea level exactly over the cells with open water at a corner.
  - **Determinism:** golden checksums.
- [x] **Step 2:** Implement; write `v1/mesh.json`. Measured in Node on a fresh world: about 0.4 ms per column summary, and per chunk 0.15 ms sampling (heights cached by the summary), 1.0 ms surface nets and 0.3 ms attributes, about 1.4 ms in all. Under jest the same chunks take about four times as long, so its timing test is only a 50 ms regression guard; the 5 ms budget is measured in the worker (Task 5).
- [x] **Step 3:** Gates (core). **Commit** `feat(automata): terrain chunks and surface nets meshing`

### Task 4: Generation of deposits, objects and ruins (core)

**Files:**

- Create: `automata/core/src/gen/regions.ts`: 64 m regions and keys. Poisson-disc spacing comes from hash-priority thinning: a candidate is kept unless an outranking candidate of its own or the 8 neighbouring regions lies within reach. The result does not depend on the order in which regions are generated.
- Create: `automata/core/src/gen/deposits.ts`: `DepositKind` in stored order, `PURITIES`, the surface rules by biome and the cave rules by biome and depth (catalogue section 2).
- Create: `automata/core/src/gen/objects.ts`: `ObjectKind` (tree, stone, branch, rock, wall formation) and the `WorldObject` record.
- Create: `automata/core/src/gen/ruins.ts`: `RuinKind` (wreck, vault, seal), the `Ruin` record and relics by biome (catalogue section 10).
- Create: `automata/core/src/gen/colliders.ts`: cylinders and boxes for trunks, rocks, wall formations, wreck walls, closed vault blocks and seal pillars (#205).
- Create: `automata/core/src/gen/generation.ts`: `Generation`, which builds everything per region on demand and caches it:
  - surface deposits from candidates, and the spawn's planned deposits;
  - cave deposits, wall formations, vaults and seals from chambers;
  - objects, wrecks, flat discs and colliders in a box.
- Modify: `automata/core/src/terrain/terrain.ts`. `surfaceHeightQ` becomes the height field with the flat discs of deposits and wrecks, and `Terrain` gains `depositsIn`, `objectsIn`, `ruinsIn` and `collidersIn`. Also `height.ts` (the shared `rampQ`) and `params.ts` (generation numbers).
- Test: `automata/core/test/gen/generation.test.ts`, the guarantee test extended, `automata/core/test/golden/v1/generation.json`; `terrain.json` and `mesh.json` regenerated, since the flat discs change heights.

Starting values (decision log, "Stage 2 Task 4" entry):

- **Surface deposits:** per region, one candidate per kind with the catalogue's chance: 64² m² over 200² m² for common kinds and over 400² m² for rarer ones, times 0.5 / 1 / 1.5 for the deposits setting. A candidate is kept where its biome matches and the spot is good:
  - land at ≥ +2 m, rising at most 4 m within 4 m;
  - outside the clearing and the pond;
  - 24 m from cave mouths and wrecks;
  - 24 m from other deposits. A geothermal vent keeps 40 m, with its sulfur 16 m away.
    The ground is flat within 4 m, blending out over 4 m. Purity is 30 / 50 / 20 %.
- **Cave deposits:** on a flat chamber floor with a 50 % chance (times the setting):
  - thrumite where the floor lies below −30 m in forest and highlands;
  - coal or iron ore in shallower highland chambers;
  - pyrelith and rimeglass below −60 m in desert and tundra.
    Chambers holding a vault or seal get none.
- **Spawn guarantees (#158):** stone 70–90 m, copper ore and coal 130–180 m, limestone 260–460 m, iron ore 620–900 m from the spawn, normal purity, whatever the biome. Each takes the first good spot over 16 headings per distance.
- **Objects:** trees and rock formations at most one per 8 m cell; loose stones and branches one per 4 m cell.
  - Per region at normal surface resources: trees 6 / 28 / 4 / 0 / 5 by biome, stones 6, branches 4 / 15 / 3 / 0 / 3, rocks 1 / 1 / 3 / 1 / 1; times 0.5 / 1 / 1.5.
  - Not in water, the clearing or the pond, not on deposit footprints, and 10 m from mouths and wrecks.
  - Trees and rocks only on ground that rises at most 1.5 m within 2 m.
  - Wall formations: 4 per chamber in thrumite (forest and highlands below −30 m) and rimeglass (tundra below −60 m) chambers.
- **Ruins:**
  - Wrecks: one per 256 m cell with a 73 % chance (about one per 300 × 300 m), on level land inland, 128 m from the origin and 32 m from cave mouths. One in three is sealed. Each stands on a flattened 8 × 8 m footprint.
  - Vaults: in the planned chambers, and in one in eight random chambers of at least 10 m radius with a flat floor.
  - Seals: the planned one, and one in sixteen random chambers with floors below −100 m.
- **Colliders (#205):**
  - trunks: 0.4 m radius, 4 m tall, scaled;
  - rock formations: 2 m radius, 2 m tall, scaled;
  - wall formations: 1 m;
  - wreck walls: 0.5 m thick and 3 m tall, with a 2 m entrance unless sealed;
  - vaults: a closed 6 × 4 × 6 m block;
  - seals: eight pillars on a 5 m ring.

- [x] **Step 1:** Failing tests.
  - **Determinism and ids:** regions give the same results in any order; ids are unique and keep their format.
  - **Spacing:** deposits stay 24 m apart across region borders; a vent and its sulfur stay 16 m apart.
  - **Kinds:** by biome and depth; pyrelith and rimeglass lie in their hazard zones (#143); sulfur lies next to a highland vent.
  - **Flat footprints:** the ground under every surface deposit's footprint is exactly level.
  - **Density:** over three worlds of 16 km² each, within ±30 % of the catalogue's expectation per kind; purities within ±5 points.
  - **Objects:** on land, outside the clearing, off footprints and away from wrecks; no trees in the desert.
  - **Colliders:** trunks, rocks and walls block, stones and branches do not; wreck, vault and seal shapes.
  - **Guarantees** (every size combination): the spawn's deposits; 3 vaults per biome within the bound, desert and tundra vaults in their zones (#157); one seal below −100 m within 3 km.
  - **Golden vectors.**
- [x] **Step 2:** Implement; write `generation.json` and regenerate `terrain.json` and `mesh.json`. Measured: about 0.03 ms per region for deposits and ruins and 0.5 ms for objects. Densities came out at 0.7–1.2 of the catalogue's; thinning and exclusions take about 10 %.
- [x] **Step 3:** Record the starting values in the decision log.
- [x] **Step 4:** Gates (core). **Commit** `feat(automata): generation of deposits, world objects and ruins`

### Task 5: Client terrain streaming and rendering

**Files:**

- Modify: `automata/core/src/protocol/{binary.ts,framing.ts}`, `automata/core/src/index.ts` (`AUTOMATA_PROTOCOL_VERSION = 2`): `Welcome` gains the world's settings, `generatorVersion`, `dayTimeMs` (milliseconds into the day cycle when sent) and the player's start pose.
- Create: `automata/core/src/world/dayCycle.ts`: `DAY_CYCLE_MS = 1_800_000`, `DAY_MS = 1_200_000` (#102), `dayTimeAt(createdAt, now)`. A new world starts in the morning.
- Create: `automata/core/src/terrain/selfTest.ts`: a dozen golden values and `terrainSelfTest()`. Jest checks it, and so does the worker.
- Modify: `automata/server/src/world/WorldRuntime.ts`, `automata/server/src/worker/worldWorker.ts`: the runtime gets the world's settings and creation time at load and sends the new `Welcome`. Players still start at the spawn; Task 6 adds the movement check and stored positions.
- Create: `frontend/src/automata/workers/{terrainWorker.ts,handler.ts,messages.ts,TerrainWorkerPool.ts}`; `handler.ts` does the work, so tests call it without a worker.
  - A module worker built by Vite. It runs `createTerrain` once, then answers column summaries, chunk meshes with water, and region objects and ruins as instances.
  - The pool runs `min(4, hardwareConcurrency − 1)` workers, at least 1. Jobs are prioritised, and stale ones are cancelled.
  - In development the worker runs `terrainSelfTest()` at startup and logs any mismatch as an error.
- Create: `frontend/src/automata/render/{ChunkManager.ts,selection.ts,frustum.ts,lighting.ts,placeholders.ts}`.
  - **Selection rule (B7):** the surface band of every chunk column within the view distance (from the column's minimum surface − 8 m to its maximum + 8 m), plus every chunk within 64 m of the player in all directions.
  - **Priority:** by distance, chunks in the frustum first.
  - **Unloading:** beyond the view distance + 64 m.
  - **Lighting:** the sun, sky and ambient light follow the day cycle (#100, #102). Nights keep at least 35 % of the day's ambient light. In caves the ambient light fades to 5 % between 8 and 24 m below the surface, and the player's light reaches 16 m. Always-day pins noon.
  - **Placeholders (#111):** meshes built in code for trees with leaves tinted by biome, stones, branches, rock and wall formations, deposit mounds by kind, wrecks, vault doors and seals.
- Create: `frontend/src/automata/render/layers/{TerrainLayer.ts,WaterLayer.ts,ObjectLayer.ts,SkyLayer.ts,chunkOffsets.ts}`, `render/{frameUniforms.ts,frustum.ts}` and `render/shaders/{frame,terrain,water,objects,sky}.wgsl`.
  - Ruins share the object layer: one instanced pipeline for every placeholder model.
  - `frame.wgsl` holds the uniforms and light shared by every world layer.
  - The terrain is coloured by biome, slope and depth, with triplanar procedural detail.
  - The water surface comes from the chunks' water quads.
  - Objects and ruins are drawn instanced.
  - Everything is camera-relative (#91).
  - Delete `GroundLayer.ts` and `ground.wgsl`.
- Modify: `frontend/src/automata/ui/WorldView.tsx`, `frontend/src/automata/net/GameConnection.ts`, `frontend/src/automata/world/presence.ts`. The view starts at the Welcome's pose and shows "Loading terrain" until the chunks around the player are meshed. Until Task 6 the player stands on `findGround`.
- Test: `automata/core/test/protocol/binary.test.ts` (Welcome v2), `automata/core/test/world/dayCycle.test.ts`, `automata/core/test/terrain/selfTest.test.ts`; `frontend/src/automata/render/__tests__/{selection,lighting,placeholders}.test.ts`, `frontend/src/automata/workers/__tests__/terrainWorker.test.ts` (the handler called directly; jsdom has no Worker); server `WorldRuntime.test.ts` (Welcome carries the settings).

- [x] **Step 1:** Failing tests.
  - **Protocol:** Welcome v2 round trip, with guards against settings out of bounds.
  - **Day cycle:** `dayTimeAt` at creation, after 30 min, and before creation (clamped).
  - **Self-test:** `terrainSelfTest()` finds no mismatch.
  - **Selection rule:** it takes the surface band and the near sphere, and nothing in between above or below; its priority order is right; unloading has hysteresis.
  - **Lighting:** noon, midnight (ambient light ≥ 35 %), a cave 30 m deep, always-day.
  - **Placeholders:** indices in range.
  - **Worker handler:** a chunk request returns transferable buffers.
- [x] **Step 2:** Implement core and server changes; then the worker and pool; then the layers and the view.
- [x] **Step 3:** Browser check in headless Chromium with SwiftShader WebGPU, on own ports. Done:
  - the terrain renders around the spawn with the clearing, the pond, a cave entrance, a stone deposit, trees, stones and rocks, by day and at night (`dayTimeMs` shifted in a development build);
  - the self-test passed in the worker;
  - the area around the player loaded in 0.3–0.8 s;
  - chunks took 2.1–2.6 ms on average in the worker, 95th percentile 2.7–4.1 ms;
  - 174–230 chunks with 370–480 k triangles and 580–940 object instances were drawn at 384 m;
  - SwiftShader ran at 28–36 fps, which is CPU rendering, not an integrated GPU (Task 8).
    Found and fixed: pipelines with an `"auto"` layout have no dynamic offsets, so every frame failed validation; the terrain and water layers have explicit layouts. Night was too dark, so its ambient light rose from 35 % to 70 % of the day's.
- Added for the check: development builds expose `window.automataDebug` with the numbers, a teleport, a time-of-day shift and the planned places. Production builds have none of it, and the server's movement check (Task 6) stops teleports anyway.
- [x] **Step 4:** Gates (core, server, frontend). **Commit** `feat(frontend): terrain streaming, water, objects, ruins and sky`

### Task 6: Movement, swimming and the server check

Movement follows #207–#213 (open question 92). Built as planned, with these differences: the body lives in `physics/{world,movement,check}.ts` instead of a `capsule.ts`, and the density cache is core's `PhysicsWorld` (an LRU of 17³ density blocks and collider cells), which the client and the server share, instead of a server `DensityCache.ts`.

**Files:**

- Create: `automata/core/src/physics/world.ts`: `PhysicsWorld(source, capacity)` caches density blocks (LRU) and colliders per 16 m cell; `sampleQ` (trilinear, equal to the terrain's), `solid`, `inCollider`, `waterDepth`, `groundBelow` (density floors and collider tops).
- Create: `automata/core/src/physics/movement.ts`: a body of 0.3 m radius, 1.8 m tall standing and 1.2 m crouched (#208), positions in 1/256 m, sampled at nine columns every 0.4 m; `stepBody(world, body, input, dtMs, radius)` in 16 ms sub-steps of at most 0.25 m. Starting values:
  - walking 5 m/s and sprinting 8 m/s, without stamina (#105, #207); crouching 2.5 m/s (#208);
  - a snappy feel: full speed on the ground in 0.1 s, 30 % steering in the air (#213);
  - a jump with an apex of 1.25 m; gravity 20 m/s², terminal speed 50 m/s;
  - stepping up 0.5 m, walkable slopes up to 45°; steeper ground slides the body down at 4 m/s, and there is no climbing (#209);
  - round colliders (trunks, rock formations) are glided round instead of sticking, leaning 14° outwards;
  - the crouch edge guard: crouched on the ground, no step off a drop deeper than the step height, nor down ground steeper than 45° (#208);
  - wading where the water at the feet is over 0.5 m deep, at 3 m/s; swimming where it is over 1.4 m deep, at 2 m/s or 3 m/s sprinting, with the feet held at −1.3 m (#132); swimmers stopped 256 m beyond the radius;
  - fly mode for platform admins (#212): no gravity and no collision, Space rises and the crouch key sinks, 16 m/s or 48 m/s sprinting, within bedrock and the build ceiling.
- Create: `automata/core/src/physics/check.ts`: `checkMove(world, state, move, nowMs, radius, platformAdmin)`, the server's rules as a pure function, and `corrected(state, nowMs, at?)`. Tolerances:
  - **Horizontal speed:** a budget of 1.25 × the fastest speed of the mode (sprint, or flying sprint), refilled by server time and capped at 1 s; a move may overdraw it by 0.5 m, which later moves pay back.
  - **Rising:** at most 1.25 + 0.5 + 0.25 m above the last ground.
  - **Airtime:** after 1 s in the air the body must stay under the ballistic curve from where it left the ground, with 1 m of slack. A correction restarts the curve at rest from the corrected point, and keeps the last ground for the rising rule.
  - **Collision:** the body (0.2 m radius, 0.1 m less tall) may not be in rock or a collider, nor pass through either at mid-height on the way. Its height follows the crouch flag.
  - **Edge and height:** the swim limit; bedrock (−160 m) and the build ceiling (192 m).
  - **Fly mode (#212):** only for platform admins; no collision and no movement rules, but the bounds and a speed cap of 1.25 × 48 m/s, horizontally and vertically. Anyone else's fly flag is ignored.
  - **Correction counter:** a move with an older counter is dropped without a second correction.
  - **Falls:** each landing reports its height (Stage 3, #143); not while flying or swimming.
- Modify: `automata/core/src/protocol/{binary.ts,control.ts,framing.ts,index.ts,codes.ts}`:
  - `PositionCorrection{seq, correction, x, y, z}` (tag 0x45, server → client).
  - `Move` gains `correction` (u8) and `flags` (u8: crouched, flying); `PlayerState` gains `flags`. Unknown flag bits are malformed.
  - `ReturnToSpawn{requestId}` (tag 0x30, #210), the first in-world control message; `isWorldControlTag` (0x30–0x3F).
  - The new reason code `move.cancelled`.
- Modify: `automata/server/src/Host.ts`: in-world control tags go to the session's world worker undecoded; outside a world they answer `permission.denied`.
- Modify: `automata/server/src/worker/messages.ts` (`PlayerInfo.platformAdmin`), `automata/server/src/lobby/Lobby.ts` (passes it; `ReturnToSpawn` is not a lobby request).
- Create: `automata/server/src/world/MovementCheck.ts`: one player's check state, corrections, and the 10 s wait of `ReturnToSpawn`; a move of more than 0.25 m cancels the wait, turning on the spot does not.
- Create: `automata/server/src/store/players.ts`; modify `automata/server/src/store/{Store.ts,MemoryStore.ts,MongoStore.ts,PortStore.ts}`: `getPlayer`, `putPlayer`; `automata_players` with a unique index on `(worldId, userId)`; a purge removes the world's players.
- Modify: `automata/server/src/world/WorldRuntime.ts`:
  - each world gets a `PhysicsWorld` of 512 blocks;
  - join starts at the stored pose, or at the spawn if there is none, if it is off the world or in rock (#204);
  - refused moves are answered with `PositionCorrection` and logged with their rule, at most once a second per player;
  - `ReturnToSpawn` is answered after 10 s still;
  - `leave` returns the player's record.
- Modify: `automata/server/src/worker/worldWorker.ts`: reads the record before joining (a leave meanwhile cancels the join), writes it on leave and unload, chained per player so a quick re-entry reads the last write.
- Modify: `frontend/src/automata/input/FirstPersonControls.ts`: keys only — W A S D, Shift, Space, C, and F for platform admins; held until Task 7's setting (#211).
- Create: `frontend/src/automata/world/movement.ts`: `moveInput` (keys and heading to core's input) and `PlayerMovement` (prediction with core's `stepBody`, corrections, flags, eye height).
- Modify: `frontend/src/automata/ui/{WorldView.tsx,WorldMenu.tsx}`, `frontend/src/automata/net/GameConnection.ts`, `frontend/src/automata/world/presence.ts`, `frontend/src/automata/render/layers/PresenceLayer.ts` and `shaders/presence.wgsl` (crouching players lower), `frontend/src/automata/i18n/en.ts`. The in-world menu has "Return to spawn" with a 10 s countdown.
- Test: `automata/core/test/physics/{movement,check,terrain}.test.ts` with `field.ts` (synthetic worlds), `automata/core/test/protocol/{binary,control}.test.ts`; server `test/unit/WorldRuntime.test.ts`, `test/unit/worker/worldWorker.test.ts`, `Host.test.ts`, `WorkerPool.test.ts`, `test/storeContract.ts`, `test/integration/MongoStore.test.ts`; frontend `world/__tests__/movement.test.ts`, `input/__tests__/FirstPersonControls.test.ts`, `ui/__tests__/WorldMenu.test.tsx`, `net/__tests__/GameConnection.test.ts`, `world/__tests__/presence.test.ts`.

- [x] **Step 1:** Failing core tests: movement on synthetic fields (walls, slopes, steps on collider boxes, jumps, air steering, wading, swimming, the swim limit, crouching under a 1.5 m gap and the edge guard, trunks, flying), the check (walks, a teleport, lag spikes, rock and walls, crouching under a gap, rising, hovering, flying, falls, a sustained 12 m/s sprint, stale counters, corrections restarting the curve), and a generated world: the cache samples what the terrain does, trunks block and stones don't, and every predicted move around the spawn is accepted.
- [x] **Step 2:** Failing server tests: stored poses and their fallbacks, corrections and dropped moves, flying only for platform admins, `ReturnToSpawn` (due, cancelled by a move or a second request, not by turning), in-world control routing and refusal, records on leave and unload, the worker's join and write order, the store contract for players and its MongoDB index.
- [x] **Step 3:** Failing frontend tests: keys to modes (fly only for platform admins), the prediction, corrections, flags, the menu's countdown and its cancellation.
- [x] **Step 4:** Implemented core, then server, then the client prediction and the menu entry.
- [x] **Step 5:** Browser check, with a platform admin (MongoDB login) and a student in one public world. Results:
  - 0 corrections in a 271 s scripted walk with sprinting and jumps;
  - wading, then swimming with the feet held at −1.30 m in the pond;
  - gliding round a trunk, 0.74 m from its centre at the closest;
  - down the origin's cave entrance to 34.8 m below the surface;
  - Return to spawn ended 0.00 m from the spawn, also for a player stuck in the cave;
  - a returning player entered where they left;
  - the admin flew from 8 m to 47 m, seen by the student, without corrections.
    Found and fixed: sticking dead centre on trunks (now glided round). Found and not fixed here:
  - the planned entrance spirals cannot be walked back up at their top joint (a lip of about 60° where two tunnels meet; fixed by "Walkable cave floors" below, #214);
  - the edge guard is covered by the core tests only, since the scripted walk to a drop 470 m out was blocked on the way;
  - one `speed` correction at the spawn in an earlier run is unexplained.
- [x] **Step 6:** Movement numbers and tolerances recorded in the decision log ("Stage 2 Task 6").
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): movement, swimming and the server's movement check`

### Walkable cave floors (#214)

Between Task 6 and Task 7, after Task 6's browser check: planned cave systems become walkable both ways. Rules and numbers are in the decision log ("Walkable cave floors").

**Files:** `automata/core/src/terrain/{caves.ts,density.ts}` (laps, spiral sites, spread connections, rim paths, clearance, walkways); `automata/core/src/physics/{movement.ts,check.ts}` (open-water swimming, slopes over ±0.75 m); `Math` bindings in hot core modules; `automata/core/test/physics/{walk.ts,caves.test.ts,cavesMore.test.ts}`; golden files of generator version 1.

- [x] Failing test: the walk over 8 seeds (5–9 stuck legs per seed at first).
- [x] Generator and movement changes until every leg is walked; core golden files rewritten (version 1 is still open).
- [x] Gates (core, server incl. integration, frontend). **Commit** `fix(automata): walkable cave floors and paths`

### Task 7a: Map, minimap, explored area and markers

Split from Task 7 on 2026-12-04 so the map lands before the settings. Until Task 7b, the minimap switch is a per-device flag (`localStorage`, toggled in the in-world menu), and the protocol stays version 2 (global constraints).

**Files:**

- Create: `automata/core/src/world/{explored.ts,markers.ts}` (the explored area and the marker rules of Task 7 below).
- Modify: `automata/core/src/protocol/{control.ts,binary.ts,framing.ts,index.ts,codes.ts}`: `AddMapMarker` (0x31) → `{markerId}`, `RemoveMapMarker` (0x32), the server's `MapMarkers` (0x33) after `Welcome` and after each change, `ExploredTiles` (binary 0x46) split to fit 64 KiB; reason codes `marker.limit`, `marker.notFound`.
- Modify: `automata/server/src/store/*` (the player record's explored tiles and markers), `automata/server/src/world/WorldRuntime.ts` (reveal on accepted moves, markers, the record written on leave, every 30 s while changed and on unload), `automata/server/src/worker/worldWorker.ts`, `automata/server/src/Host.ts`.
- Create: `frontend/src/automata/render/map/{mapTiles.ts,MapCanvas.ts}`, `frontend/src/automata/ui/{MapOverlay.tsx,Minimap.tsx}`; the terrain worker renders the tiles (as in Task 7 below).
- Modify: `frontend/src/automata/workers/{messages.ts,handler.ts}`, `frontend/src/automata/net/GameConnection.ts`, `frontend/src/automata/ui/{WorldView.tsx,WorldMenu.tsx}`, `frontend/src/automata/i18n/en.ts`, `backend/src/assignments/automata.md`.

- [x] **Step 1:** Failing core tests: reveal, the radius at cell and tile borders, negative coordinates, encode/decode round trip and malformed input; marker limit and labels; guards of the new messages; `ExploredTiles` splitting under 64 KiB for a fully explored large world.
- [x] **Step 2:** Failing server tests: the explored area grows with accepted moves and survives leave, re-entry and unload; markers per player, at most 100, `marker.notFound`; the 30 s save; the store contract for the new record fields, including an old record without them.
- [x] **Step 3:** Failing frontend tests: map tiles from the terrain worker; M opens the map, markers show, adding one sends `AddMapMarker`; the minimap is hidden when switched off; the connection passes the new messages on only in a world.
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check: walk, open the map, see the explored area grow; add and remove a marker; hide the minimap; leave and re-enter, the explored area, markers and position are kept. Done in the desktop app's browser pane (WebGPU), on own ports 3100–3102: the minimap shows the 160 m circle (56 % of its square explored) with terrain tiles; M opens the map, Esc closes it; a marker added by click shows on the map and in the list; walking about 86 m (keys sent to the page, since the pane grants no pointer lock) grew the explored area with no corrections; after leaving and re-entering, the position, the explored area and the marker were kept, and the tiles arrived after the chunks; removing the marker and hiding the minimap (stored per device) work.
- [x] **Step 6:** Record the explored-area, marker and tile details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend, backend for the lab sheet). **Commit** `feat(automata): map, minimap, explored area and markers`

### Task 7b: Settings

The rest of the original Task 7: the synced settings of #138 and #211, `GetProfile`/`SaveSettings`, the settings dialog, and the per-device settings. The minimap switch moves from the device into the synced settings. The map files the original list named were created by Task 7a.

**Choices** (the GDD and spec name the settings, not these details):

- **Keys:** one key per action, a `KeyboardEvent.code`; Shift and Control count on either side.
- **Field of view:** horizontal, 60–110°, default 90° (the author's choice); the camera converts it to a vertical angle per frame, capped at 120°.
- **Mouse sensitivity:** 1–100, default 50, which is the 0.0025 rad/px of Task 6.
- **When changes apply:** the synced settings at once, also in a world; view distance and graphics quality the next time a world is entered.
- **Stored settings:** a stored value the guard refuses reads as the defaults; missing actions take their default, unknown ones are dropped.

**Files:**

- Create: `automata/core/src/world/userSettings.ts`: the guard for the synced settings (#138). The synced settings are:
  - key bindings by action (forward, back, left, right, jump, sprint, crouch, fly, map); later stages add theirs;
  - hold or toggle for sprint and for crouch, hold by default (#211);
  - mouse sensitivity;
  - field of view;
  - always day;
  - minimap on or off.
- Modify: `automata/core/src/protocol/{control.ts,framing.ts,lobbyData.ts,index.ts}`: lobby requests `GetProfile` (0x25) → `{displayName?, settings}` and `SaveSettings{settings}` (0x26).
- Modify: `automata/server/src/store/*`: profiles gain the settings; `updateProfile` sets only the given fields, so the display name and the settings never overwrite each other.
- Modify: `automata/server/src/lobby/Lobby.ts`: `GetProfile`, `SaveSettings` in `automata_profiles`.
- Create: `frontend/src/automata/settings/{settings.ts,useSettings.ts}`.
  - Per device, in `localStorage`: view distance 128 / 256 / 384 / 512 / 768 m (default 384 m, to be confirmed by Task 8's numbers), and graphics quality low / medium / high (render scale 0.75 / 1 / device pixel ratio up to 2; object distance 128 / 192 / 256 m).
  - Synced through the lobby.
  - The display-name dialog suggests the stored name from `GetProfile` (Stage 1 Task 7 entry).
- Create: `frontend/src/automata/ui/SettingsDialog.tsx`: opens from the main menu and from the in-world menu.
- Modify: `frontend/src/automata/input/FirstPersonControls.ts` (bindings, toggling, sensitivity), `frontend/src/automata/render/{camera.ts,gpu.ts,Renderer.ts}` (field of view, render scale), `frontend/src/automata/i18n/en.ts`, `frontend/src/automata/ui/{WorldMenu.tsx,MainMenu.tsx,WorldView.tsx}`, `frontend/src/automata/net/lobby.ts`, `frontend/src/views/Game.tsx`. Delete `frontend/src/automata/ui/minimapSetting.ts`.
- Modify: `backend/src/assignments/automata.md`: the lab sheet's settings.
- Test: core `world/userSettings.test.ts`, `protocol/control.test.ts`, the lobby data tests; server `lobby/Lobby.test.ts` (profile and settings), the store contract and integration; frontend `ui/__tests__/SettingsDialog.test.tsx`, `settings/__tests__/settings.test.ts`, `input/__tests__/FirstPersonControls.test.ts`, the menu tests, the string-table test.

- [x] **Step 1:** Failing core tests.
  - **Settings:** guard bounds; missing fields take their default; unknown actions are dropped and duplicate keys refused.
  - **Messages:** guards of `GetProfile`, `SaveSettings` and the profile data.
- [x] **Step 2:** Failing server tests.
  - `GetProfile` and `SaveSettings` round trip; defaults without a profile.
  - Saving the display name keeps the settings, and the reverse.
- [x] **Step 3:** Failing frontend tests.
  - **Settings dialog:** rebinding captures a key and refuses one already used; sensitivity and field of view are clamped; per-device values go to `localStorage`, synced ones are sent.
  - **Controls:** a rebound key moves; toggled sprint; Shift on either side.
  - **Menus:** both open the settings; the minimap follows the synced setting.
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check: change a key binding, the field of view, always day and the minimap; enter a world and see them; reload; they stay. A smaller view distance draws fewer chunks after re-entering. The display-name dialog suggests the stored name. Done in the desktop app's browser pane (WebGPU) on own ports 3100–3102: forward rebound to I, and S for jump refused as used by move back; field of view 100, always day on, minimap off, view distance 128; after a reload all of them came back from `GetProfile` and the display-name dialog suggested the stored name. In the world the hint named I A S D, W no longer moved and I did (no corrections), there was no minimap, and it stayed day at night time; switching always day off and the minimap on in the world applied at once. The field of view applied at once (162 chunks drawn at 100°, 104 at 60°); the view distance on re-entering (26 chunks at 128 m, 162 at 384 m). No console errors.
- [x] **Step 6:** Record the settings details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend, backend for the lab sheet). **Commit** `feat(automata): player settings`

### Task 8: Verification

- [x] **Step 1:** All gates in the four workspaces: core 730 tests, server 353 and 30 integration, frontend 201 and the build, backend 123; lint and type-check clean (the frontend's 7 lint warnings are older, outside Automata).
- [x] **Step 2:** Numbers for the review comment (decision log, 2026-12-10 Task 8 entry). Headless Chromium here offers only SwiftShader, so the author measured the fps on a laptop's integrated GPU (2026-12-11, Ryzen 7 5800H with its Radeon): 142–144 fps in Firefox and Chromium at 384 m, the display's 144 Hz; chunk time p95 5.6 ms in Chromium and 10–14 ms in Firefox.
  - chunk generation and meshing per chunk in the worker (mean and 95th percentile) and in Node;
  - fps at the default view distance. Measured on the machine's GPU in Chromium if it offers a hardware adapter; otherwise the author measures it on an integrated GPU, since SwiftShader's numbers say nothing about a GPU;
  - bytes per second per client during the two-user check.
- [x] **Step 3:** Two users in headless Chromium against an own stack. 29 of 29 checksums equal (20 chunks, 9 regions); a cave walked into 34 m below the surface and the pond swum across with no corrections; the same time of day within 0.2 s; pose and explored area kept across re-entry.
  - **Same world:** at the same coordinates, terrain, deposits, objects and ruins match (screenshots from the same pose, and mesh checksums of 20 chunks from both workers).
  - **Movement:** walking into a cave through its entrance, swimming in a lake, the same time of day.
  - **Corrections:** none, or close to none, in normal play.
  - **Re-entry:** leaving and re-entering keeps the pose and the explored area.
- [x] **Step 4:** If a budget is missed, document the gap and a plan (acceptance criteria). The chunk budget is met (p95 under 4.3 ms in the browser); the fps measurement and its fallback plan are the Task 8 entry's open item.
- [x] **Step 5:** Update the decision log's "Where things stand", tick this plan's boxes, and draft the review comment for issue 443 (gates, manual check, screenshots, numbers, AI usage; spec section 25) for the author to post. **Commit** `docs(automata): stage 2 verification` (if docs changed)

## Acceptance criteria

- Golden vectors and guarantee tests green for every combination of world size and biome size.
- Two clients and the server agree on the world (visual check, mesh checksums and the dev self-test).
- The movement check corrects cheats and leaves normal play alone.
- Budgets met, or the gap documented with a plan.
