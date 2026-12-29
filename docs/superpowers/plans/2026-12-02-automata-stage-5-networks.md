# Automata Stage 5 — Power, Fluids, Gases and Tiers 2–6 Implementation Plan

> **Refine before execution (#176):** task-level plan; expand into steps at the start of the stage, against the code after Stage 4.

**Goal:** Power grids, fluid networks and gas networks work, and with them every electric machine, generator and tier 2–6 recipe. Teams play from phase 2 to the final rate test of phase 6: suits protect in hazard zones, teleport beacons shorten travel, the remaining ruin puzzles and the ancient seal open, and the engine wakes.

**Spec:** sections 13 (power, fluids, gases), 14, 21.
**Decisions covered:** #62, #67, #76, #92, #101, #105 (beacons), #119–#127, #143–#145 (hazard damage and suits), #150, #151, #154, #155, #160, #161; the remaining puzzles of catalogue section 10; phases 2–6 (#156).
**Depends on:** Stage 4 merged.
**Target:** 2027-03-21.

## Global constraints

- One network layer (connected components, incremental union-find, rebuild of the affected component on removal) shared by power, fluids and gases.
- Amounts in milli-units, power in kW and kJ, pressure in whole pascals (#151); no floating point in solvers.
- A network carries one content; connecting networks with different contents is refused at build time.
- Belts, pipes and wires connect only within a team (#98).

## Review focus

- **Conservation:** for fluids and gases, `produced − consumed − Δstored = 0` every tick (property test).
- **Fuse (#122, #123):** demand above generation plus battery discharge trips the whole grid; generators stop burning; reset at a generator, battery or power switch of that grid; trips again at once if still overloaded.
- **Topology:** removing a pipe or pole that splits a network distributes contents by volume; adding joins them (property test against a full rebuild).
- **Benchmark:** the phase 6 reference factory (catalogue section 9, 1 367 MW) runs within the tick budget and the entity cap (#139).

---

### Task 1: Network layer (core)

`automata/core/src/sim/networks/components.ts`: nodes from runs, ports and poles; stable component ids for replication. Property tests against full recomputation.

### Task 2: Power

`src/sim/networks/power.ts`, buildings from catalogue section 7.

- Poles and towers with ranges and wire counts; wires as runs pole to pole, not through terrain (#120, #125); hand wiring to machines; tower lines by dragging (#125); bare wires and insulator-carrying poles (#126).
- Dispatch every tick: geothermal (swing 50–150 % over 60 s, #119), fuel generators at equal load, batteries (600 MJ, 50 MW); fuse and switches (#122, #123); priority switch cuts its branch first.
- Generators: coal (solid fuel and water), geothermal on vents, fuel generator, gas turbine (≥ 200 kPa), resonance reactor (one cell and 300 m³ water per minute, #101).
- Power factors of speed and upgrades (#123); unpowered status.
- Tests: dispatch order, fuse cases, battery smoothing of one vent, fuel use by load, the ratio identities (one Mk2 coal extractor and one pump per two coal generators; refinery fuel).

### Task 3: Fluids

`src/sim/networks/fluids.ts`: water pumps on lakes, sea and wells; oil pumps; pipes T1 (tier 2) and T2 (tier 5, #160) as runs and vertical pipes; capacity by the weakest pipe (#150); tanks; fluid vent (#134); proportional sharing. Tests: conservation, bottleneck, tank fill and drain, a mixer with fluid input and output.

### Task 4: Gases

`src/sim/networks/gases.ts`: gas extractors (up to 100 kPa), pressure from stored volume, throughput = weakest pipe × pressure / 100 kPa (#151), producers stop at their maximum, consumers need their minimum (mixers 50 kPa, turbines 200 kPa), compressors between two networks (up to 600 m³/min at 100 kPa, up to 500 kPa), pressure tanks (up to 1 000 kPa); the vent takes gases. Tests: conservation, equalisation, compressor behaviour, starvation below minimum.

### Task 5: Electric machines and tiers 2–6

Constructor, assembler, foundry, mixer, manufacturer, refinery, electric smelter (#154), extractors Mk2–Mk5 (#155), tree farm (12 wood + 2 resin, #152); the by-product rule of the refinery (#92); entry recipes per phase (#64); the advanced scanner's ruin search (tier 3). Building on cave floors (#259): placement knows only the surface until then (`automata/core/src/grid/placement.ts`), and the deposits of tier 3 and up lie in caves. Placeholder models and icons for every new entry (#111). Tests: each tier's reference chain from catalogue section 9 at its per-minute rates.

### Task 6: Hazards, suits and beacons

Hazard damage in zones without the matching suit, warning with icon (#143); heat suit (tier 4 entry) and cold suit (tier 5 entry) in the suit slot, not protecting from a locked tier (#145, #141); medkit (#144); teleport beacons: powered, own team's beacons and the spawn, respawn choice (#105, #146).

### Task 7: Remaining puzzles, relics and the ancient seal

Routing puzzle (highland vaults), power puzzle (40–45 MW into the door, desert), pressure puzzle (gas chamber at 300–350 kPa, tundra), the ancient seal (concordite pickaxe, then 4 superconducting coils/min while 200–210 MW flow in, for 3 minutes); relics for phases 3–6 (#67).

### Task 8: Phases 2–6 and the final rate test

Phase quantities and relics (#156); phase 6 needs 20 concordite assemblies/min over a sliding 60 s window, held 10 minutes (#66); the engine wakes; world overview data for Stage 6 (current phase and progress per team).

### Task 9: Replication and UI

Protocol `NetworkState` (grid: capacity, demand, battery charge, fuse; fluid and gas networks: fill, flow, pressure in kPa); `ui/{PowerPanel.tsx,NetworkInspector.tsx,PoleWiring.ts}`; renderers for poles, towers, wires, pipes, tanks; map overlays for beacons, ruins and scanner hits (#106).

### Task 10: Benchmark and verification

- Benchmark: the phase 6 reference factory with its logistics and power plant; tick time and entity count in the review comment.
- All gates. Manual: a coal-powered tier 2 base that trips its fuse and recovers; geothermal with and without batteries; a refinery whose fuel backs up until a fuel generator or underclocking fixes it (#118); a compressed gas line feeding turbines; a team reaching the final rate test in a test world, using item grants that only exist with `AUTOMATA_DEV_COMMANDS=1` (spec section 17), so reviewers need not play 40 hours.

## Acceptance criteria

- Every resource kind usable in one factory; conservation, fuse and topology tests green.
- Phases 1–6 completable; benchmark within budget or the gap documented with a plan.
