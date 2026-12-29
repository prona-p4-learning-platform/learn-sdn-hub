# Automata — Technical Design

**Status:** rewrite of 2026-12-02; replaces `2026-11-13-automata-design.md` and its six stage plans (#54).
**Branch:** `feature/lax-trauty-automata`.
**Target:** March 2027, every feature in v1, stage order unchanged (#11, #117).

**Sources.** What the game is and why: [`docs/automata/game-design.md`](../../automata/game-design.md) (GDD). Content at starting numbers: [`docs/automata/catalogue.md`](../../automata/catalogue.md). Every decision: [`docs/automata/decisions.md`](../../automata/decisions.md), cited as #N. This document says **how** it is built; it does not repeat game rules, it points to them. Where this document and the decision log disagree, the log wins and this document gets fixed.

## 1. Goal

A new assignment type `"game"` for learn-sdn-hub. Starting a game assignment opens **Automata** (#21), a first-person multiplayer factory game in a shared, persistent 3D world, rendered with WebGPU in the browser. The assignment is only the entry point plus a lab sheet; goals, step checks and submission are not part of v1 (#25).

## 2. Non-goals (v1)

- Terrain editing (#19); finite or respawning deposits; structural physics.
- Combat and creatures (#143); hunger, drowning; day/night gameplay effects (#100).
- Trains (#105); programming or circuits (#6). Vehicles come after Stage 5 (#263).
- Grading: no `WorldQuery`, no goals panel, no submit (#25).
- Exam mode for game assignments; embedding the game as a terminal tab.
- Several world-server processes (sharding). Worlds are addressed by id, so a `worldId → server` map stays possible.
- WebGL fallback; `SharedArrayBuffer` (needs COOP/COEP, which break Guacamole and WebApp embeds).
- Weather is optional and comes last, only if time remains (#137).

## 3. Decisions taken from the codebase analysis

The author delegated these to the rewrite; they are logged as #162–#176.

| # | Decision | Why (what the code showed) |
|---|---|---|
| 162 | **One WebSocket per game session**, `/ws/game/:assignment`, carries the main menu (lobby) and, after entering a world, the world traffic. The backend checks access, then pipes bytes. **The backend does not import `automata-core`.** | Worlds no longer derive from assignment, course or group (#21, #43, #48), so the backend has nothing world-specific to compute. Keeping core out of the backend avoids the ts-node/jest workspace transpile issue and leaves the backend image build untouched (review A1, A3 shrink to the frontend). |
| 163 | A game assignment file carries only `type: "game"`, `description` and its lab sheet. The loader rejects `steps`, non-empty `terminals` / `editableFiles` / `stopCommands`, provider fields, submission fields, `isExam` and `assignmentLabSheetLocation: "instance"` for it. The same validation runs where MongoDB documents are loaded (review A6). The frontend's assignment schema accepts unknown types and drops them. | `Configuration.ts` already fails fast per file; one exported `validateGameAssignment` keeps it readable. A tolerant `z.enum` replacement removes the deploy-order trap (review, smaller findings). |
| 164 | The **frontend image and the all-in-one image build from the repo root**, so `automata/core` is in the build context. Core is declared as `"@learn-sdn-hub/automata-core": "file:../automata/core"`, never `"*"`. CI path filters gain `automata/**`, a core + server job, and an `automata-server` image. | Both Dockerfiles copy only their own folder and run `npm install`: a `"*"` dependency would hit the public registry (build failure or dependency confusion, review A1). Both workflows filter on `backend/**` and `frontend/**` only (review A2). |
| 165 | `automata-server` runs on **ts-node like the backend**; worker threads register `ts-node/register/transpile-only`. Core is consumed as TypeScript source everywhere (`main: src/index.ts`). Fallback if Stage 1 Task 1 shows ts-node cannot compile the linked core: a `tsc -b` build of core and server. | Same runtime model as every backend entry point (`start:*` scripts); no new tooling. |
| 166 | **Control messages are JSON, hot-path messages binary**, both in the same framing (`u8` type tag). JSON payloads are checked by hand-written guards in core (no schema library in core or server). The server sends **reason codes**, never display text; the client translates them through the string table (#135). | Lobby, team, chat and crafting messages are rare and many; movement, entity deltas and belt contents are frequent and few. No new runtime dependencies (AGENTS.md). |
| 167 | **Belts, pipes and wires are stored as runs**: one entity per run between two anchors (support, port, splitter, merger, another run's end), at most 16 m for belts and pipes (#60), pole to pole for wires. A run counts as one building for the limits (#87, #139). | One entity per metre would put an ordinary factory past the 20 000 entity cap and the tick budget. |
| 168 | Heights: **sea level y = 0**, bedrock y = −160 m, build ceiling y = +192 m. Hazard zones start at the ore depths of #143 (below about −60 m). | Keeps the old spec's vertical range, which already covers thrumite (below −30 m) and the deep caves. |
| 169 | Persistence collections as in section 8.4, replacing the old list (no course/group/sandbox, no grading metrics). | Follows #20, #21, #26, #27, #72, #73, #80, #81, #86, #140, #146, #147. |
| 170 | **Statistics (#80):** per-minute buckets per team and item, produced and consumed, kept 24 h; cumulative totals per team kept for the world's life. Catch-up adds its result to the totals and shows a "while you were away" summary; it writes no per-minute buckets. | The panel needs live rates and long-run totals; catch-up has no minute resolution. |
| 171 | **Pre-existing bug, separate fix:** `Configuration.ts` exports a copy of the assignment map, so `updateEnvironments()` (MongoDB mode) never reaches the routes (verified: 26 entries before and after an update with an empty map). Raised as an issue and fixed in its own PR, not inside Automata (AGENTS.md: no cleanup on the side). Game validation runs in both paths (#163), so the fix cannot open a hole. | Review A6 assumed the DB documents replace the map at runtime; today they do not. |
| 172 | Frontend tests use **Vitest + React Testing Library + jsdom** (dev dependencies), as AGENTS.md prescribes; canvas, WebGPU, xterm and Monaco are not rendered in tests. | No frontend test setup exists; `ci-checks.yaml` already runs `npm test --if-present`. |
| 173 | The **string table** lives in the frontend (`frontend/src/automata/i18n/en.ts`), keyed by catalogue ids and UI keys; a test checks that every catalogue id and every reason code has an English text. | The server sends codes (#166); only the client shows text. |
| 174 | Models are **GLB loaded by a small in-repo parser** (static meshes: positions, normals, vertex colours or palette UVs, indices). Placeholders built in code stand in until a model exists (#111). | #51 allows only GLB/PNG/SVG; no glTF library is in the repo. |
| 175 | **Ownership of writes in the server:** the main thread owns lobby metadata of unloaded worlds; once a world is loaded, its worker owns every write for it (metadata included) and the main thread forwards changes to it. Each worker has its own MongoDB client. | No two threads ever write the same world; no locks. |
| 176 | **Plan granularity:** Stage 1 is written to step level now; Stages 2–6 are written to task level and refined to step level at the start of each stage, against the code as it then exists. | Step-level detail for later stages would be stale before it is used. |

## 4. Architecture

```
┌──────────────────── browser ────────────────────┐
│ /game/:assignment  (React view, full area)      │
│  ├─ WebGPU renderer (main thread, layers)       │
│  ├─ terrain worker pool (density + meshing)     │
│  ├─ belt worker (advances belt items, #9)       │
│  └─ overlays (MUI): main menu, HUD, inventory,  │
│     build menu, machine panels, map, chat, …    │
└───────────────┬─────────────────────────────────┘
                │ WS /ws/game/:assignment  (auth frame, then binary)
┌───────────────▼─────────────────────────────────┐
│ backend (existing)                              │
│  websocket/GameHandler.ts                       │  JWT, assignment visible to
│  (proxy only; no automata-core import)          │  the user (A4), limits (B8)
└───────────────┬─────────────────────────────────┘
                │ internal WS + HTTP (bearer token)
┌───────────────▼─────────────────────────────────┐
│ automata-server (new service, port 3002)        │
│  main thread: hello check, lobby, routing       │──── MongoDB (automata_*)
│  WorkerPool ─ worker N: WorldRuntime(s)         │     or in-memory store (dev)
│               (tick, sim, AOI, persistence)     │
└─────────────────────────────────────────────────┘
```

### 4.1 Repository layout

| Path | Package | Content |
|---|---|---|
| `automata/core/` | `@learn-sdn-hub/automata-core` | Pure TypeScript, no Node or DOM APIs: protocol, fixed-point math, noise, terrain and biomes, meshing, generation of deposits, objects and ruins, catalogue (`src/catalog/`), grid and placement, simulation, catch-up. Used by server and frontend. |
| `automata/server/` | `@learn-sdn-hub/automata-server` | World server: internal WS/HTTP, lobby, worker pool, `WorldRuntime`, stores, jobs. |
| `automata/assets/` | — (not shipped) | Source art, `README.md` (conventions, #51), `CREDITS.md`, `tools/`. |
| `backend/src/websocket/GameHandler.ts` | backend | Proxy. |
| `backend/src/game/` | backend | `gameAccess.ts` (may this user open this game assignment), `validateGameAssignment.ts`, `AutomataServerClient.ts` (internal HTTP for the admin tab). |
| `backend/src/assignments/environments/automata.ts`, `backend/src/assignments/automata.md` | backend | The game assignment and its lab sheet. |
| `frontend/src/views/Game.tsx` | frontend | Route `/game/:assignment` (exists: WebGPU skeleton). |
| `frontend/src/components/assignments/GameAssignments.tsx` | frontend | Assignment list section with "Play". |
| `frontend/src/automata/` | frontend | `net/`, `render/` (exists), `workers/`, `input/`, `ui/` (exists), `audio/`, `assets/`, `i18n/`. |

Root `package.json` workspaces become `["backend", "frontend", "automata/core", "automata/server"]`.

## 5. Platform integration

- **Type.** `EnvironmentType` (`backend/src/Environment.ts`) gains `"game"`. The frontend schema (`frontend/src/hooks.ts`) parses types tolerantly (#163) and knows `"game"`.
- **Assignment file** (per-file convention of `backend/src/assignments/environments/`):

  ```ts
  export const name = "Automata";
  export const environment: EnvironmentDescription = {
    type: "game",
    description: "Automata: build an automated factory together",
    assignmentLabSheet: "../assignments/automata.md",
    assignmentLabSheetLocation: "backend",
    terminals: [],
    editableFiles: [],
    stopCommands: [],
  };
  ```

- **Loader validation** as #163, in `validateGameAssignment(file, env)`, called from `loadAssignmentEnvironments` and from `MongoDBPersister.LoadEnvironments`. Non-game types are untouched.
- **Deploy path.** `POST /api/environment/create` answers 400 for `type: "game"`. Game assignments never enter `Environment.activeEnvironments`, so playing never blocks deploying a lab.
- **Assignment list.** A section "Automata" lists game assignments with a "Play" button to `/game/:assignment` (`Assignments.tsx` already filters sections by type).
- **Lab sheet.** The game view shows it in a drawer through the existing `GET /api/environment/:environment/assignment`, with the Markdown/Mermaid rendering of `Environment.tsx` (imported, not copied).
- **Several game assignments** lead into the same worlds (#21, #25).

## 6. Access and connection

1. The browser opens `WS /ws/game/:assignment` and sends the existing text handshake `auth <jwt>` (`websocket/index.ts`).
2. `GameHandler` checks: the assignment exists and is `type: "game"`; it is in the user's **filtered assignment list** (the auth-provider chain of `GET /api/user/assignments`, extracted into one shared function, review A4). Otherwise: close with a reason code.
3. It opens the upstream WS to `AUTOMATA_SERVER_URL` + `internal/session` and sends the internal hello `{ token: AUTOMATA_INTERNAL_TOKEN, user: { id, username, role } }` from the verified JWT, never from browser input; the platform JWT has no id, so the username is the id (#179). The world server trusts only this hello.
4. **Proxy limits (review B8):** browser frames are buffered until the upstream is open (at most 64 KiB in total, then close); frames larger than 64 KiB close the connection (the shared `WebSocket.Server` keeps ws's default `maxPayload`, so the handler checks each frame); `bufferedAmount` above 1 MiB on either side closes both; either side closing closes the other. Frame types, refusal and close codes: #180.
5. Platform admins (`role: "admin"`) get moderation rights in every world (GDD section 4).

The internal token never reaches the browser or a log line (checked by grep in Stage 1).

## 7. Protocol

- **Framing:** binary WebSocket frames, little-endian, `u8` type tag + payload. Tags `0x00–0x3F`: control messages with a UTF-8 JSON payload, checked by guards in core. Tags `0x40–0xFF`: binary messages. Max frame 64 KiB. `Hello{protocolVersion}` first; a mismatch closes with a clear code.
- **Session phases:** *lobby* (main menu) → `EnterWorld{worldId}` → *in world* → `LeaveWorld` back to the lobby.
- **Lobby (control):** world lists (mine, public; at most 100 worlds each, #191), create world (settings, #45), join with code, enter world, world details and settings, invite codes, members (paged by 100, #191; kick, ban, unban, mute, unmute, roles; addressed by world-scoped member ids, #177), quit a world (#186), transfer ownership, delete and restore (#44), display name (#108, rules #190), user settings sync (#138). A session removed from its world (kick, ban, deletion) gets a Notice and stays in the lobby (#187).
- **In world (binary):** `Welcome`, `Move`, `PlayerStates` (10 Hz, quantized), `PositionCorrection`, `SubscribeRegions`, `RegionSnapshot`, `EntityAdded/Removed/Updated`, `ContainerView`, `Health`, `Ping`, `MachineState`, `NetworkState`, `BeltSnapshot`, `ActionResult{seq, code}`.
- **In world (control):** build, remove, configure, inventory moves, craft, gather, drop and pick up, team operations, chat and pings (#107), map markers, use item, respawn choice, go to player (platform admins, #228), give items (development flag, #227). From Stage 3 on, one control tag per subject with an `op` field (2026-12-10 Stage 3 refinement entry).
- **Positions:** `i32` in 1/256 m (fits the 16 384 m radius); yaw `u16`.
- **Rate limits:** build and interaction actions 10/s per player (counting actions, not entities, #52); chat and pings separately (#107); invite code redemption per user (#22).

## 8. World server

### 8.1 Process model

- **Main thread:** accepts the backend's connections, checks the hello, runs the lobby against the store, and routes in-world frames to the owning worker over a `MessagePort`. One session per user: a newer session replaces the older one (#181).
- **Worker pool:** `AUTOMATA_WORKERS` (default CPU count − 1, at least 1). A world loads into the least-loaded worker.
- **`WorldRuntime`** (one per loaded world): 20 Hz tick, simulation, occupancy, players and area of interest, persistence. No state shared between worlds. Write ownership per #175.

### 8.2 Lifecycle

`(none) → ACTIVE` on first enter; `ACTIVE → IDLE` after `AUTOMATA_IDLE_UNLOAD_MINUTES` (default 10) without players: state saved, `lastTickAt` and measured rates stored; `IDLE → ACTIVE` on enter, catch-up first (Stage 6). Deletion keeps a world 7 days for restore (#44); a daily job purges expired deletions. An optional lifetime (`AUTOMATA_WORLD_LIFETIME_DAYS`) is off by default.

### 8.3 Worlds, members and roles

World metadata (#48): id (generated), name, owner, visibility (#42), settings fixed at creation plus `generatorVersion` (#23, #45, review B5; the preset shown in lists is derived from them, #189), changeable settings (name, visibility, max players, building limits, items on death; #87, #139, #146), members with world-scoped member id (#177), world role and join time, admins with appointment time (#82), invite codes with creator, expiry and revoked flag (#26; at most 50 active, #191), bans by user id (#108), whose buildings were removed and when (#82, #245), mutes by user id (#250), chat switch (#107), deletion state. Members join with a code, or by entering a public world (#184); a member can quit, the owner only after a transfer (#186). A deleted world stays in its members' list with its purge time until the purge (#188). Limits: worlds per user (`AUTOMATA_MAX_WORLDS_PER_USER`, default 3), server caps for radius, players and buildings.

**B5, world parameter drift:** generation depends only on the stored settings and `generatorVersion`. A change to generation code bumps the version; existing worlds keep generating with their version's code path, or are migrated by a documented, deliberate step. Golden vectors per version pin this.

### 8.4 Persistence (#169)

MongoDB when `MONGODB_URL` is set, otherwise in memory (development and tests; lost on restart). Terrain, biomes, deposits, generated objects and ruins are **never stored**: they are functions of settings, seed and `generatorVersion`.

| Collection | Content |
|---|---|
| `automata_worlds` | metadata of 8.3 |
| `automata_profiles` | per user: display name (#108), synced settings (#138) |
| `automata_teams` | per world: solo and shared teams, roles, members with join times and display names (#27, #29, #81, #97, #242); a disbanded team stays without members |
| `automata_team_progress` | per team: obtained items (#74), completed phases with times (#81), partial deliveries (#68), ruin state (#90) |
| `automata_players` | per world and user: team, position, inventory, hotbar, suit slot, health (#147), map markers, explored-area mask (#106), looted containers (#73) |
| `automata_entities` | entities (#167) with kind, cell, rotation, team, builder (#36), config; ground piles (#140), dismantle and death crates (#89, #146) and planted saplings with planting time (#20, #41) as entities too; what a container holds and whose private one it is (#28); region key index; batched writes (≤ 2 s after a change) |
| `automata_sim_state` | per region: belt contents, machine buffers and progress, network storage; every 30 s and on unload |
| `automata_world_objects` | changes to generated objects (harvested trees, picked stones and branches, mined formations) |
| `automata_stats` | statistics of #170 (minute buckets with 24 h TTL, totals) |

### 8.5 Internal HTTP API

The session WebSocket of the proxy is `/internal/session` (#180). `GET /internal/health`; for the platform admin tab (Stage 6): `GET /internal/admin/worlds`, `POST /internal/admin/worlds/:id/{transfer,delete,restore}`. All need `Authorization: Bearer $AUTOMATA_INTERNAL_TOKEN`; the backend proxies them behind `AdminRoleMiddleware`. World owners and admins act in game, not through these routes.

## 9. World generation (core)

- **Determinism:** integer and fixed-point math only (Q16.16 noise inputs, `Math.imul` hashing); no `Math.sin/cos/pow/random` or float accumulation in anything the server checks, enforced by an ESLint `no-restricted-properties` rule over `src/terrain`, `src/gen`, `src/grid`, `src/sim` (review, smaller findings). Golden vectors per `generatorVersion`.
- **Terrain:** `density(x, y, z) → i32` on a 1 m lattice; surface heightfield by biome relief and the relief setting; caves as 3D tunnels and chambers below the surface; every cave system has a walkable entrance with room for a belt or pipe (#69); sea level 0 with terrain lowered towards the radius (#132); bedrock and ceiling (#168).
- **Biomes (#38, #71, #96):** biome map from the seed and the biome-size setting; each biome at least once, each within the distance bound of the spawn; spawn in grassland or forest.
- **Deposits:** per 64 × 64 m region, seeded Poisson-disc sampling; kinds, biomes, depths, purity distribution and density from catalogue section 2; flat extractor footprint; ids `dep:<rx>:<rz>:<i>`; spawn guarantees (#158).
- **World objects:** trees (leaf colour by biome), loose stones, branches, rock formations, wall formations in caves (#14, #19, #70), by biome and the surface-resources setting.
- **Ruins:** wrecks, vaults (at least 3 per biome within the bound, desert and tundra vaults in their hazard zones, #157), ancient seals; placement in catalogue section 10.
- **Hazard zones:** a function of biome and depth (#143).
- **Tests over sampled seeds and every size combination:** biome guarantees, cave entrances, spawn guarantees, vault counts, no spawn in water.

## 10. Client

- **Renderer:** raw WebGPU, a list of `RenderLayer`s (exists). Depth texture, recreated on resize (review). Positions relative to the camera, so float32 holds at 16 km (#91). Layers: terrain (triplanar colour by biome, slope and depth), water surface, world objects and ruins (instanced), entities (instanced per kind), belt items (instanced, #8), players, ghosts, sky with sun and ambient light from the day cycle (#100, #102), cave darkness with the player's light and lamps (#136). Room for custom WGSL and VFX (#111).
- **Terrain loading (review B7):** chunks of 32³; a selection rule loads the surface band around the player plus all chunks within a smaller radius of the player in every direction, not the full height range; a terrain worker pool (`min(4, hardwareConcurrency − 1)`); chunks prioritised by distance; budget ≤ 5 ms per chunk. Transferable buffers only.
- **Belts (#9):** a belt worker advances belt items for subscribed regions from `BeltSnapshot`s; machine and network state come from the server.
- **Assets (#51, #111, #174):** runtime files in `frontend/src/automata/assets/` through `import.meta.glob`; a Vitest test checks that every catalogue id has a model (or placeholder) and an icon, and every machine class an audio loop (#115).
- **UI:** MUI overlays; every text through the string table (#135, #173); status always icon plus colour (GDD section 15).
- **Audio (#114, #115):** Web Audio API with positional sources, volumes per category; file format chosen for the WebGPU browsers and added to #51 in Stage 6.
- **No WebGPU:** `NoWebGpu` (exists) names supported browsers. The main menu works without WebGPU; only entering a world needs it (#193).

## 11. Players

- **Movement:** capsule against the density field and the occupancy map (#104), walking 5 m/s, sprinting 8 m/s, jumping, wading and slow swimming (#105, #132); client prediction with `Move{seq}`. From the physics engine on (#261, #262), players and loose things live in one engine on both sides, with our movement rules on its character controller; the server checks moves with it and alone simulates loose things. Crouching while sprinting slides, and jumps out of slides chain (#265).
- **Server check:** accepts moves within speed and penetration tolerance, otherwise `PositionCorrection`; a density cache (LRU of sampled chunks) keeps it cheap (review B7); measures falls (#143); stops swimmers beyond the radius; knows the player's team for ruin doors (#90).
- **Health (#143–#149, #246–#249):** stored per player and world; falls and hazard zones; regeneration; healing items; death, the way back to the spawn after 5 s (a choice only once there are teleport beacons, #105) and the death crate per the world setting.
- **Inventory (#112):** 40 slots, 8 of them hotbar, plus the suit slot (#145); stacks per catalogue section 1.

## 12. Building and ownership

- **Grid:** 1 m cells, rotations 0–3; footprints, ports and costs from the catalogue.
- **Placement (#57, #58, #59):** ground variation ≤ 1 m under a footprint; foundations need nothing underneath, may sink partly; extractors snap to a free deposit (one per deposit, #72); nothing where a player stands (#104); world objects block or are collected (#39, #99).
- **Runs (#167):** belts and pipes between supports (#53, #55, #60), slope ≤ 1:2, vertical pieces 1–16 m; wires pole to pole, not through terrain, hand-wired to machines (#120); tower lines placed by dragging (#125).
- **Costs (#1, #4, #56, #61, #94):** paid on placement from the inventory, refunded on removal, overflow into a dismantle crate (#89).
- **Protection (#72, #98):** a building belongs to the team it was built for (#86) and stores its builder; only that team opens, configures or removes it; public containers are the exception for opening (#133); belts, pipes and wires connect only within a team; the world owner can remove anything except opening private containers (#24, #28); platform admins can view private containers (#31).
- **Limits (#87, #139):** per player, team and world, counted per entity (#167), piles included (#140).

## 13. Simulation (core, runs on the server)

- **Tick:** 20 Hz, integers only: amounts in milli-units, power in kW and kJ (GDD section 12), pressure in whole pascals (#151), positions in 1/256 m. Structure-of-arrays per entity kind. Interface: `tick()`, `applyCommand()`, `serializeRegion()`, `loadRegion()`, `checksum()`, `measureRates()`, `catchUp()`.
- **Catalogue in code:** `automata/core/src/catalog/` becomes authoritative in Stage 4 (#131); the catalogue document then points to it. Ratio identities of catalogue section 11 are core tests.
- **Solids:** belts as transport lines over runs (gap lists, O(1) per line per tick), tiers per #150, never boosted; splitters with filters, mergers; containers (private, team, public); item sink (#134); machines with buffers, progress, full-output stop (GDD section 11); speed 1–100 %, up to 250 % with speed upgrades, power by speed^1.6 from a fixed table (#118, #123); efficiency upgrades and harmonic cores (#123); extractors by deposit, purity and tier (#155); burner machines burn fuel at the same factors.
- **Power (#120–#123, #161):** grids as connected components of poles and wires; dispatch every tick (geothermal, fuel generators at equal load, batteries); the fuse trips the whole grid; power and priority switches; geothermal swing over 60 s.
- **Fluids and gases (#150, #151, #160):** networks as connected components carrying one content; capacity by the weakest pipe tier; gas throughput times pressure over 100 kPa; producers stop at their maximum pressure, consumers need a minimum, compressors move gas between networks; tanks and pressure tanks; fluid vent.
- **Topology:** incremental union-find, rebuild of the affected component on removal; contents split by volume.
- **Status and statistics:** working / starved / blocked / unpowered per machine; fill per belt and pipe; statistics per #170.

## 14. Progression

- **Unlocks (#18, #64, #74, #81):** per team; obtained items recorded on inventory changes; entry recipes unlock with the previous phase; items above the team's tier work at the team's tier (#141).
- **Engine (#63–#68, #79, #156):** one engine link per team; phases 1–5 count delivered quantities, phase 6 a held rate (sliding 60 s window, 10 minutes); the engine at the centre lights up per team.
- **Ruins (#73, #90):** door and wreck state per team, loot per player; puzzles: delivery, routing, power, pressure; the ancient seal (catalogue section 10).
- **Onboarding (#110):** recipe browser and crafting list over one recipe view, unlock tree, first-steps hints.

## 15. Catch-up

On unload a world stores measured per-entity rates over the last 60 s. On load, with `dt = now − lastTickAt` capped at `AUTOMATA_CATCHUP_MAX_DAYS` (default 14): build the production graph from measured rates, advance all inventories linearly to the next event (a buffer fills or empties, fuel runs out, a fuse would trip), recompute the affected subgraph and repeat; O(events), not O(ticks). A fuse that would trip stays tripped (#123). Day and night, and sapling growth, need no catch-up (#41, #100). Statistics per #170. Property test: for steady reference factories, catch-up matches the tick simulation within one craft cycle per buffer.

## 16. Moderation and administration

- **In game:** world owner and world admins per GDD section 4 (#46, #82): invite codes, kick, ban, remove everything a banned player built, chat mute and switch, world settings, transfer, delete and restore, from the main menu and from inside a world (#195); world overview with teams, phases, activity and statistics (#109).
- **Platform admins:** join any world for moderation, also full ones, without becoming members of private worlds (#184); world-admin rights in every world, and kick and ban against world admins and the owner, who stays owner (#185); a "Worlds" tab in `Administration.tsx` lists all worlds (owner, visibility, players, buildings, last activity) with transfer, delete and restore.

## 17. Configuration (documented in `README.md`)

| Variable | Where | Default | Purpose |
|---|---|---|---|
| `AUTOMATA_SERVER_URL` | backend | unset | e.g. `http://localhost:3002`; unset → game assignments say "not available" |
| `AUTOMATA_INTERNAL_TOKEN` | backend, server | — (required on server) | shared secret backend ↔ server |
| `AUTOMATA_PORT` | server | `3002` | internal HTTP/WS port |
| `MONGODB_URL` | server | unset | persistence; unset → in memory |
| `AUTOMATA_WORKERS` | server | CPUs − 1 | worker threads |
| `AUTOMATA_IDLE_UNLOAD_MINUTES` | server | `10` | unload empty worlds |
| `AUTOMATA_MAX_LOADED_WORLDS` | server | `50` | memory guard; at the cap the world empty longest unloads early, else `server.busy` (#183) |
| `AUTOMATA_MAX_WORLDS_PER_USER` | server | `3` | #44 |
| `AUTOMATA_MAX_WORLD_RADIUS` | server | `16384` | cap for the world size setting |
| `AUTOMATA_MAX_PLAYERS_PER_WORLD` | server | `64` | cap; the world default is 32 (#139) |
| `AUTOMATA_MAX_BUILDINGS_PER_WORLD` | server | `20000` | cap for the building limits (#139) |
| `AUTOMATA_DELETE_GRACE_DAYS` | server | `7` | restore window (#44) |
| `AUTOMATA_WORLD_LIFETIME_DAYS` | server | unset | optional automatic deletion, off by default (#44) |
| `AUTOMATA_CATCHUP_MAX_DAYS` | server | `14` | catch-up cap |
| `AUTOMATA_DEV_COMMANDS` | server | unset | `1` lets platform admins give themselves items from the in-world menu, for manual checks from Stage 3 on (#227); never set in production |

## 18. Deployment and CI

- **Local:** `automata/server` `npm run dev` (port 3002) next to backend (3001) and frontend (3000); Vite's existing `^/ws/.*` proxy covers `/ws/game/…`.
- **Images (#164):** `automata/server/Dockerfile` (repo-root context; starts ts-node directly, not through npm, so `docker stop` reaches the server's shutdown, #196); frontend and all-in-one images move to the repo-root context; the backend image is unchanged (#162). Like the other images, `automata-server` is built on branch pushes and PRs and pushed to `ghcr.io` only for release tags (#198).
- **Compose:** service `automata-server`, internal port only; the backend reaches it at `http://automata-server:3002`, the token comes from the shell.
- **Helm:** `deployment-automata-server.yaml` and `service-automata-server.yaml` (ClusterIP, never in the ingress), `automataServer.enabled`, 1 replica, token from a Kubernetes secret.
- **CI (review A2):** path filters gain `automata/**`; a job runs core and server tests, lint and type-check (`ci-checks.yaml` also the server's integration tests); frontend jobs also run on `automata/core/**` changes; `build-push-images.yaml` builds the `automata-server` image. Pushes to `feature/lax-trauty-automata` run both workflows.

## 19. Security

- The world server is internal only (token and network placement); the backend never forwards the JWT or browser-supplied identity.
- Membership is checked by the world server against its metadata (#48); the backend checks who may open the game at all (A4).
- Every action is validated on the server: bounds, occupancy, ownership, team, tier, limits, rate limits, frame size; malformed frames close the connection.
- Invite codes are unguessable (≥ 64 bits from a CSPRNG) and redemption is rate-limited (#22).
- Usernames are only shown where #108 allows; bans by user id; chat lives in memory only (#107).
- No secrets in logs; `CLAB_*`-style rules of AGENTS.md apply to the new token.

## 20. Testing

| Area | Where | What |
|---|---|---|
| core | `automata/core/test` (jest) | protocol round-trips and guards; noise, density, biome and generation golden vectors; generator guarantees over sampled seeds; mesher invariants; placement rules; belt throughput exactness per tier; recipe timing and ratio identities; power dispatch and fuse; fluid and gas conservation and pressure; catch-up vs. tick simulation; determinism (two simulations, identical checksums for 10 000 ticks) |
| server | `automata/server/test/unit`, `/integration` (`@shelf/jest-mongodb`) | hello and token; lobby operations and permissions; worker routing; lifecycle; persistence round-trips; rate limits |
| backend | `backend/test/unit` | `validateGameAssignment` (loader and DB path), `gameAccess`, `GameHandler` (mocked upstream: auth, A4, B8 limits, byte-identical forwarding), deploy rejection |
| frontend | Vitest + RTL (#172) | main menu, dialogs, inventory and build menus, string table and asset completeness; no canvas |
| manual | running stack | per stage, two users in two browsers, documented in the stage's review comment (#202) |

## 21. Budgets

- 60 fps at the default view distance on an integrated GPU (GDD section 15).
- Chunk generation and meshing ≤ 5 ms per chunk in a worker on average in every supported browser; the 95th percentile ≤ 5 ms in Chromium, best effort in Firefox, whose workers discard their compiled code every 5 s (#235).
- Tick ≤ 10 ms per world at 5 000 entities; the phase 6 reference factory (catalogue section 9) with its logistics fits under the 20 000 cap and the tick budget (#139), checked by the Stage 4 benchmark and again in Stage 5.
- Network ≤ 50 KB/s per client in a busy factory.

## 22. Stages

Each stage has its plan in `docs/superpowers/plans/2026-12-02-automata-stage-N-*.md`, is committed on `feature/lax-trauty-automata` and is reviewed through the comparison of its commits, with its description (gates, manual check, screenshots, numbers, AI usage) as a comment on issue 443 (#200, #202). The only PR is the final one from the feature branch. The placement follows #49, #64 and the GDD's "Fits stage" column; features added since #49 get a stage here (#117).

| Stage | Plan | Content |
|---|---|---|
| 1 | `…-stage-1-platform.md` | workspaces, CI and images (A1–A3), game type and loader (A6), proxy (A4, B8), world server, lobby: main menu, world creation, visibility, invite codes, world roles, kick and ban, limits, deletion, display names, string table, presence on a flat plane |
| 2 | `…-stage-2-world.md` | terrain, biomes, sea and lakes, caves, deposits, world objects, ruins (generation), hazard zones; chunk streaming (B7); movement, swimming and server check; day and night; map and minimap; settings menu |
| 3 | `…-stage-3-building.md` | inventory, gathering, crafting, tiers and unlocks, teams, protection, building with costs, supports and runs, drag placement, limits, crates, drops and containers, saplings, cosmetic pieces, health, chat and pings, go to player (#228), the development give command (#227), entity persistence, placeholder models and GLB loading; in vertical slices (#229) |
| 4 | `…-stage-4-solids.md` | catalogue in code, simulation core, belts, machines, extractors, speed and upgrades, status, statistics, engine link and phase 1 deliveries, ruin loot and delivery puzzles, alternative recipes, scanner, onboarding, belt worker, benchmark, first audio |
| 5 | `…-stage-5-networks.md` | power, fluids, gases, electric machines, tiers 2–6, suits and hazard damage, teleport beacons, power, pressure and routing puzzles, ancient seal, phases 3–6 and the final rate test |
| 6 | `…-stage-6-ops.md` | catch-up, lifecycle, world overview, platform admin tab, deletion jobs, Helm and compose, performance and accessibility pass, audio completion, optional weather |

Two plans of their own join the stages (2026-12-29): the **physics engine** with slides, before Stage 4 (#261, #262, #264, #265), and **vehicles**, after Stage 5 (#263).

**Schedule proposal** (about 17 weeks from 2026-12-02): Stage 1 to 2026-12-20, Stage 2 to 2027-01-17, Stage 3 to 2027-02-07, Stage 4 to 2027-02-28, Stage 5 to 2027-03-21, Stage 6 to 2027-03-31. **Parallel tracks** run beside the stages from Stage 2 on: art (models, textures, shaders, #111), audio (#114), UI overlays against the string table, and content entry into the catalogue code.

## 23. Risks

| Risk | Mitigation |
|---|---|
| Schedule: six stages in about 17 weeks | parallel tracks; step-level refinement at each stage start (#176); the plan's weekly check against the schedule table, reported in the stage's review comment |
| ts-node cannot compile the linked core, or ts-node in worker threads is too slow to start | Stage 1 Task 1 verifies first; fallback `tsc -b` (#165) |
| Client/server disagreement (float math) | fixed-point only in core, lint rule, golden vectors, checksums with resync |
| Terrain load at 16 km worlds | chunk selection rule, worker pool, server density cache (B7) |
| WebGPU on student machines | detection message, supported browsers named in the lab sheet |
| The physics engine (#261) replaces a tuned and tested movement, and the server needs terrain shapes around every player | a trial on our terrain first, with numbers for both engines, before anything is replaced (#264); the movement tests are carried over |
| Simulation cost of endgame factories | runs (#167), SoA, transport lines, benchmark in Stages 4 and 5 |
| Generator changes break existing worlds | `generatorVersion` and golden vectors (B5) |
| MongoDB-mode assignment bug (#171) gets fixed mid-project | game validation already runs in both paths |

## 24. Dependencies (AGENTS.md: agreement needed)

| Package | Workspace | Kind | Why |
|---|---|---|---|
| `ws`, `mongodb` | automata/server | runtime | already used by the backend |
| `ts-node`, `typescript`, `jest`, `ts-jest`, `@shelf/jest-mongodb`, ESLint set | automata/core, automata/server | dev | same versions as the backend |
| `@webgpu/types` | frontend | dev | already added |
| `vitest`, `@testing-library/react`, `jsdom` | frontend | dev | #172 |
| `@testing-library/dom` | frontend | dev | peer dependency of `@testing-library/react` (#194) |

A physics engine joins them (#261), in core, the server and the frontend: Jolt (`jolt-physics`, MIT) or Rapier (`@dimforge/rapier3d`, Apache-2.0), once the trial has compared them and the author has agreed to the package (#264).

No other new dependencies: noise, math, meshing, GLB parsing, protocol and audio are written in-repo.

## 25. AI usage (for the review comments and the final PR)

- **Tool category:** agentic coding CLI with repository access.
- **Use case:** design review, decision log, catalogue model, spec and plans.
- **Manual rework:** every game decision was taken by the author in chat; technical decisions #162–#176 were delegated and can be revisited.
- **What did not work:** the first belt and pipe sizing (#130) ignored that later tiers make earlier belts obsolete; an earlier claim that extractors fit their belts with 2.5× room was wrong for Mk2 (2×); review A6 assumed MongoDB assignments replace the map at runtime, which the code does not do (#171).
