# Automata Stage 6 — Catch-up, Operations and Polish Implementation Plan

> **Refine before execution (#176):** task-level plan; expand into steps at the start of the stage, against the code after Stage 5.

**Goal:** Worlds keep producing while nobody is online (catch-up on reload), world owners get the world overview, platform admins get a Worlds tab, deletion and restore run on schedule, the world server deploys with Docker Compose and Helm, and the game meets its performance, accessibility and audio targets.

**Spec:** sections 8.2, 8.5, 15–18, 21.
**Decisions covered:** #25 (no grading), #44 (jobs), #109, #114, #115, #137 (optional), #170 (catch-up statistics); spec budgets; review A2 (images).
**Depends on:** Stage 5 merged; vehicles and their plan (#263).
**Target:** 2027-03-31.

## Global constraints

- Catch-up never runs ticks one by one; it advances by events (spec section 15).
- Admin endpoints only behind `AdminRoleMiddleware`; the world server's internal API is reachable only from the backend.
- Destructive actions (delete, transfer) need confirmation in the UI and are logged with the acting user id.

## Review focus

- **Catch-up correctness:** catch-up vs. tick simulation over 10 simulated minutes for reference factories (linear chain, splitter tree, power-limited chain with batteries, fluid and gas chain, storage-full stop, fuel running out, a fuse that would trip): every buffer within one craft cycle.
- **Lifecycle:** a world reloaded after catch-up admits players only once catch-up is done; its duration is logged.
- **Operations:** `helm template` renders with the feature on and off; the server is never in the ingress; the token comes from a secret.

---

### Task 1: Catch-up (core and server)

`automata/core/src/sim/catchUp.ts`, `automata/server/src/world/WorldRuntime.ts`.

- `measureRates()` over the last 60 s stored on unload; on load, an event-driven piecewise-linear advance with subgraph recomputation (backpressure, power dispatch, network limits), capped at `AUTOMATA_CATCHUP_MAX_DAYS`; fuses that would trip stay tripped (#123); sapling growth and time of day need none (#41, #100).
- Statistics: totals and a "while you were away" summary, no minute buckets (#170).
- Property tests of the review focus.

### Task 2: World overview (#109)

For the world owner and world admins: teams and members, each team's phase and progress, last activity, team statistics. Usernames only where #108 allows.

### Task 3: Platform admin tab and jobs

Internal routes of spec section 8.5; `backend/src/routes/admin.ts` proxies; `frontend/src/views/Administration.tsx` gains a "Worlds" tab (`components/WorldsOverview.tsx`): owner, visibility, players, buildings, last activity; transfer, delete, restore. Jobs: purge after the grace period (from Stage 1), optional lifetime (#44), idle unload. Tests: admin-only access, jobs with fake timers.

### Task 4: Deployment

`helm/learn-sdn-hub/templates/{deployment-automata-server.yaml,service-automata-server.yaml}`, `values.yaml` (`automataServer.enabled`, image, resources, token secret reference, `MONGODB_URL`), backend deployment env (`AUTOMATA_SERVER_URL`, `AUTOMATA_INTERNAL_TOKEN` from the secret); `README.md` and `helm/learn-sdn-hub/README.md`. ClusterIP only, 1 replica. `helm template` with the feature on and off.

### Task 5: Performance and accessibility pass

- 60 fps at the default view distance on an integrated GPU with a phase 5 factory in view; chunk meshing ≤ 5 ms on average in every browser and at the 95th percentile in Chromium (#235); tick ≤ 10 ms at 5 000 entities; network ≤ 50 KB/s per client. Profile and fix; numbers in the review comment.
- Firefox's chunk-time tail (#234): first cheaper `biomeWeights` and density sampling, without changing their output (golden vectors); WebAssembly for the whole chunk path only after that, as its own decision under spec section 24. The 2026-12-11 "Chunk time" entries hold the profile and the benchmark method.
- fps with 1 000 buildings in view on an integrated GPU, by day and at night (#266); the 2026-12-29 Task 11 entry has a console snippet that places them. The first thing to look at is the light of lanterns: every pixel adds up the 32 nearest ones (`shaders/frame.wgsl`).
- Optional terrain LOD with skirts if the view distance needs it.
- Accessibility: status never by colour alone (icons everywhere), readable nights, key rebinding complete, UI scale with the browser zoom.

### Task 6: Audio completion (#114, #115)

The author's files for every category: footsteps per ground, tool hits and falling trees, positional loops per machine class including generators, pumps and the reactor, the belt loop, ambience per biome and caves, music, hurt and heal sounds; the file format for the WebGPU browsers added to #51; the asset test checks every machine class has its loop.

### Task 7: Optional — weather (#137)

Only if time remains: visual-only rain and snow by biome, off by a graphics setting.

### Task 8: Final verification

- All gates in all four workspaces; `helm template` both ways; images built from the repo root.
- Manual end to end in a deployed stack: two teams play from spawn to phase 2; a world left idle (short unload timeout) reloads with its storage filled by catch-up and the summary shown; the world owner sees the overview; a platform admin transfers and restores a world; the lab sheet names supported browsers.
- Review comment on issue 443 with gate output and the AI-usage note, as in every stage (#202). The final PR from the feature branch links the six stages' review comments (target and timing: the decision log's tracking-issue entry).

## Acceptance criteria

- Catch-up property tests green; admin operations and jobs work; the Helm chart renders; budgets met or gaps documented.
