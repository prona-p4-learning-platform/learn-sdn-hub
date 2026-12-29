# Automata Stage 3 — Players, Teams and Building Implementation Plan

> **Refined on 2026-12-10 (#176)** against the code after Stage 2 (`96e1800`). The tasks are vertical slices (#229): each brings its core rules, server actions and UI together and ends with a browser check, as in Stage 2. Each task is broken into steps: failing tests → implementation → browser check → decision log → gates → commit. Numbers marked _starting value_ are proposals; each one goes into the decision log with the task that implements it, under "Proposed, awaiting confirmation".

**Goal:** Players gather (pick up stones and branches, fell trees, mine formations and deposits by hand), craft by hand and at the workbench, and place and remove buildings that cost resources, within teams that protect what they build. Health, death and respawn work. Containers, ground piles and crates hold items; saplings grow. Buildings persist and replicate to every player in range. Machines are still inert (#230).

**Spec:** sections 7 (control messages), 8.4, 11, 12, 14 (unlocks), 17 (configuration).
**Decisions covered:** #1, #3, #4, #13, #16–#18, #20, #24, #27–#29, #31–#33, #36, #37, #39, #41, #46, #47, #52, #53, #55–#61, #64 (tiers 0–1 open), #72, #74, #75, #77, #81–#87, #89, #93, #94, #97–#99, #103, #104, #107, #108 (team names), #110 (crafting list), #112, #113, #133, #136, #139–#149, #153, #167, #174, #215–#226 (models, ports, collars, avatar, held tools), #227–#230.
**Depends on:** Stage 2, verified (Task 8); its fps measurement on an integrated GPU does not block Stage 3.
**Target:** 2027-02-07.

## Global constraints

- Committed on `feature/lax-trauty-automata`, one commit per task (#202). Conventional Commits; English only. No push unless the author says so.
- The server is authoritative for every action; the client shows ghosts and predictions only. Every rule that both sides need (placement, reach, recipes, stacking, protection) lives in core and is called by both.
- `automata/core` stays free of Node and DOM APIs; positions are integers in 1/256 m, amounts integers. The determinism lint covers the new `src/grid/**`, `src/items/**` and `src/rules/**`.
- **Catalogue subset:** items, recipes and buildings of tiers 0–1 as data in `src/catalog/` (catalogue sections 2–4, 6 and 8), with the catalogue's costs. Stage 4 Task 1 completes the catalogue in code and makes it authoritative (#131). Ids follow `shapes.ts` (`BUILDING_IDS`).
- **Protocol version 3**, introduced in Task 1 and extended until Stage 3's last commit. In-world requests go by subject, one control tag each with an `op` field (2026-12-10 refinement entry): `Inventory` 0x34, `Gather` 0x35, `Craft` 0x36, `Build` 0x37, `Container` 0x38, `Team` 0x39, `Chat` 0x3A, `Player` 0x3B; the server answers with `Result{seq, code}` and pushes views. New binary messages from 0x47 on. Reason codes, never text (#166).
- **Persistence:** writes batched per world, at most 2 s after a change; no database round trip on the hot path. Players' records keep the 30 s save of Stage 2 for pose and explored area, and inventory, health and the like are written with the batch.
- A belt, pipe or wire run is one entity (#167).
- Generated objects keep their ids (`<kind>:<rx>:<rz>:<i>`, `gen/objects.ts`); `GENERATOR_VERSION` stays 1, and no golden vector changes in this stage.
- Rate limits: build and interaction actions 10/s per player, counting actions (#52); chat and pings separately (#107).
- New dependencies only as listed in spec section 24; GLB parsing stays in-repo (#174).
- Every UI text through the string table (#173).
- Gates at the end of every task, for each workspace it touches, quoted in the stage's review comment (#202): core and server `npm test`, `npm run lint`, `npm run type-check`, the server also `npm run test:integration`; frontend `npm run lint`, `npm test`, `npm run type-check`, `npm run build`; backend, if touched, `npm test`, `npm run lint`, `npm run type-check`.
- Browser checks in the desktop app's browser pane or headless Chromium over CDP on own ports 3100–3102, with the world server started with `AUTOMATA_DEV_COMMANDS=1` (#227). Run `ss -ltnp` first; never stop or touch the author's running stack.

## Review focus

- **Protection (#72, #98, #133):** no team opens, configures, removes or connects to another team's building; public containers open for everyone; the world owner's rights stop at opening private containers; platform admins view private containers read-only (#31). Pinned by server tests per case.
- **Team changes (#81, #86, #93, #97, #148):** joining, leaving, removal and disbanding move exactly what the decisions say (buildings, phases, private containers, carried items); dialogs say what will be lost (#68).
- **Item conservation:** placing, removing, crafting, dropping, picking up and dying never create or destroy items, except voided stones and branches (#99) and the dev give command (#227). Property test over random action sequences.
- **Occupancy consistency:** after any sequence of builds and removals, the occupancy map equals a rebuild from the entity list (property test).
- **Client and server agree:** the ghost's verdict and the server's use the same core function; collision with buildings is the same on both sides (#104).
- **Development flag:** without `AUTOMATA_DEV_COMMANDS=1` nothing in a world offers or accepts the give command (#227).

---

### Task 1: Items, inventory, solo teams and the HUD

**Files:**

- Create: `automata/core/src/catalog/{items.ts,recipes.ts,buildings.ts,tiers.ts}` (tier 0–1 subset: items with stack sizes S100/S50/S10/S1 and tiers; hand and workbench recipes; building costs and tiers; tool tiers of #17), `automata/core/src/items/inventory.ts` (40 slots, slots 0–7 the hotbar, one suit slot, #112, #145): add, take, move, split, merge, overflow, counts.
- Create: `automata/core/src/rules/teams.ts` (team names: the world name rules of #190; the solo team's default name from the display name, #29, #108).
- Modify: `automata/core/src/protocol/{control.ts,binary.ts,framing.ts,codes.ts,index.ts}`: protocol version 3; `Inventory` (0x34) with `op` move, split, drop (Task 6), give (#227); the server's `InventoryView` (binary 0x47: slots, hotbar selection, suit) after `Welcome` and after each change; `Welcome` carries the player's team id and the dev flag.
- Modify: `automata/server/src/store/{Store.ts,players.ts,MemoryStore.ts,MongoStore.ts,PortStore.ts}`: the player record gains `teamId`, `inventory`, `hotbar`, `suit`, `health` (Task 8 uses it); `automata_teams` with solo teams (#29): `{teamId, worldId, name, solo, members: [{userId, role, joinedAt}]}`; `automata_team_progress` with obtained items (#74).
- Create: `automata/server/src/world/{Teams.ts,Inventories.ts,Batch.ts}`: a player's solo team on their first visit; inventory requests; the batched writer (≤ 2 s).
- Modify: `automata/server/src/world/WorldRuntime.ts`, `automata/server/src/worker/worldWorker.ts`, `automata/server/src/config.ts` (`AUTOMATA_DEV_COMMANDS`), `README.md` (the flag).
- Create: `frontend/src/automata/ui/{Hud.tsx,Hotbar.tsx,InventoryWindow.tsx,GiveDialog.tsx}`, `frontend/src/automata/world/inventory.ts` (the client's view).
- Modify: `frontend/src/automata/net/GameConnection.ts`, `frontend/src/automata/ui/{WorldView.tsx,WorldMenu.tsx}`, `frontend/src/automata/input/FirstPersonControls.ts` (Tab, 1–8 and the wheel select the hotbar; synced key bindings gain `inventory`), `frontend/src/automata/i18n/en.ts`.

- [x] **Step 1:** Failing core tests: stacking per stack size; moves between any two slots, splitting and merging; adding with overflow returns the rest; the suit slot takes suits only; catalogue integrity (every recipe's items exist, every tier 0–1 building has a shape in `shapes.ts` and a cost); guards of `Inventory` and `InventoryView` round trips; team name rules.
- [x] **Step 2:** Failing server tests: a first visit creates a solo team named after the display name; inventory moves are checked (unknown slot, more than held → `Result` code); give is refused without the flag (`permission.denied`) and for non-admins, and counts as obtained with it (#227, #74); the record round trip including an old record without the new fields; the batch writes within 2 s.
- [x] **Step 3:** Failing frontend tests: the hotbar shows the selected slot and follows 1–8 and the wheel; Tab opens the inventory, dragging moves a stack and sends `Inventory{move}`; the give dialog shows only with the dev flag for platform admins.
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check: as a platform admin with the flag, give stones and wood, move and split stacks, reload and find them again; without the flag the menu has no give entry.
- [x] **Step 6:** Record the inventory, wire and team-record details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): items, inventory and solo teams`

### Task 2: Entities, region replication and the entity layer

The old Task 10, moved to the front (#229): every later task places, changes or removes entities through it.

**Files:**

- Create: `automata/core/src/grid/{cells.ts,entities.ts,occupancy.ts}`: entities `{entityId, kind, cell, rotation, teamId, builder, config}` (#36, #167), with runs as one entity (Task 5 fills in their shape); cells of a footprint after rotation, ports after rotation (`shapes.ts`, #215–#217); the occupancy map per 64 m region; region keys.
- Modify: `automata/core/src/physics/{world.ts,check.ts}`: buildings collide (#104) next to terrain and object colliders, foundations, ramps and machine tops walkable, wires not; harvested objects stop colliding (#205); the collider cache invalidates per 16 m cell on a change.
- Modify: `automata/core/src/protocol/*`: `SubscribeRegions` (binary 0x48, up to 768 m around the player, _starting value_), `RegionSnapshot` (0x49: the region's entities, harvested object ids, piles and crates; split under 64 KiB), `EntityAdded` (0x4A), `EntityRemoved` (0x4B), `EntityUpdated` (0x4C).
- Modify: `automata/server/src/store/*`: `automata_entities` (region key index) and `automata_world_objects` (harvested ids, saplings, piles, crates), both through the batch of Task 1.
- Create: `automata/server/src/world/{Entities.ts,Regions.ts}`: the world's entities and occupancy, loaded per region on demand; subscriptions; changes sent to subscribers of the region only.
- Modify: `automata/server/src/world/{WorldRuntime.ts,MovementCheck.ts}`: presence (`PlayerStates`, name labels) limited to the subscribed regions, which also stops name labels showing through rock from far away (2026-12-03 Task 6 entry).
- Create: `frontend/src/automata/render/layers/EntityLayer.ts`, `frontend/src/automata/render/entityModels.ts` (placeholder boxes from the footprints, coloured by kind, until Task 11), `frontend/src/automata/world/entities.ts` (the client's entities and occupancy per region).
- Modify: `frontend/src/automata/render/ChunkManager.ts` (subscribe as regions come into view), `frontend/src/automata/world/movement.ts` (prediction against buildings), `frontend/src/automata/render/layers/ObjectLayer.ts` (harvested objects hidden), `frontend/src/automata/ui/WorldView.tsx`.

- [x] **Step 1:** Failing core tests: footprint cells and ports for every building and rotation (against `shapes.ts`); occupancy add, remove and lookup across region borders; collision with a placed foundation (stand on it, bump into a wall, walk through a wire); a harvested tree no longer collides; snapshot encode/decode and splitting under 64 KiB for a full region.
- [x] **Step 2:** Failing server tests: an entity inserted through the runtime reaches subscribers of its region and nobody else; a subscription sends the snapshot first; unload and reload give the same entities and occupancy (integration); the movement check stops a player at a building; presence only within the subscribed regions.
- [x] **Step 3:** Failing frontend tests: the entity store applies snapshot, added, updated and removed in order; the entity layer draws one instance per entity; prediction collides with a placed entity.
- [x] **Step 4:** Implement, with a server test helper that places entities directly (building itself comes in Task 4).
- [x] **Step 5:** Browser check, two users, with entities placed by the helper behind the dev flag: both see them, walk on a foundation and bump into a wall without corrections; walking 1 km away and back unloads and reloads them; the other player's label disappears behind distant rock.
- [x] **Step 6:** Record the entity record, wire and subscription details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): entities, region replication and the entity layer`

### Task 3: Gathering, harvested state, crafting and unlocks

**Files:**

- Create: `automata/core/src/rules/{gathering.ts,crafting.ts,unlocks.ts,reach.ts}`:
  - reach 5 m for picking up, mining, felling and opening (_starting value_);
  - pick up stones and branches (#13); fell trees with the axe in 6 s, dropping 6 wood, 1 sapling (a second at 50 %, from the object id's hash) and 1 resin (#103, #144, catalogue section 2); rock formations 15 stone, wall formations 10 of their ore, deposits endless (#40), at 2 s per item and −25 % per tool tier above the minimum, at least 1 s (#17, #85, #103); solid deposits only (#84, #93);
  - hand and workbench recipes, the workbench in reach (#16, #110, #153), instant (#77);
  - unlocks per team: items obtained (#74), tiers 0 and 1 open (#64); items above the team's tier work at the team's tier (#141).
- Modify: `automata/core/src/protocol/*`: `Gather` (0x35: `op` pickUp, start, stop on a target id), `Craft` (0x36: recipe id and count), the server's `GatherProgress` (binary 0x4D) and `Unlocks` (control, after `Welcome` and on changes).
- Create: `automata/server/src/world/{Gathering.ts,Crafting.ts}`; `Teams.ts` records obtained items.
- Create: `frontend/src/automata/ui/{CraftingList.tsx,GatherProgress.tsx}`, `frontend/src/automata/input/interaction.ts` (aiming at an object or entity within reach, E and the held left button, #113).
- Modify: `frontend/src/automata/render/layers/ObjectLayer.ts` (felled trees and mined formations disappear), `frontend/src/automata/ui/{Hud.tsx,InventoryWindow.tsx}` (the crafting list beside the inventory), `frontend/src/automata/i18n/en.ts`.

- [x] **Step 1:** Failing core tests: yields and times per object and tool tier; a stone pickaxe cannot mine copper-tier walls of a higher tier, better tools are faster down to 1 s; recipes need their inputs and, for workbench recipes, a workbench in reach; unlock rules; reach at the edge.
- [x] **Step 2:** Failing server tests: picking up a stone moves it into the inventory and every subscriber stops seeing it; felling takes 6 s of held progress and resets when the target changes; mining a formation empties it after its total; a full inventory refuses a pick-up (`inventory.full`) and stops mining; nothing respawns after unload and reload (#20); crafting takes the inputs and gives the output, refused when locked; obtained items persist per team.
- [x] **Step 3:** Failing frontend tests: the crafting list shows hand recipes, workbench recipes only near a workbench, locked ones greyed with what unlocks them; aiming at a stone and pressing E sends `Gather{pickUp}`; holding the button shows progress.
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check, two users: one picks up stones and branches and the other sees them vanish; craft a stone axe and pickaxe; fell a tree and mine a rock formation; leave and re-enter, the harvested objects stay gone.
- [x] **Step 6:** Record the gathering, crafting and unlock details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): gathering, crafting and unlocks`

### Task 4: Placement, costs, limits, protection and build mode

**Files:**

- Create: `automata/core/src/grid/placement.ts`: ground variation ≤ 1 m under a footprint, snapping to the lowest point (#57, #58); foundations without support, partly but not completely in the terrain, ramps (#59); extractors snap to a free deposit, one per deposit (#72, #230); trees and formations block, stones and branches are collected or voided (#39, #99); nothing where a player stands (#104); the world radius, the build ceiling and the water rule (#132); reach 24 m (#52, _starting value_). One verdict function with a reason code, used by the ghost and the server.
- Create: `automata/core/src/rules/{costs.ts,protection.ts,limits.ts}`: costs from the catalogue (#1, #56), refunds of 100 % (#4), the dismantle crate for what does not fit (#89, #94); protection of the review focus (#24, #72, #98, #133); building limits per player, team and world (#87, #139), counted per entity (#167).
- Modify: `automata/core/src/protocol/*`: `Build` (0x37: `op` place, remove, configure), reason codes `build.*`, `limit.*`, `protected`.
- Create: `automata/server/src/world/Building.ts`: place, remove and configure with cost, refund, limits, protection, the 10/s rate limit; the world owner removes anything (#24) and a banned player's buildings (#82, Task 7 adds the ban hook).
- Create: `frontend/src/automata/build/{BuildMode.ts,Ghost.ts}`, `frontend/src/automata/ui/BuildMenu.tsx`: Q opens the menu of placeable buildings (#230); the ghost shows valid or invalid with the reason, R rotates, X removes (#7, #113), the cost and the "stones lost" preview (#99).
- Modify: `frontend/src/automata/input/FirstPersonControls.ts` (build keys), `frontend/src/automata/ui/{Hud.tsx,WorldView.tsx}`, `frontend/src/automata/i18n/en.ts`.

- [x] **Step 1:** Failing core tests, per rule with crafted terrain fixtures: slopes over 1 m refused; foundations sinking partly accepted, fully refused; a tree under the footprint refused, stones collected and the overflow counted; a player's capsule blocks; the extractor needs a free deposit; outside the radius or above the ceiling refused; costs, refunds and crate overflow; protection per case (own team, other team, public container, world owner, platform admin); limits.
- [x] **Step 2:** Failing server tests: placing pays the cost in the same step and removing refunds it, overflow into a crate (#94); another team's building cannot be removed or configured; the world owner removes it; limits refuse at the cap and lowering a limit removes nothing (#87); the 11th action in a second is refused; property tests for item conservation and occupancy consistency over random place and remove sequences.
- [x] **Step 3:** Failing frontend tests: the build menu lists the placeable buildings with costs and greys those the inventory cannot pay; the ghost turns invalid with the core's reason; R rotates the ghost; X on an own building sends `Build{remove}`.
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check, two users in their solo teams: place a workbench and craft at it; give bricks (#227) and place foundations on a slope and on flat ground; the other player cannot remove them; remove one with a full inventory and find the dismantle crate; place a furnace and a burner extractor on a deposit (inert, #230). *(2026-12-18, Task 4 part 2 entry: done but for the workbench, the furnace and a slope, which unit tests cover; the extractor, foundations, protection and the crate were checked live.)*
- [x] **Step 6:** Record the placement, cost and limit details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): placement, costs, protection and build mode` *(two commits, as decided on 2026-12-18: `feat(automata): placement, costs, protection and limits` and `feat(automata): build mode, ghost and build menu`.)*

### Task 5: Supports, runs and drag placement

**Files:**

- Create: `automata/core/src/grid/{supports.ts,runs.ts,drag.ts}`: supports 1–8 m on terrain or foundations, stacking, carrying their run at N − 0.5 m (#53, #55, #60, #216); runs along the grid axes with 90° corners at supports and ports, pitched up to 1:2 (#226), at most 16 m between anchors (#60, #167); vertical belts 1–16 m; drag placement with automatic supports and the total cost, paid in full or refused (#52, #61, #94); runs connect only to the own team's ports (#98).
- Modify: `automata/core/src/grid/{entities.ts,occupancy.ts}` (a run occupies its row of cells), `automata/core/src/protocol/*` (`Build{op: drag}` with the path's anchors).
- Modify: `automata/server/src/world/Building.ts` (drag, removing part of a run: its share refunded, the rest split into two runs, #75).
- Modify: `frontend/src/automata/build/{BuildMode.ts,Ghost.ts}` (drag from port or support to a point, the ghost of supports and the run, the total cost), `frontend/src/automata/render/entityModels.ts` (belt, corner and support placeholders, port collars at every port, #218).

- [x] **Step 1:** Failing core tests: support heights and stacking; a run from a furnace's output port to a support 16 m away is level and valid, 17 m is not; slopes over 1:2 refused; corners only at supports and ports; automatic supports every ≤ 16 m on a long drag; the drag's total cost; a run into another team's port refused.
- [x] **Step 2:** Failing server tests: a drag is paid in full or refused; removing the middle of a run refunds that part and leaves two runs, removing the stretch takes all of it (#238); removing a support or a machine leaves its runs (#239); the run counts as one building (#167); occupancy property test extended to runs.
- [x] **Step 3:** Failing frontend tests: after the first click the ghost shows the supports, the run and the total cost; the second click sends one `Build{drag}`; R flips the corner's direction and the right button cancels (#236); the wheel sets the height of supports and vertical belts (#237); a tap on X removes a metre, holding it the stretch (#238).
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check: give copper sheets and wood (#227); drag a belt from a burner extractor over two automatic supports to a furnace; walk on a belt on the ground; remove part of it.
- [x] **Step 6:** Record the support and run details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): supports, runs and drag placement`

### Task 6: Containers, ground piles, crates and saplings

**Files:**

- Create: `automata/core/src/rules/containers.ts`: the wooden chest's 16 slots; private, team and public (#28, #133, #142); who opens, takes and configures (#24, #31, #32, #72); ground piles of up to 40 stacks, a full pile starting a new one in the next free cell (#140, #148), counting towards the starter's limit; dismantle and death crates (#89, #146), gone when empty; engine parts and relics never into piles or public containers (#141).
- Create: `automata/core/src/rules/saplings.ts`: planting on natural ground only, leaf colour by biome, grown after 10 minutes from the planting time (#41), the grown tree belonging to the planting team (#72, #83) and felled like a generated one.
- Modify: `automata/core/src/protocol/*`: `Container` (0x38: `op` open, close, take, put, setAccess), `Inventory{op: drop}` (G and dragging out, #140), the server's `ContainerView` (binary 0x4E).
- Create: `automata/server/src/world/Containers.ts`; `Entities.ts` and the store hold piles, crates and saplings as entities in `automata_entities` (2026-12-28 Task 6 entry; the plan had `automata_world_objects`).
- Create: `frontend/src/automata/ui/ContainerWindow.tsx` (with the access setting for the owning team, read-only for platform admins on private ones); `frontend/src/automata/render/entityModels.ts` gains piles, crates and saplings.

- [x] **Step 1:** Failing core tests: access per setting and role; pile splitting at 40 stacks; crates vanish when empty; engine parts refused for piles and public containers; saplings refused on foundations, grown exactly at 10 minutes.
- [x] **Step 2:** Failing server tests: two players share through a public chest and a pile; a private chest refuses the team owner and the world owner but lets a platform admin look without taking (#31); removing a private chest destroys its contents (#32); a sapling planted before unloading has grown after reloading 10 minutes later (#20, #41); a gathering step that does not fit drops into a pile at the player's feet and stops gathering (#240); item conservation property test extended to containers and piles.
- [x] **Step 3:** Failing frontend tests: the container window moves stacks both ways and shows the access setting only to the owning team; G drops the selected hotbar stack.
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check, two users: a public chest and a pile shared; a private chest refused; plant a sapling first, and fell the grown tree 10 minutes later (growth runs on the server's clock; the client's day offset does not touch it). *(2026-12-28, Task 6 part 2 entry: done, with a platform admin as a third player.)*
- [x] **Step 6:** Record the container, pile and sapling details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): containers, ground piles, crates and saplings` *(two commits, as for Tasks 4 and 5: core and server, then the browser part)*

### Task 7: Teams

**Files:**

- Create: `automata/core/src/rules/teamChanges.ts`: what joining, leaving, removal and disbanding move (#33, #37, #47, #81, #86, #93, #97, #148), as a pure function from the before state to the after state, used by the server and by the dialogs' "what will be lost" (#68).
- Modify: `automata/core/src/protocol/*`: `Team` (0x39: `op` rename, invite, accept, decline, leave with successor, remove, setRole; no create, #242), the server's `TeamView` (0x3D, control).
- Modify: `automata/server/src/world/Teams.ts` (invites to players in the world, valid for 5 minutes while both stay, _starting value_; roles owner, admins, members, #27; succession, #33; disbanding, #37); `automata/server/src/lobby/Lobby.ts` (a ban leaves the team as a normal leave and offers removing the banned player's solo-team buildings, #82).
- Create: `frontend/src/automata/ui/{TeamDialog.tsx,TeamInvite.tsx}`; the world menu gains Team.

- [x] **Step 1:** Failing core tests of `teamChanges` per case: join, leave as member, admin and owner with and without a successor, removal, disbanding with a second engine link (no engine links yet in Stage 3: the rule is tested with fixtures), carried engine parts go with the player (#148).
- [x] **Step 2:** Failing server tests: an invite reaches only that player and expires; joining keeps the solo team's buildings with the solo team (#86, #93); leaving gives the solo team the completed phases (#81; fixtures); a private chest stays its former owner's to open (#93); the ban hook.
- [x] **Step 3:** Failing frontend tests: the team dialog lists members and roles; the leave dialog names what will be lost and asks an owner for a successor.
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check, two users: invite and join; build together; leave and see the buildings stay with the team; rejoin; disband. *(2026-12-28, Task 7 part 2 entry: done, with the world's owner as a third player.)*
- [x] **Step 6:** Record the team details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): teams` *(two commits, as for Tasks 4 to 6: core and server, then the browser part)*

### Task 8: Health, death and respawn

**Files:**

- Create: `automata/core/src/rules/health.ts`: 100 HP; falls over 5 m cost 10 HP per metre, none into water (#143); hazard zones 5 HP/s without the matching suit (#143, #145, #149); regeneration 0.5 HP/s after 10 s without damage (#144); the salve heals 40 HP in 1 s (#144); death at 0 HP, respawn after 5 s at the world spawn (engine links in Stage 4, #146).
- Modify: `automata/server/src/world/MovementCheck.ts` (the fall height it already measures), `automata/server/src/world/WorldRuntime.ts` (health per tick, the death crate or keep everything per world setting, #146), `automata/core/src/protocol/*` (`Player` 0x3B: `op` useItem; no respawn, #246; the server's `Health` binary 0x4F).
- Create: `frontend/src/automata/ui/{HealthBar.tsx,DeathScreen.tsx,HazardWarning.tsx}`; right mouse button uses the selected item (#144); the death crate marked on the map (#146); hurt and heal sound hooks without sounds yet (#147).

- [x] **Step 1:** Failing core tests: fall damage at 5, 6 and 20 m and into water; zone damage with and without a suit, and with a suit from a locked tier (#141); regeneration timing; salve.
- [x] **Step 2:** Failing server tests: a fall kills; the death crate holds the 32 non-hotbar slots and the suit and hotbar stay (#146); keep everything keeps all; respawn after 5 s at the spawn; health survives leave and re-entry.
- [x] **Step 3:** Failing frontend tests: the health bar follows `Health`; the death screen counts down; the hazard warning shows in a zone.
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check: jump from a cliff, die, respawn and recover the death crate from the map marker; heal with a salve. *(2026-12-28, Task 8 part 2 entry: done, from stairs instead of a cliff, and with a hazard zone.)*
- [x] **Step 6:** Record the health details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): health, death and respawn` *(two commits, as for Tasks 4 to 7: core and server, then the browser part)*

### Task 9: Chat, pings and going to a player

**Files:**

- Modify: `automata/core/src/protocol/*`: `Chat` (0x3A: `op` say to team or world, ping a spot; the server's `ChatMessage` and `Ping`), `Player{op: goTo}` (#228); size and rate limits (_starting values_ in the 2026-12-10 refinement entry, #107).
- Create: `automata/server/src/world/Chat.ts` (the last 100 messages per world in memory only; the owner switches world chat off; world admins mute, #107, through the lobby's `Mute` and `Unmute`, since a mute is stored, #250); `WorldRuntime.goTo` (platform admins only, the nearest free spot within 3 m of the player, #228).
- Create: `frontend/src/automata/ui/ChatPanel.tsx` (T opens it, #113); pings on the map and in the world; "Go to" in the presence list for platform admins.

- [x] **Step 1:** Failing core tests: guards, length limits.
- [x] **Step 2:** Failing server tests: team chat reaches the team only; world chat off refuses; a muted player is refused; the rate limit; go to player refused for others, and lands a platform admin beside the target without a correction.
- [x] **Step 3:** Failing frontend tests: T opens the chat and sends; a ping shows on the map; "Go to" only for platform admins.
- [x] **Step 4:** Implement.
- [x] **Step 5:** Browser check, two users plus a platform admin: chat in both channels, ping, mute; the admin goes to a player in a cave.
- [x] **Step 6:** Record the chat details in the decision log.
- [x] **Step 7:** Gates (core, server incl. integration, frontend). **Commit** `feat(automata): chat, pings and going to a player` *(two commits, as for Tasks 4 to 8: core and server, then the browser part)*

### Task 10: Models, icons, avatar and cosmetic pieces

**Files:**

- Create: `frontend/src/automata/render/gltf/glb.ts` (#174): a minimal GLB parser for meshes, named child nodes and their transforms (#221), the shared palette's UVs (#222).
- Modify: `frontend/src/automata/render/entityModels.ts`: placeholders built in code for every tier 0–1 building and item (#111), with port collars (#218); a model from `automata/assets` replaces its placeholder where one exists.
- Create: `frontend/src/automata/render/icons.ts`: icons rendered from the models (#111, #224) until the author's PNGs exist.
- Modify: `frontend/src/automata/render/layers/PresenceLayer.ts`: the avatar of #225 instead of the presence placeholder; held tools in first person (#225) and on the avatar (#256, `held` in core's `PlayerState` and on the server).
- Cosmetic pieces of #136 (walls, roofs, stairs, railings, lanterns as light sources in caves and at night); railings, roofs and lanterns block only where one sees them (#254, core's `shapeBoxes`).
- Test: the asset test of #51 (every catalogue id of tiers 0–1 has a model or placeholder and an icon); the parser against a small GLB fixture.

- [x] **Step 1:** Failing frontend tests: the parser reads the fixture's meshes, nodes and palette UVs; the asset test.
- [x] **Step 2:** Implement.
- [x] **Step 3:** Browser check: every placeable building with its model or placeholder and collars; icons in the hotbar and inventory; the avatar and held tools; lanterns light a cave.
- [x] **Step 4:** Record the model details in the decision log.
- [x] **Step 5:** Gates (frontend). **Commit** `feat(automata): models, icons, avatar and cosmetic pieces` *(after a commit for core and the server, #254 and #256, and a fix for players caught beside an edge; lanterns and railings standing on natural ground, #258, follow in their own)*

### Task 11: Verification

- [x] **Step 1:** All gates in the four workspaces.
- [x] **Step 2:** Persistence across a restart (integration test): build, harvest, fill containers, drop piles, plant saplings, die; restart the world server with MongoDB; everything is in place, entities, occupancy, piles, crates, saplings, inventories and health.
- [x] **Step 3:** Manual check, two users in different teams and a platform admin, on an own stack:
  - gather and craft stone tools, a workbench and a chest;
  - build next to each other and fail to open or remove the other's buildings;
  - share through a public container and a ground pile;
  - die from a fall and recover the death crate;
  - plant a sapling and see it grown after 10 minutes;
  - join one team and check what moved;
  - restart the server and find everything in place.
- [x] **Step 4:** Numbers for the review comment: bytes per second per client in a world with 1 000 buildings; time of a full region snapshot; fps with 1 000 buildings in view (left to Stage 6, #266).
- [x] **Step 5:** Update the decision log's "Where things stand", ask the author again whether to change the build keys (Q, R, X, right click; Task 4 part 2 entry) and whether v1 gets traversal gear (open question 93) and a physics engine (open question 107), tick this plan's boxes, and draft the review comment for issue 443 (gates, manual check, screenshots, numbers, AI usage; spec section 25) for the author to post. **Commit** `docs(automata): stage 3 verification` (if docs changed)

## Acceptance criteria

All met (2026-12-29 Task 11 entry).

- Protection, team-change, conservation and occupancy tests green.
- The ghost and the server agree on every placement (same core function), and the movement check collides with buildings on both sides.
- The manual check passes and is documented.
- Without `AUTOMATA_DEV_COMMANDS=1` no world offers the give command.
