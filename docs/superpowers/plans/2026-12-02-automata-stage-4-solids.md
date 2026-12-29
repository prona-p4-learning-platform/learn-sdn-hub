# Automata Stage 4 — Simulation, Solids and Progression Implementation Plan

> **Refine before execution (#176):** task-level plan; expand into steps at the start of the stage, against the code after Stage 3.

**Goal:** A fuel-driven factory works end to end: burner extractor → belt → furnace → belt → workbench parts and containers, splitters with filters, mergers, item sinks. The whole catalogue lives in code. Teams build an engine link, deliver phase 1 parts and unlock tier 2's entry recipes. Ruins give per-player loot and delivery puzzles. Machine status, speed settings, upgrades and the statistics panel work. The simulation runs on the server at 20 Hz; clients advance belt items locally.

**Spec:** sections 13, 14, 7 (binary messages), 21.
**Decisions covered:** #5, #8, #9, #63–#68, #73, #79, #80, #90, #110, #118, #123 (speed range, power curve for burner fuel, upgrades per kind), #124, #128, #129, #131, #134, #139, #150 (belts), #152, #155 (data), #156 (phase data); catalogue sections 1–10 as data.
**Depends on:** Stage 3 merged; the physics engine and its plan (#264).
**Target:** 2027-02-28.

## Global constraints

- The simulation is integer-only and deterministic: the same commands on the same state give bit-identical state.
- Structure-of-arrays storage per entity kind; core exposes `tick()`, `applyCommand()`, `serializeRegion()`, `loadRegion()`, `checksum()`, `measureRates()`.
- No per-item network traffic; belts travel as `BeltSnapshot`s (#9).
- From this stage on, `automata/core/src/catalog/` is authoritative; `catalogue.md` gets a pointer to it in the same commit (#131).

## Review focus

- **Determinism:** two independent simulations of a scripted factory give identical checksums every tick for 10 000 ticks.
- **Throughput exactness:** each belt tier delivers exactly its rate over one minute (#150); each recipe its per-minute rate; the ratio identities of catalogue section 11 pass.
- **Progression integrity:** a team cannot skip a phase; deliveries count for the link's team (#65, #68); engine parts and relics cannot be dropped or put into public containers (#141).
- **Performance:** tick ≤ 10 ms at 5 000 entities; the phase 6 reference factory with belts as runs fits the entity cap (#139). Benchmark numbers in the review comment.

---

### Task 1: Catalogue in code

`automata/core/src/catalog/*` (footprints, ports and wire anchors exist already in `shapes.ts`, #215–#220): every resource, item, tool, the boots (#265, open question 109), upgrade, machine, logistics and power building, building piece, recipe (incl. alternatives), engine phase, ruin and loot table of `catalogue.md`, with tiers, stacks, footprints, ports, costs and power. Tests: ratio identities (catalogue section 11), every recipe input is obtainable in its tier or earlier, entry recipes cost only earlier tiers (catalogue section 1), the reference factories of section 9 reproduce their raw inputs and power. `catalogue.md` gains the pointer.

### Task 2: Simulation skeleton

`src/sim/{Simulation.ts,commands.ts,stores.ts,checksum.ts}`: entity add/remove/configure as commands, SoA stores, region serialization, checksums per region.

### Task 3: Belts as transport lines

`src/sim/belts.ts`: runs joined into transport lines; gap lists in 1/256 m; O(1) amortised per line per tick; tiers per #150; insert and extract at ends and ports; splitting and joining lines on build and remove; vertical belts. Tests: exact throughput per tier, compression, backpressure, line split/join preserves items.

### Task 4: Machines, extractors, routing and storage

`src/sim/{machines.ts,extractors.ts,routing.ts,storage.ts,sinks.ts,speed.ts}`.

- Machines with buffers (two cycles in, one stack out), progress, full-output stop; recipe choice; furnace with fuel slot; burner extractor; fuel use by load.
- Speed 1–100 %, up to 250 % with speed upgrades; speed^1.6 from a fixed table; upgrade slots per machine kind; efficiency upgrade; harmonic core doubling output (#118, #123); items above the team's tier cannot be installed (#141).
- Extractor rate = base by tier × purity × speed (#155); one per deposit.
- Splitters (1 in, 3 out, item filters), mergers (3 in, 1 out), containers, item sink (#134).
- Status per machine (working, starved, blocked; unpowered from Stage 5).

### Task 5: Statistics

`automata/server/src/world/Stats.ts`, `automata_stats`, UI `StatisticsPanel.tsx`: produced and consumed per item per minute per team and for the world (#80, #170), sinks counted as consumed (#134).

### Task 6: Engine and phases

Engine link (one per team, four inputs, #65, #79); phase quantities from the catalogue (#156), stockpiled parts count (#66); phase completion unlocks the next tier's entry recipes (#64); phase 6's sliding-window rate check is implemented now and exercised in Stage 5; the engine at the centre lights up per team; respawn at the engine link (#146).

### Task 7: Ruins, loot and puzzles

Wrecks broken open with the required pickaxe; vault doors per team (#90); per-player loot containers (#73) with the loot tables of catalogue section 10; delivery puzzles (#6); relics and alternative recipes as unlocks; scanner (tier 1) pointing to deposits within 500 m; the advanced scanner's ruin search is wired in Stage 5 with tier 3.

### Task 8: Server integration and replication

`WorldRuntime` ticks the simulation; build/remove/configure become commands; `MachineState` on change; `BeltSnapshot` per subscribed region (budget ≤ 50 KB/s per client); `automata_sim_state` every 30 s and on unload; integration test: run a factory, unload, reload, state restored (the world pauses while unloaded until Stage 6's catch-up).

### Task 9: Client belt worker, machine panels and onboarding

`frontend/src/automata/workers/beltWorker.ts`, `render/layers/BeltItemLayer.ts`, `ui/{MachinePanel.tsx,RecipeBrowser.tsx,UnlockTree.tsx,Hints.tsx,EnginePanel.tsx}`.

- Belt worker advances items between snapshots; instanced belt item models (#8).
- Machine panel: recipe, buffers, progress, speed slider, upgrade slots, status with icon.
- Recipe browser and crafting list over one recipe view; unlock tree per tier; first-steps hints for tiers 0–1 that players can hide (#110).
- Status shown as icon plus colour.

### Task 10: First audio

`frontend/src/automata/audio/*`: Web Audio context, categories and volumes (#115), positional loops for extractors and furnaces, tool hits, UI sounds; placeholders until the author's files arrive (#114).

### Task 11: Benchmark and verification

- `automata/core/bench/tick.bench.ts`: 5 000 entities, and the phase 6 reference factory's entity count with belts as runs.
- All gates. Manual: two players in one team build the tier 1 chain, deliver 150 wired frames and 150 brick housings, unlock tier 2; a second team sees its own engine state; a vault's delivery puzzle opens for one team only.

## Acceptance criteria

- The phase 1 loop works end to end with two clients showing the same belts.
- Determinism, throughput, ratio and benchmark results documented.
