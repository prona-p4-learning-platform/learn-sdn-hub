# Automata Stage 3 — Players, Teams and Building Implementation Plan

> **Refine before execution (#176):** task-level plan; expand into steps at the start of the stage, against the code after Stage 2.

**Goal:** Players gather (pick up stones and branches, fell trees, mine formations and deposits by hand), craft by hand and at the workbench, and place and remove buildings that cost resources, within teams that protect what they build. Health, death and respawn work. Containers, ground piles and crates hold items; saplings grow. Buildings persist and replicate to every player in range. Machines are still inert.

**Spec:** sections 8.4, 11, 12, 14 (unlocks), 7 (control messages).
**Decisions covered:** #1, #3, #4, #13, #16–#18, #20, #24, #27–#29, #31–#33, #36, #37, #39, #41, #47, #52, #53, #55–#61, #72, #74, #75, #77, #81–#83 (team parts), #84–#87, #89, #93, #94, #97–#99, #103, #104, #107, #108 (team names), #110 (crafting list), #112, #113, #133, #136, #140–#149, #153, #167, #174.
**Depends on:** Stage 2 merged.
**Target:** 2027-02-07.

## Global constraints

- The server is authoritative for every action; the client shows ghosts and predictions only.
- Entity, item and recipe definitions are data in core; this stage adds the tier 0–1 subset needed for gathering, hand and workbench crafting and placement (the full catalogue follows in Stage 4).
- Persistence writes are batched (≤ 2 s after a change); no database round trip on the hot path.
- A belt, pipe or wire run is one entity (#167).

## Review focus

- **Protection (#72, #98, #133):** no team opens, configures, removes or connects to another team's building; public containers open for everyone; the world owner's rights stop at opening private containers; platform admins view private containers read-only (#31). Pinned by server tests per case.
- **Team changes (#81, #86, #97):** joining, leaving, removal and disbanding move exactly what the decisions say (buildings, phases, private containers); dialogs say what will be lost (#68).
- **Item conservation:** placing, removing, crafting, dropping, picking up and dying never create or destroy items except where a decision says so (#99 voided stones; sinks later). Property test over random action sequences.
- **Occupancy consistency:** after any sequence of builds and removals the occupancy map equals a rebuild from the entity list (property test).

---

### Task 1: Items, inventory and tier 0–1 data (core)

`automata/core/src/catalog/{items.ts,recipes.ts,buildings.ts,tiers.ts}` (subset), `src/player/inventory.ts`. 40 slots with an 8-slot hotbar and a suit slot (#112, #145); stacks S100/S50/S10/S1; moves, splits and merges; item tiers and "works at the team's tier" (#141). Tests: stacking, moves, overflow.

### Task 2: Gathering and harvested state

Core rules and server actions: pick up stones and branches (#13); fell trees with the axe, dropping wood, saplings and resin (#103, #144); mine rock formations, wall formations and solid deposits by hand with tool tiers and times (#17, #19, #70, #84, #85, #103); `automata_world_objects` stores harvested objects; nothing respawns (#20); obtained items recorded per team (#74). Hold-to-mine progress on the client.

### Task 3: Crafting and unlocks

Hand recipes and workbench recipes in reach, instant (#16, #77, #153); a crafting list shared with the later recipe browser (#110); unlocks per team: items obtained, tiers 0 and 1 open (#18, #47, #64). Tests per rule.

### Task 4: Teams

`automata/server/src/world/Teams.ts`, `automata_teams`, `automata_team_progress`, control messages, UI `TeamDialog.tsx`.

- Solo team per player named after the display name (#29, #108); create, rename, invite a player in the world, accept (#46); roles owner, admins, members (#27); owner leaving picks a successor or a random admin takes over; without admins the team disbands (#33, #37); removing members (#97).
- Effects per #81 (phases), #86 (buildings stay), #93 (private containers), #148 (carried engine parts go with the player); ban effects (#82: leave the team, "remove everything this player built for their solo team").
- Join and leave dialogs say what will be lost (#68, #81).

### Task 5: Grid, placement and runs (core)

`src/grid/{cells.ts,occupancy.ts,placement.ts,runs.ts,supports.ts}`.

- Footprints, rotations, ports after rotation, from `src/catalog/shapes.ts` (#215–#217, #220); occupancy map by region.
- Placement on terrain (#57, #58), foundations without support (#59), ramps; objects under a footprint block or are collected, voided when the inventory is full (#39, #99); nothing where a player stands (#104); world radius, ceiling, water depth rule (#132).
- Supports 1–8 m carrying runs through their top cell (#216), stacking, ≤ 16 m apart, slope ≤ 1:2, vertical pieces 1–16 m (#53, #55, #60); runs along the grid axes with 90° turns at supports and ports (#226); runs as entities (#167); drag placement with automatic supports and total cost (#52, #61).
- Tests per rule with crafted terrain fixtures.

### Task 6: Building actions, costs and limits (server)

Build, remove, configure; costs from the inventory, refunds, dismantle crates (#1, #4, #56, #61, #75, #89, #94); building limits per player, team and world, adjustable by the world owner (#87, #139); rate limit 10 actions/s; protection rules of the review focus; the world owner's removal of anything (#24) and of a banned player's builds (#82).

### Task 7: Containers, piles, crates and saplings

Wooden chest and the placement of storage buildings from the catalogue subset; private, team and public settings (#28, #133, #142); platform admins read-only (#31); removing a private container (#32); ground piles by drop (G or drag), open to everyone, counting towards the starter's limit, occupying their cell (#140, #148); death and dismantle crates; planting saplings on natural ground, growth from planting time, team-owned trees (#41, #83).

### Task 8: Health, death and respawn

Falls from Stage 2's measurement and hazard zones (damage only; suits come in Stage 5) (#143); regeneration; salve via the hotbar and the right mouse button (#144); death, respawn after 5 s at the engine link (Stage 4) or the spawn, the death crate or keep-everything per world setting (#146, #149); health bar and warnings with icons; hurt and heal sound hooks (#147).

### Task 9: Chat and pings

Team chat and world chat in the world's memory only (last 100 per world); the owner switches world chat off; world admins mute; pings on the map and in the world; size and rate limits (#107).

### Task 10: Replication and persistence

Protocol: `SubscribeRegions`, `RegionSnapshot`, `EntityAdded/Removed/Updated`, inventory and container views; area of interest by 64 m regions; `automata_entities` batched by region; integration test: build, unload, reload → identical entities, occupancy, piles, crates and saplings.

### Task 11: Client build mode, HUD and models

`frontend/src/automata/build/{BuildMode.ts,Ghost.ts}`, `render/layers/EntityLayer.ts`, `render/gltf/glb.ts` (#174), `ui/{Hud.tsx,Hotbar.tsx,InventoryWindow.tsx,CraftingList.tsx,BuildMenu.tsx,ContainerWindow.tsx,ChatPanel.tsx}`.

- Build menu (Q), ghost with valid/invalid state and reason from the same core rules, R rotates, X removes, drag placement with cost preview and "stones lost" preview (#99).
- Placeholder models built in code for every tier 0–1 entry and icons rendered from them (#111); minimal GLB parser for the team's models, reading named child meshes for moving parts (#221) and the shared palette (#222); port collars placed at every port (#218); the avatar replaces the presence placeholder (#225); asset test of #51 (every catalogue id has a model or placeholder and an icon).
- Keys of #113; cosmetic pieces (walls, windows, roofs, stairs, railings, lamps as light sources, #136).
- Vitest: hotbar, inventory drag and drop, crafting list, build menu.

### Task 12: Verification

- All gates incl. server integration tests.
- Manual, two users in different teams: gather and craft stone tools, a workbench and a chest; build next to each other and fail to open or remove the other's buildings; share through a public container and a ground pile; die from a fall and recover the death crate; plant a sapling and see it grown after 10 minutes; join one team and check what moved; restart the server and find everything in place.

## Acceptance criteria

- Protection, team-change, conservation and occupancy tests green.
- The manual check passes and is documented.
