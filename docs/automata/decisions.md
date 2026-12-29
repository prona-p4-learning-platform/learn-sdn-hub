# Automata — Decision Log

Decisions taken while reviewing the Automata spec of 2026-11-13 and its stage plans (replaced on 2026-12-02, kept in git history; the current spec is `docs/superpowers/specs/2026-12-02-automata-design.md`). The spec, the stage plans and the game design document are updated from this log. Newest entries at the bottom.

Status: **decided** = confirmed by the author; **proposed** = suggested in review, not confirmed yet; **open** = needs a decision.

## 2026-11-26 — Plan review

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 1 | Building cost | Building costs resources. | Player inventory, inventory protocol messages, take/put between player and containers/machines. The server checks and deducts the cost in the same step as placing. Stage 3 builds the mechanism with placeholder costs; Stage 4 sets the real costs once intermediate items exist. Catch-up gains value, because offline production pays for building. |
| 2 | Getting started | **Superseded by #13.** (Was: every player starts with a lowest-tier pickaxe and axe without durability.) | — |
| 3 | Inventory | Per player. A group shares through containers on its plot. | `automata_players.inventory` stays; sharing needs no extra mechanism. |
| 4 | Refund | Removing a building refunds 100 % of its cost. | — |
| 5 | Learning focus | Resource management and bottlenecks. | UI shows per-machine status (working / starved / blocked / unpowered), belt and pipe fill, and a production statistics panel (produced vs. consumed per resource, so metrics go beyond sink deliveries). Recipes use deliberate ratios; belt and pipe tiers act as capacity limits. Power, fluids and gases stay in scope. |
| 6 | Programming | No programming or scripting language in the game. Machines are only configured (recipe choice, splitter filters). | No logic or circuit network. |
| 7 | Camera | First person only. | No overhead build camera. |
| 8 | Belt items | Belts show the items they carry as individual item models (like Satisfactory). | Every item needs a small 3D model, not only an icon. Instanced belt-item rendering stays in Stage 4. |
| 9 | Client simulation | The client only advances belt items locally. Machine and network state come from the server; regular region snapshots correct drift. | Replaces the full client-side simulation replica in spec section *Networking*. Removes the desync at the edge of the subscribed regions (review B1). |
| 10 | Group worlds | **Superseded by #21.** (Was: group numbers can recur across semesters, so the group world id includes the course id.) | — |
| 11 | Schedule and scope | Target: around March 2027. Nothing is cut; the stage order stays. | The review suggestion to reorder stages and cut gases/catch-up is dropped. |
| 12 | Grading | **Superseded by #25.** (Was: grading optional; steps stay as in-game goals with a "Check" button; submit as an optional extra.) | — |

### Open (raised by decision 2)

Questions 1–4 (trees and wood, tool tiers, hand crafting, pickaxe targets) are answered by decisions 13–19 in the next entry.

### Proposed, awaiting confirmation

- *(Confirmed as #50.)* **Game design document** at `docs/automata/game-design.md` (living document, English). Gameplay data (resources, recipes, entities) lives in code in `automata/core/src/catalog/`; the GDD states intent and target numbers and links to it.
- *(Confirmed as #51.)* **Asset layout:** source art in `automata/assets/` (not shipped; `README.md` with conventions, `CREDITS.md` with author and licence per file, `tools/` for dev scripts). Runtime files in `frontend/src/automata/assets/`, loaded through `import.meta.glob(..., { query: "?url", import: "default", eager: true })` for hashed URLs; a vitest test checks that every catalogue id has a model and an icon. Conventions: 1 unit = 1 m = 1 grid cell, +Y up, rotation 0 faces +Z, origin at the bottom centre of the footprint, low-poly with one shared palette texture or vertex colours, about 200 KB per GLB, GLB/PNG/SVG only (no KTX2 or Draco in v1), no Git LFS for now.
- *(Confirmed as #52.)* **Drag placement** for belts, pipes and wires (click the start, click the end) and a build reach of about 20–30 m. The build rate limit counts actions, not entities.

### Review findings to fold into the spec and plans

Before Stage 1 Task 1:

- **A1 Docker builds.** The backend and frontend images build from `./backend` and `./frontend` (`build-push-images.yaml`, both Dockerfiles copy only `package.json` and run `npm install`). Once either depends on `@learn-sdn-hub/automata-core: "*"`, npm looks the name up on the public registry: build failure, or a dependency-confusion install if someone publishes it. Build from the repo root and copy `automata/core`; declare the dependency as `"file:../automata/core"`. The root `Dockerfile` copies only `frontend` and `backend` as well.
- **A2 CI.** The path filters in `ci-checks.yaml` and `build-push-images.yaml` only cover `backend/**` and `frontend/**`. Add `automata/**`, a core + server job, and an `automata-server` image build (Stage 6 Helm references it).
- **A3 Core tsconfig.** Backend `tsc`, ts-jest, ts-node and frontend `tsc` type-check core's sources with their own options (`lib ES2020`; frontend `isolatedModules`). Core uses `lib ES2020` and `isolatedModules: true`, and declares no globals (a `TextEncoder` declaration clashes with the DOM/Node ones).
- **A4 Authorization.** `worldAccess` first checks that the assignment is in the user's filtered assignment list (auth provider chain, as `/api/user/assignments` does); otherwise group and sandbox worlds are open for every game assignment.
- **A5 Courses** (mostly obsolete after #42 and #43: the game no longer looks up courses). `courses.assignments` holds assignment `_id`s, not names (`MongoDBPersister.GetUserAssignments`); `user.courses` holds ObjectIds at runtime despite the `string[]` type; `MemoryPersister.GetAllCourses()` throws "Method not implemented"; courses mode is `BACKEND_ASSIGNMENT_TYPE === "mongodb"`, not "`MONGODB_URL` is set".
- **A6 MongoDB mode.** `MongoDBPersister.LoadEnvironments()` replaces the assignment map with DB documents created via `$setOnInsert`, so the loader validation never runs on them and later file edits never reach them. Validate there as well and document the behaviour.

Design gaps:

- **B1** → decision 9.
- **B2 Plot deposit guarantee.** Guaranteeing resources per plot needs the plot size from `rules`, which contradicts "deposits depend only on template and seed"; the Stage 2 test hard-codes 128 m plots; plots may land on cliffs.
- **B3 Vertical transport** (resolved by #53). Belts and pipes sit only on foundations in v1, extractors on raw terrain, foundations at varying heights, cave deposits below the surface: ramps, lifts or pipe risers are missing. Cave entrances are not guaranteed.
- **B4** → decisions 1–4.
- **B5 World parameter drift.** Freeze template, seed and rules plus a `generatorVersion` in `automata_worlds` at creation; define what happens when the assignment's values differ later.
- **B6** → decision 10. Also reject `:` in game assignment names; renaming an assignment orphans its worlds.
- **B7 Terrain loading.** About 3,200 chunks are in view over the full height range (−160 to +192 m); at 5 ms each that is ~16 s on one worker. Needs a chunk selection rule (surface band plus chunks around the player), a terrain worker pool, and a server-side density cache for movement checks.
- **B8 WebSocket proxy (Stage 1 Task 7).** Buffer browser frames until the upstream connection is open; cap `bufferedAmount`; enforce the 64 KiB limit in the proxy (the shared `WebSocket.Server` uses ws's default `maxPayload` of 100 MiB); check that `:assignment` in the path matches the assignment inside the world id.

Smaller:

- `frontend/src/hooks.ts` parses assignment types with `z.enum`: deploy the frontend before the backend, or make the schema tolerant of unknown types.
- Determinism lint for `src/sim` and `src/grid` too, not only `src/terrain` (ESLint `no-restricted-properties` instead of a grep test).
- Number types explicit: Int32 for per-tick state, safe integers (< 2^53) for counters, metrics and catch-up.
- `Renderer` needs a depth texture, recreated on resize, for the presence boxes in Stage 1 Task 8.
- `AGENTS.md`: add `automata/` to the architecture map; `ci-checks.yaml` exists now (it is still described as planned).

## 2026-11-26 — Gathering, crafting and progression

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 13 | Start | Players start with nothing (supersedes #2). Stones lie on the ground and branches drop wood when collected; both are picked up by hand, and the first tools are crafted by hand from them. Tools have no durability. | Ground pickups (stones, branches) are generated world objects. New player actions: pick up, gather, craft. |
| 14 | Trees | Trees spawn naturally across the world, decided by biome, world settings and seed, and can be harvested for wood. Leaf colour follows the biome; there is only one wood type. | Trees are generated like deposits, but harvesting changes them, so each world stores which trees were harvested (terrain and deposits are still never stored). One tree model with tinted leaves is enough. |
| 15 | Biomes | Worlds have biomes (implied by #14). | New in terrain generation: a biome map from the seed. The spec so far only has the `temperate` template and no biomes. |
| 16 | Crafting | Hand crafting makes basic tools. A workbench, crafted from wood, makes everything beyond that. No other crafting stations; automated production is done by machines. | Workbench is a placeable entity. Recipe table in core gains hand and workbench recipes next to machine recipes. |
| 17 | Harvest tiers | Own tier ladder in the style of modded Minecraft (names and count are our own, nothing copied). Ores are tiered: an ore of tier N is mined with a pickaxe or harvester of the previous tier or higher. | Pickaxes and extractors carry a tier; the server checks the tier for hand gathering and for extractor placement. Tier ladder is a game design document topic. |
| 18 | Unlocks | Obtaining new items unlocks new machines and items. | Recipes need unlock conditions; the client shows what is unlocked. |
| 19 | Pickaxe targets | The pickaxe only works on deposits and on predetermined non-terrain objects (e.g. generated rock formations). Terrain stays non-editable. | Rock formations are generated world objects like trees. |

### Open

5. **Respawn.** Answered by #20.
6. **Unlock scope.** Answered by #47.
7. **Progression across assignments.** Answered by #21.
8. **Biomes.** Answered by #38.
9. **Building over objects.** Answered by #39 and #40.
10. **Tier ladder content.** Start drafted in `docs/automata/game-design.md` (section *Tier ladder*), under review by the author.

### Proposed, awaiting confirmation

- *(Superseded by #49.)* **Stage placement.** Stage 2 generates and renders trees, ground pickups and rock formations together with biomes and deposits. Stage 3 adds inventory, pick up and gathering, hand and workbench crafting, tiers, unlocks and building costs.

## 2026-11-26 — Regrowth and world model

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 20 | Respawn | Trees, ground stones, branches and rock formations do not respawn. Wood is renewable only by planting saplings, which grow into trees. No mechanism for late joiners in a picked-clean world for now (known limitation). | Each world stores planted saplings with their planting time; growth can be computed from that time, so it also works while a world is unloaded, without catch-up. A player who arrives late can still create a fresh world of their own (#21). |
| 21 | World model | Starting the assignment means starting the game. The game opens a main menu where players join an existing world or create their own world, private or public, and invite others into it. Worlds are no longer derived from assignment, course or group (supersedes #10). | Replaces the course / group / sandbox world types and the deterministic world ids in the spec (*World types and ids*, *Access flow*) and Stage 1 Tasks 2, 4, 6 and 8: worlds get generated ids, an owner, a visibility (private / public) and a member list; the start screen becomes a main menu (join, create, invite); new operations create world, invite, change visibility, delete own world. Review B6 (group numbers, `:` in assignment names) no longer applies. Review A4 still applies: only users who can see the game assignment reach the game. Review B5 still applies: world parameters are stored at creation. |

### Open

11. **Saplings.** Answered by #41.
12. **Invites.** Answered by #22.
13. **Public worlds.** Answered by #42.
14. **World creation settings.** Answered by #23.
15. **Rights inside a world.** Answered by #24; team details are open question 20.
16. **What an assignment still carries.** Answered by #25.
17. **Course and group worlds.** Answered by #43.
18. **Limits and cleanup.** Answered by #44.

### Proposed, awaiting confirmation

- *(Confirmed as #48.)* **Where world membership lives.** World metadata (owner, visibility, members, invites) is stored by the world server in `automata_worlds`. The backend stays the only entry point: it checks that the user can see the game assignment and forwards the verified identity; the world server checks membership against its stored metadata. This moves the membership check from the backend to the world server, which changes the spec's rule that all authorization happens in the backend.

## 2026-11-26 — Invites, world settings, teams and goals

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 22 | Invites | Anyone can be invited with an invite code. | No user lists or name search are needed, so no usernames are exposed across courses. "Anyone" still means users who can reach the game (review A4). Codes must be unguessable, and redeeming them must be rate-limited. |
| 23 | World settings | The creator chooses the settings and the seed when creating a world; the seed can also be generated randomly. | The world creation dialog sets seed and settings; the assignment's `game` block no longer provides seed, template or rules. The world server validates settings within fixed bounds (e.g. a maximum world size) so a world cannot exhaust server resources. Settings are stored at creation (review B5). |
| 24 | Rights and teams | *(Plots and claims superseded by #27 and #72; the world owner's full rights now cover every building.)* Plots stay. The world owner has full rights on every plot. Below the owner, a team system with its own team management, in the style of FTB Teams (inspired by, not copied). | Teams replace the platform group as the in-game ownership unit. Needs team management UI and protocol (create team, invite, roles, leave). Details are open question 20. |
| 25 | Goals | Goals (step checks) are an afterthought and probably not needed for the game. A game assignment is an entry point that starts the game, plus its lab sheet (supersedes #12). | `WorldQuery` checks, the goals panel and submit leave the core scope; Stage 6 keeps catch-up, admin, archiving and deployment. The loader no longer needs `WorldQuery` validation for now. Worlds do not belong to an assignment (#21), so several game assignments would lead into the same worlds. Production metrics stay, for the statistics panel (#5). |

### Open

19. **Invite codes.** Answered by #26.
20. **Teams.** Answered by #27; follow-up questions 22–25.
21. **World settings.** Answered by #45.

## 2026-11-26 — Invite codes, teams and claims

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 26 | Invite codes | The world owner and admins create invite codes. Codes are reusable, can be revoked, and expire. | World metadata stores codes with creator, expiry and revoked flag; redeeming checks all three. |
| 27 | Teams and claims | *(Claims superseded by #72.)* Teams exist per world. Roles: one owner, admins, and members. Members claim land. Team owner and admins can unclaim land a member claimed and have full access within the team, except members' private storages. | Land is claimed by area (in the style of FTB Chunks) instead of plots allocated in ring order around spawn as in the spec. Review B2 (per-plot deposit guarantee) no longer applies, because there are no fixed plots. Containers get a private flag that only their owner can open. Needs team and claim management in protocol and UI. |

### Open

22. **Which admins create invite codes.** Answered by #46.
23. **Private storage and the world owner.** Answered by #28; platform admins are open question 26.
24. **Team membership.** Answered by #29.
25. **Claims.** Answered by #30.

### Proposed, awaiting confirmation

- *(Confirmed as #45.)* **World settings (open question 21).** Fixed at creation, stored with a `generatorVersion` (review B5); each option maps to a bounded integer in core so generation stays deterministic:

  | Setting | Options | Default |
  |---|---|---|
  | Seed | text or number; random if left empty (text hashed to an integer in core) | random |
  | World size | small / medium / large (radius 512 / 1024 / 2048 m) | medium |
  | Terrain relief | gentle / normal / rugged | normal |
  | Biome size | small / normal / large | normal |
  | Deposits | sparse / normal / rich | normal |
  | Surface resources (trees, stones, branches, rock formations) | sparse / normal / rich | normal |

  Presets: *Standard*, *Scarce* (sparse deposits and surface resources; stresses resource management) and *Plentiful* (rich; for worlds with many players, since nothing respawns). Changeable later by the world owner: name, visibility, maximum players (up to the server cap). Not exposed as settings: caves (deeper tiers depend on them), recipes, tiers, rates and tick rate (balance and client/server agreement). Server operators bound everything through environment variables: worlds per user, maximum world radius, maximum players per world.
- *(Confirmed as #47, with an addition.)* **Unlock scope (open question 6):** per team.

## 2026-11-26 — Private containers, solo teams and claim rules

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 28 | Private containers | *(A third setting, public, added by #133.)* The world owner's full rights on every plot (#24) do not include containers set to private. | A container is either private or not (corrected from "fully private"; there is only one private level). Private: only the player who owns it can open it, not the team owner or admins, not the world owner. Not private: open to the owner's team. Platform admins: #31; removal: #32. |
| 29 | Solo teams | Every player is always in a team. A player on their own has a solo team, named by default after their username until they rename it. | Team is always set, so ownership never falls back to a single player outside the team model. The solo team persists: claims return to it when a player leaves a team (#30). |
| 30 | Claims | **Superseded by #72.** (Was: a claim is a 32 × 32 m area; the world owner sets the claim limit; a player who leaves their team keeps their claims and buildings in their solo team.) | — |

### Open

26. **Platform admins and private containers.** Answered by #31.
27. **Removing a private container.** Answered by #32.
28. **Joining a team.** Answered by #35.
29. **Other members' buildings on a leaver's claim.** Answered by #36.
30. **Team owner leaving.** Answered by #33; teams without admins are open question 32.
31. **Claim limit unit.** Answered by #34.

### Proposed, awaiting confirmation

- *(Confirmed as #46.)* **World roles vs. team roles (open question 22).** Two separate role sets. World roles: owner, admin, player. Team roles: owner, admin, member (#27). Invite codes let people into the world, so world owner and world admins create them; team admins cannot let strangers into someone else's world. World admins (granted by the world owner) manage access: create and revoke codes, kick, ban. They get no rights on land; full rights on every plot stay with the world owner (#24). Whoever joined with a code stays a world player and rejoins from the menu without a code until removed or banned. A ban is needed because codes are reusable: without it, a kicked player rejoins with the same code. Team invites happen inside the world (the team owner or an admin invites a player who is already in the world; the player accepts), so they need no codes.
- **Container access levels:** replaced by the correction in #28 (only private or not).
- **Claim limit (open question 31):** replaced by #34.

## 2026-11-26 — Moderation, team ownership and claim limits

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 31 | Platform admins and private containers | Platform admins can open private containers but cannot take anything out. | Read-only container view for platform admins. |
| 32 | Removing private containers | The world owner and team admins can remove a private container; its contents are destroyed. | So a private container can never block land permanently. The UI asks for confirmation and names the owner. |
| 33 | Team owner leaving | Team ownership passes to an admin the leaving owner chooses. If they chose nobody, a random admin becomes owner. | Leave dialog for team owners with an admin picker. |
| 34 | Claim limits | **Superseded by #72.** (Was: claim limits per player, per team and per world, set by the world owner within a server cap.) | — |

### Open

32. **Team without admins.** Answered by #37.

### Proposed, awaiting confirmation

- **Claims follow the player who made them (open question 28):** confirmed as #35.
- **Buildings belong to whoever owns the land (open question 29):** confirmed as #36.

## 2026-11-26 — Claim and building ownership

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 35 | Claims follow the player | **Superseded by #72.** (Was: a claim is stored with the player who made it and counts for that player's current team.) | — |
| 36 | Buildings follow the land | **Superseded by #72.** (Was: a building on claimed land belongs to whoever owns that land; a building on unclaimed land belongs to the builder's current team.) | Kept: each building stores the player who built it (#37, #86). |
| 37 | Team without admins | *(Claims part superseded by #72.)* When the team owner leaves and the team has no admins, the team is disbanded: every member returns to their solo team, and their claims go with them (#35). | Buildings on claimed land follow the claims (#36). Buildings the team had on unclaimed land go to the solo team of the player who built them (derived from #36). |

## 2026-11-26 — Remaining questions and proposals

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 38 | Biomes | Five biomes: grassland, forest, highlands, desert, tundra. A biome sets tree density and leaf colour, ground colour, terrain relief, how common each kind of deposit is, and how many stones, branches and rock formations there are. No gameplay effects such as temperature. The spawn point is always in grassland or forest. | Biome map from the seed in core. Uneven deposit distribution makes transport over distance part of the game. The spawn rule prevents a start without branches. |
| 39 | Building over objects | *(Refusal with a full inventory superseded by #99.)* Trees and rock formations block building; players harvest them first. Stones and branches on the ground do not block: building over them moves them into the builder's inventory; if it is full, the build is refused. | Keeps the tier system intact (nobody clears a rock their pickaxe cannot mine). Placement checks include world objects. |
| 40 | Stone source | Infinite stone and limestone deposits (like resource wells, just for stone), mined with the pickaxe and with extractors. | Stone never runs out, although loose stones and rock formations do. Derived: at least one stone deposit near spawn, minable with the first pickaxe. |
| 41 | Saplings | Every harvested tree drops at least one sapling. A tree grows in about 10 minutes of real time, computed from the planting time (so also while the world is unloaded). Saplings go on natural ground only, not on foundations; leaf colour follows the biome where the sapling is planted. An automated tree farm machine arrives at a mid tier. | Wood is renewable by hand and later automatically. |
| 42 | Public and private worlds | Public worlds are listed for everyone who can open the game. The list shows world name, player count and preset, no usernames. Private worlds are never listed for non-members; they are reached only with an invite code, and members find them under their own worlds. | The game no longer looks up courses (review A5 mostly obsolete); review A4 (who may open the game) stays. |
| 43 | Course and group worlds | No special world types. A teacher creates a normal world and shares an invite code with the course. Platform groups play no part in the game; teams replace them. | Course, group and sandbox world types leave the spec. |
| 44 | Limits and cleanup | A user owns at most 3 worlds (environment variable). No automatic deletion (optional lifetime variable, off by default). Deleting a world needs the world name typed as confirmation; the world is kept for 7 days and the owner can restore it; members get a notice. The owner can transfer world ownership to a world admin. | Replaces the sandbox TTL and its daily cleanup job. |
| 45 | World settings | Confirmed as proposed under open question 21 (settings table and presets). | — |
| 46 | World and team roles | Confirmed as proposed under open question 22: separate role sets; world admins create and revoke invite codes, kick and ban; team invites happen inside the world without codes. | — |
| 47 | Unlocks | *(Completed phases superseded by #81.)* Shared per team and never lost: joining a team merges the player's unlocks into the team's; leaving copies the team's unlocks to the player's solo team. | — |
| 48 | Membership check | Confirmed as proposed: the world server stores and checks world membership; the backend checks who may open the game at all. | Changes the spec's rule that all authorization happens in the backend. |
| 49 | Stage placement | Stage 1: main menu, world creation, invite codes, world roles. Stage 2: biomes, trees, stones, branches, rock formations (with terrain and deposits). Stage 3: inventory, gathering, crafting, tiers, unlocks, building costs, teams and claims. | Supersedes the earlier stage placement proposal. |
| 50 | Game design document | `docs/automata/game-design.md`, as proposed. | Created 2026-11-26. |
| 51 | Assets | Layout and conventions as proposed. | — |
| 52 | Drag placement | Drag placement for belts, pipes and wires; build reach about 20–30 m; the build rate limit counts actions, not entities. | — |
| 53 | Supports and vertical transport | Supports (stilts) that anchor to the ground and have a variable height carry belts and pipes, like in Satisfactory; belts and pipes no longer have to sit on foundations. Vertical belts (lifts) and vertical pipes move items and fluids between heights. | Resolves review B3. Replaces the Stage 3 rule "belts and pipes on foundations only". Cave deposits become reachable from the surface. |
| 54 | Spec and plans | The original spec and stage plans may be deleted or heavily rewritten where they no longer fit. | The rewrite works from this log and the game design document. |

### Open

33. **Supports.** Answered by #55; limits proposed in the next entry.
34. **Building items or cost at placement.** Answered by #56.
35. **Small buildings on terrain.** Answered by #57.

## 2026-11-26 — Supports, building cost and foundations

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 55 | Supports | Supports stand on terrain or on foundations, and they stack. | Limits proposed below. |
| 56 | Building cost | The cost is paid from the inventory when placing, as in Satisfactory. Buildings are not crafted into items. | The workbench crafts only tools and intermediate parts; buildings, the workbench itself included (wood), are placed by paying their cost. Removing a building puts its cost back into the inventory (#4). |
| 57 | Foundations | Foundations are not required for anything. Everything can be placed where the ground allows it. Foundations are a way to create perfectly flat areas, stack factories into floors and lift them off the ground. | Replaces the spec rule "machines must rest fully on foundation tops". Needs a rule for what the ground allows (proposed below). |

### Proposed, awaiting confirmation

- *(Confirmed as #58.)* **Placement on terrain (#57).** The ground under a building's footprint may vary by at most 1 m. The building snaps to the grid level of the lowest point and may sink into the higher side; the rest of its volume must be free.
- *(Confirmed as #59.)* **Foundations without support.** As in Satisfactory, foundations need nothing underneath, because there is no structural physics. A foundation may be partly inside the terrain, but not completely. Ramps let players walk up to higher floors.
- *(Confirmed as #60.)* **Support limits (#55).** A support is adjustable from 1 to 8 m in 1 m steps. Supports stack without a count limit, up to the build ceiling. At most 16 m between two supports; drag placement adds supports automatically where a run needs them. A belt or pipe between two supports at different heights rises at most 1 m per 2 m (about 27°). Steeper changes use vertical belts and vertical pipes, 1 to 16 m per piece, stackable.
- *(Confirmed as #61.)* **Refund and drag cost (#56).** If a refund does not fit into the inventory, the removal is refused (as building over loose stones with a full inventory is, #39). A drag placement shows its total cost, automatic supports included, and is refused as a whole if the inventory cannot pay it.

## 2026-11-26 — Building rules confirmed

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 58 | Placement on terrain | Confirmed as proposed: the ground under a footprint may vary by at most 1 m; the building snaps to the lowest point and may sink into the higher side. | — |
| 59 | Foundations without support | Confirmed as proposed: no support needed underneath; partly but not completely inside the terrain; ramps for higher floors. | — |
| 60 | Support limits | Confirmed as proposed: 1–8 m per support, stacking up to the build ceiling, at most 16 m apart with automatic supports during drag placement, at most 1 m rise per 2 m, vertical belts and pipes 1–16 m per piece, stackable. | — |
| 61 | Refund and drag cost | *(Refusal for a refund that does not fit superseded by #94.)* Confirmed as proposed: a removal whose refund does not fit is refused; a drag placement is paid in full or refused. | — |

## 2026-11-26 — Tiers, machine upgrades and ruins (proposals)

The author asked for a tier recommendation drawing on modded Minecraft, Terraria and Satisfactory (invented materials welcome), whether single machines should be boostable (Mekanism-style upgrades or Satisfactory-style power slugs and somersloops), and whether generated structures with loot and puzzles should reward exploration beyond deposits. The proposals are written out in `game-design.md` (section 6 *Ruins*, section 9, section 11 *Machine upgrades*); the author is reviewing them.

### Proposed, awaiting review

- *(Superseded by #62.)* **Tier principle (keeps #17).** Each tier brings a new material, a new place and a new kind of problem. The next pickaxe and extractor cost many processed parts of the current tier, so the factory sets the pace, not hand-mining.
- *(Reworked by #62; contents still under review.)* **Tier ladder.** 0 primitive, 1 copper, 2 iron plus steel, 3 thrumite (cave crystal, stores energy), 4 pyrelith (desert, heat, slag by-product), 5 rimeglass (tundra, needs pressurised gas as coolant), 6 concordite (fused from the three, not mined). Replaces the first draft: steel moves into tier 2, batteries to tier 3, oil to tier 4, gas to tier 5. The biome deposit column changes accordingly.
- *(Superseded by #63–#66.)* **Final goal.** An ancient engine at the world centre, fed concordite parts at set rates in phases. In-game only; not the assignment goals left out by #25.
- **Machine upgrades.** 3 upgrade slots and 1 core slot per machine: mainspring (+50 % speed, power grows faster), escapement (−25 % energy per item), harmonic core (double output at about 4× power; vault-only, never craftable, limited per world).
- **Ruins.** Wrecks (surface, common), vaults (caves, puzzle door), ancient seals (deep, rare; concordite tools plus a large puzzle). Puzzles are delivery, power, pressure and routing tasks (#6).
- *(Superseded by #73.)* **Loot.** Once per structure per team; a player who looted a structure cannot loot it again through another team.
- *(Superseded by #67.)* **Progression dependency.** From tier 3 on, each tier's key machine blueprint lies in a vault in that tier's biome; generation guarantees enough vaults. Upgrades and alternative recipes are optional.
- **Scanner.** From tier 1; points to the nearest deposit of a chosen kind; an upgrade also finds ruins.
- *(Changed by #64: the engine link and phase deliveries move to Stage 4.)* **Stage placement.** Ruins are generated with the world in Stage 2; loot and the once-per-team rule in Stage 3; upgrades, alternative recipes, the scanner and delivery puzzles in Stage 4; power and pressure puzzles, tiers 2 to 6 and the final goal in Stage 5.

### Open

36. **Final goal scope.** Answered by #64.
37. **Invented names.** Answered by #116.

## 2026-11-27 — Tier structure and the ancient engine

The author found the draft ladder flat: each tier hinged on one new ore, and the engine was fed one material. Directions from the author: every tier also brings other resource wells and products, and the engine is fed produced items made from everything the tier unlocked, as in Satisfactory. The four follow-up proposals (phases gate tiers, engine link, quantities, relics) were confirmed as proposed.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 62 | Tier structure | A tier brings one tiered ore (#17), one or two other new sources (wells, vents or deposits), products that combine the new sources with earlier tiers' materials, and one new problem. No single resource carries a tier. | The machine that taps a new source (pump, oil pump, gas extractor) gates it, not the pickaxe. New deposit types: sulfur (highlands, around geothermal vents), sand (desert), ice (tundra). Items and deposits are catalogue data plus one model and one icon each (#51); no mechanics beyond the earlier draft. The tier contents in `game-design.md` section 9 are reworked and stay a draft. |
| 63 | Engine phases | The ancient engine is fed engine parts, not raw material: one phase per tier from 1 to 6, each asking for 2–3 parts built from all of that tier's sources, plus more of the previous phase's part (as Smart Plating returns in Satisfactory). | Earlier production lines keep running. Engine parts are catalogue items with recipes. |
| 64 | Phases gate tiers | Completing phase N unlocks tier N+1's entry recipes for the team: the pickaxe and extractor that mine its ore and the machines that tap its other sources. Within an unlocked tier, a recipe unlocks once the team has obtained its inputs (#18). Tiers 0 and 1 need no phase. One engine per world, progress per team (answers open question 36). | Unlock conditions get a second kind (phase completed) next to obtained items. Completed phases are unlocks and follow #47 (merged on joining, copied on leaving). Phase 1 gates tier 2, so the engine link and phase deliveries move into Stage 4. |
| 65 | Engine link | Teams deliver engine parts at an engine link they build in their base, as the space elevator stands in the player's base in Satisfactory. The engine at the world centre is the landmark and lights up with each completed phase. | Engine link is placeable from tier 1. Deliveries count for the team that owns the link (#36). Each player sees their own team's progress on the engine. |
| 66 | Phase targets | Phases 1–5 ask for fixed quantities; stockpiled parts count, so a slow factory still progresses. Phase 6 asks for a rate held over a set time, as the final throughput test. | Replaces "concordite parts at set rates" from the earlier draft. |
| 67 | Relics instead of blueprints | From phase 3 on, each phase also needs one relic from a vault in that tier's biome. This replaces the blueprint gate (key machine blueprints in vaults from tier 3 on). | Exploration stays required without a separate lock. Loot is once per structure per team, so every team can take a relic from each vault; generation still guarantees enough vaults per biome. Derived: tier 6 has no biome, so the phase 6 relic lies in an ancient seal, which already held parts for the final goal. |

### Open

38. **Partial phase deliveries.** Answered by #68.

## 2026-11-27 — Partial phase deliveries

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 68 | Partial phase deliveries | Parts delivered towards an unfinished phase belong to the team and never move with a player. Joining a team does not add the joiner's partial deliveries to the team's; leaving starts the leaver's solo team at 0 for its unfinished phase. Completed phases still follow #47. | Avoids the exploit where a player leaves with a copy of the progress and rejoins to count it twice. Two solo players who team up lose the joiner's partial deliveries for the current phase; the join and leave dialogs say what will be lost. If merging completed phases (#47) moves the team past its current phase, that phase's partial deliveries no longer matter. |

## 2026-11-27 — Gap review: caves, ownership, loot and smaller rules

A review of this log, the GDD and the stage plans listed gaps that no decision covered yet. The author answered most of them; the rest are open questions 39–55.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 69 | Cave access | Caves are generally accessible: every cave system connects to the surface through at least one entrance a player can walk through. | Generator guarantee in core, pinned by a test over sampled seeds. Derived: terrain is not editable (#19), so belts and pipes leave caves through these entrances too; an entrance needs room for a belt or pipe next to the walking path, and either a slope that sloped belts can follow (#60) or a vertical stretch for vertical belts and pipes. Closes the cave part of review B3. |
| 70 | Cave resources | Caves hold deposits and wells on their floors and formations on their walls. Wall formations are mined by hand with a pickaxe. | Thrumite (tier 3) comes from floor deposits (extractors) and wall formations (pickaxe). Deposits on cave floors stay as in the spec (flat extractor footprint). Assumed: wall formations do not renew, like rock formations (#20), and take no extractor; the pickaxe tier rule (#17) applies to them. |
| 71 | Biomes in every world | Every world contains each of the five biomes at least once. Worlds become bigger in general. | Generator guarantee for every combination of world size and biome size, pinned by a test; the same holds for deep caves under desert and tundra (pyrelith, rimeglass) and for enough vaults per biome (#67). New radii proposed below. Longer distances make open question 49 (travel) more pressing. |
| 72 | Protection instead of claims | *(Public containers open to everyone, #133.)* There are no claims. What a team builds is protected: only that team opens, configures or removes it. Everything generated with the world (trees, stones, branches, rock and wall formations, deposits, wells, ruins) is open to everyone. | Supersedes #30, #34, #35, #36 and the claim parts of #24, #27 and #37. The world owner keeps full rights on every building except private containers (#24, #28); private containers stay as in #28, #31 and #32. No team can lock a vault or seal away from the others (#67). A deposit is held by the first extractor placed on it (one extractor per deposit, spec). Claim limits leave the world settings (#45). Assumed: saplings a team plants, and the trees grown from them, count as built by that team. Opened: buildings when players change teams (40), building next to other teams and limits (43), deposits at spawn (44). |
| 73 | Loot | Loot containers in ruins work per player, as in the Lootr mod (inspired by, not copied): every player opens their own copy of the contents. | Supersedes the proposal "once per structure per team". Every player can take a relic from each vault (#67), so a team does not depend on one member. Late joiners get full loot, which softens #20. Door and wreck state: open question 47. |
| 74 | Obtained | An item counts as obtained for the unlock rule (#18) once any member of the team holds it in their inventory. | Items that only pass through machines or sit in containers count once someone picks one up. The server records it on inventory changes. |
| 75 | Contents on removal | Removing part of a belt moves the items on it into the remover's inventory, as in Satisfactory. Fluids and gases in removed pipes are lost. | Assumed, same rule: items in machine buffers, containers and installed upgrades move into the inventory; fluids and gases in tanks and machines are lost. Full inventory: open question 45. |
| 76 | No special material handling | Rimeglass does not need to stay cold, and smelting pyrelith makes no slag. The tier structure (#62) gives the tiers their depth instead. | Tier 4 loses slag, gravel and slag processing; tier 5 loses cooling as its problem (ice still makes coolant as an ordinary ingredient). Tier 4 needs a new "new problem" entry (GDD section 9, Draft). |
| 77 | Crafting time | Crafting by hand and at the workbench is instant. | No crafting queue or progress bar. |
| 78 | Mining time | *(Time changed to 2 s by #85.)* Mining one item takes 1.25 s when the tool has the tier the target requires. | Assumed: "the tier the target requires" is the minimum tier of #17 (e.g. a stone pickaxe on copper ore). Hand mining yields at most 48 items/min, so the GDD draft "hand mining is slower than the first extractor" needs a burner extractor faster than that. Better tools: open question 46. |
| 79 | Engine link | One engine link per team. | Placing a second one is refused. Delivered parts belong to the team (#68), so removing and rebuilding the link loses nothing. A joining player's own link: see the proposal for open question 40. |
| 80 | Statistics panel | Per world and per team. | Two views: the own team's production and consumption, and the totals of the whole world. |

### Open

39. **Phase progress across teams.** Answered by #81.
40. **Buildings when a player changes teams.** Answered by #86.
41. **Kick and ban.** Answered by #82.
42. **Connections across teams.** Answered by #98.
43. **Building next to other teams.** Answered by #87.
44. **Deposits at spawn.** Answered by #88.
45. **Removal with a full inventory.** Answered by #89.
46. **Better tools.** Answered by #103.
47. **Ruin state.** Answered by #90.
48. **Player collision with buildings.** Answered by #104.
49. **Travel.** Answered by #105.
50. **Map.** Answered by #106.
51. **Chat.** Answered by #107.
52. **Usernames in public worlds.** Answered by #108.
53. **Teacher workflow.** Answered by #109.
54. **Onboarding.** Answered by #110.
55. **Art workload.** Answered by #111.

### Proposed, awaiting confirmation

- *(Superseded by #91: bigger still.)* **World sizes (#71).** Double the radii: small / medium / large = 1024 / 2048 / 4096 m. Terrain and deposits are never stored, and the view distance stays 8 chunks, so neither storage nor loading time (review B7) grows. The cost is walking: from the centre to the edge of a large world takes about 14 minutes at 5 m/s.
- *(Option B confirmed as #81.)* **Phase progress across teams (open question 39).** Item records (#74) merge freely in both directions: a recipe also needs its tier (#64), so they never let a team skip a phase. For completed phases:
  - *A. Stays with the team.* Joining brings no phases in, leaving takes none out; the solo team keeps what it had before the player joined. Same principle as #68. A player who leaves after months of team work keeps only their solo team's progress.
  - *B. Keep what you were there for* (recommended). As A, and leaving also gives the solo team every phase the team completed while the player was a member. Fair to long-time members; joining just before a phase completes still pays off, but needs the team's invitation.
  - *C. Keep #47 with a waiting period.* Merging and copying count only after e.g. 24 h of membership, plus a cooldown between team changes. Least change, but the numbers are arbitrary, and a joiner still lifts a team after the wait.

  With A or B, a player whose solo team is ahead plays at the team's level while a member; the join dialog says so. The #68 note about merged phases moving a team past its current phase no longer applies.
- *(The alternative was chosen: #86.)* **Buildings when a player changes teams (open question 40).** A building belongs to its builder's current team, as buildings on unclaimed land did under #36: joining brings the player's buildings into the team, leaving takes them out, and disbanding returns each to its builder's solo team (#37). Nothing moves in the data; each building already stores its builder. Downside: a leaving member takes their machines out of a shared line; the team gets a notice. A joining player's own engine link is dismantled into their inventory (#79). Alternative: buildings stay with the team they were built in. That keeps lines whole, but a player who leaves loses everything they built, and if team admins can remove members (not decided yet), they could keep a member's whole base.
- *(Confirmed as #82.)* **Kick and ban (open question 41).**
  - *Kick* (world owner or world admins): disconnects the player and removes them from the member list; a valid invite code brings them back. Team, inventory, buildings and unlocks stay as they are.
  - *Ban*: removed, and codes no longer let them in. The player leaves their team as on a normal leave (#33, #37), but their buildings stay with that team, so a ban never tears holes into teammates' factories. What they built for their solo team stays until the world owner or a world admin removes it in one action ("remove everything this player built"), without refund. Inventory and unlocks are kept; an unban returns the player to their solo team.
  - World admins kick and ban players; only the world owner kicks or bans world admins; only platform admins act against the world owner.
  - The world owner cannot leave without transferring ownership (#44). If the owner's platform account is removed, ownership passes to the longest-serving world admin; without one, platform admins transfer or delete the world.
- *(Confirmed as #87, with limits adjustable at any time.)* **Building limits (open question 43).** Claim limits (#34) become building limits per player, per team and per world, set by the world owner within a server cap. Building in someone's way stays a moderation case: the world owner can remove any building (#24). A keep-out distance around other teams' buildings is possible but not recommended: it blocks dense building near spawn and works like a claim again.
- *(Confirmed as #89.)* **Removal with a full inventory (open question 45).** Items held by the building that do not fit go into a dismantle crate at the spot, as in Satisfactory; the crate belongs to the remover's team and disappears when empty. The refund rule of #61 stays; optionally the crate also takes a refund that does not fit, which would replace #61's refusal.
- *(Confirmed as #90.)* **Ruin state (open question 47).** Physical state per team, contents per player: a door opened by a puzzle, or a wreck broken open, is open for the whole team that did it; every player still loots their own copy (#73). Harmonic cores drop "limited per world": they stay vault-only, never craftable and one per machine; their number is set by how many vaults hold one.

## 2026-11-27 — Gap review proposals answered

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 81 | Phase progress across teams | Option B (open question 39): completed phases stay with the team; leaving gives the player's solo team every phase the team completed while the player was a member. Item records (#74) merge freely in both directions. | Supersedes #47 for completed phases. Joining brings no phases in; a player whose solo team is ahead plays at the team's level while a member, and the join dialog says so. The solo team keeps its own phases while the player is away. Disbanding (#37) counts as everyone leaving. The #68 note about merged phases no longer applies. The server stores when each player joined their team and when each phase was completed. |
| 82 | Kick and ban | As proposed (open question 41). Kick: disconnects the player and removes them from the member list; a valid invite code brings them back; nothing else changes. Ban: codes no longer let the player in; they leave their team as on a normal leave; the world owner or a world admin can remove everything they built for their solo team in one action, without refund; inventory and unlocks are kept for an unban. World admins act against players, the world owner against world admins, platform admins against the world owner. The world owner cannot leave without transferring ownership (#44); if the owner's platform account is removed, the longest-serving world admin becomes owner, otherwise platform admins transfer or delete the world. | World metadata stores a ban list and when each world admin was appointed. Under #86 a banned player's team buildings stay with the team anyway. |
| 83 | Confirmed assumptions | #70: wall formations do not renew and take no extractor. #72: saplings a team plants, and the trees grown from them, count as built by that team. #75: items in machine buffers, containers and installed upgrades also move into the inventory. | — |
| 84 | Hand mining deposits | Deposits on cave floors can also be mined by hand with a pickaxe, as resource nodes in Satisfactory. | The same rule as for solid deposits on the surface (pickaxe or extractor). Assumed: solid deposits only; fluid wells and gas vents still need a pump or gas extractor. |
| 85 | Mining time | 2 s per item instead of 1.25 s (changes #78), with the minimum tool tier of #17. | Hand mining yields at most 30 items/min, so the burner extractor needs more than that to pay off (GDD draft). Better tools: still open question 46. |
| 86 | Buildings when changing teams | Buildings stay with the team they were built for (open question 40). Nothing moves when a player joins or leaves a team. | Joining does not bring the solo team's buildings: they stay with the solo team, keep running and are back in reach when the player returns to it (as phases under #81). A leaving player keeps nothing they built for the team. A joiner can no longer bring a second engine link (#79). Disbanding (#37) is the only case where buildings move: each goes to its builder's solo team; if that solo team already has an engine link, the second one is dismantled into the builder's inventory (#89). Assumed: a private container stays private to its owner after they leave; they can still open and empty it, and the team's owner or admins can remove it (#32). Removing members from a team: open question 56. |
| 87 | Building limits | Claim limits become building limits per player, per team and per world (open question 43). The world owner can adjust all three at any time, within a server cap. | Lowering a limit below the current count removes nothing; no new buildings until back under it (as #35 handled claims). Building in someone's way stays a moderation case for the world owner (#24); no keep-out distance. |
| 88 | Deposits at spawn | No guarantee per team (open question 44): once the deposits near spawn are taken, later teams venture further out. | The spawn draft (copper and coal within about 200 m) stays. The scanner (tier 1) helps find deposits further out. Known limitation, like #20. |
| 89 | Removal with a full inventory | Items held by a removed building that do not fit into the inventory go into a dismantle crate at the spot, as in Satisfactory (open question 45). The crate belongs to the remover's team and disappears when empty. | Changed by #94: the crate also takes a refund that does not fit. |
| 90 | Ruin state | As proposed (open question 47): a door opened by a puzzle, or a wreck broken open, is open for the whole team that did it; every player loots their own copy (#73). Harmonic cores are not limited per world: vault-only, never craftable, one per machine. | Each player sees doors and wrecks in their own team's state; players of another team cannot pass a door that is open only for someone else (the movement check knows the player's team). A player who changes teams sees the new team's state. |
| 91 | World sizes | Bigger than proposed: the smallest world has a radius of 4096 m. | Replaces the proposal of 1024 / 2048 / 4096 m; medium and large proposed below. Walking from the centre to the edge of a small world takes about 14 min at 5 m/s, so travel (open question 49) becomes pressing. Derived for Stage 2: the renderer draws chunks relative to the camera so that float32 precision holds at these distances; positions in 1/256 m (`i32`) and Q16.16 noise inputs (±32 768 m) still fit. |
| 92 | Rubber | Rubber joins tier 4 as an oil product, next to plastic and fuel. | Draft tier 4 problem adjusted: every refinery recipe makes fuel next to plastic or rubber, so the fuel needs a consumer (fuel generator). Where rubber is used comes with the tier content review. |

### Open

56. **Removing team members.** Answered by #97.

### Proposed, awaiting confirmation

- *(Confirmed as #95.)* **Medium and large worlds (#91).** Keep doubling: small / medium / large = 4096 / 8192 / 16 384 m radius. Walking from the centre to the edge takes about 14 / 27 / 55 min at 5 m/s.
- *(Confirmed as #96.)* **Biome distance bound (#71, #91).** Every biome lies within a set distance of the spawn, scaled by biome size (e.g. 2 km for normal biomes), whatever the world size. Tiers 4–6 then never need a trip of 10 km or more, and bigger worlds add room and further deposits instead of longer mandatory distances. Tier 6 stays a long-distance tier within that bound.

## 2026-11-27 — Confirmations and energy

The author confirmed the remaining proposals and asked for energy generation to be worked out in full, for tier 4 and in general. The energy proposal is written out in `game-design.md` section 12 (*Energy*, Draft); its main points are listed below.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 93 | Confirmations | #86 as read: nothing moves when a player joins a team either; the solo team's buildings stay with it. #84: hand mining applies to solid deposits only. A private container stays its former owner's to open and empty until the team removes it (#86). #85: the burner extractor yields more than 30 items/min. | — |
| 94 | Refund into the crate | The dismantle crate (#89) also takes a refund that does not fit. A removal is never refused for lack of inventory space. | Supersedes the refusal in #61; a drag placement is still paid in full or refused. Building over loose stones with a full inventory is still refused (#39): open question 57. |
| 95 | World sizes | Small / medium / large = 4096 / 8192 / 16 384 m radius, as proposed. | — |
| 96 | Biome distance bound | Every biome lies within a set distance of the spawn, scaled by biome size (target about 2 km for normal biomes), whatever the world size. | Generator guarantee next to #71, pinned by the same test. Tiers 4–6 never need a trip of 10 km or more; bigger worlds add room and deposits further out. |
| 97 | Removing team members | The team owner and team admins can remove members from the team (open question 56). | Assumed, as with world roles (#82): the team owner removes admins and members, admins remove members. A removed member returns to their solo team as on leaving: phases per #81, buildings stay with the team (#86), private containers per #93. |

### Open

57. **Loose stones with a full inventory.** Answered by #99.

### Proposed, awaiting confirmation

Energy (details, tables and numbers in `game-design.md` section 12):

- **Units.** MW and MJ on screen; integer kW and kJ in the simulation (one tick at 1 MW = 50 kJ).
- **Grid.** Wires cost copper wire by length and may not pass through terrain, so power reaches caves through their entrances (#69). Three pole tiers: wooden pole (tier 2, 20 m), steel pole (tier 3, 40 m), power tower (tier 5, 150 m, superconducting wire) for the large worlds (#95).
- **Dispatch every tick.** Working machines draw full power, idle ones nothing. Supply in order: geothermal, then fuel generators at equal load, then batteries; a shortfall slows every machine equally (as before); leftover capacity charges batteries. Fuel use follows load.
- **Fuels.** Wood 15 MJ, charcoal 40 MJ, coal 60 MJ (furnace, burner extractor, coal generator); fuel 500 MJ/m³ (fuel generator); natural gas 100 MJ/m³ at 1 bar (gas turbine).
- **Generators.** Coal generator (tier 2, 30 MW, solid fuel plus water); geothermal generator (tier 3, 80 MW average on a normal vent, scaled by purity, swinging between 50 % and 150 % over 60 s, no fuel, cannot throttle); fuel generator (tier 4, 100 MW, burns the refinery's fuel); gas turbine (tier 5, 250 MW, stops below a minimum pressure). No new generator in tier 6.
- **Battery** (tier 3, thrumite): 600 MJ, 50 MW; one battery per normal vent smooths its swing.
- **Ratio targets** for the recipes: tier 2, one extractor on a normal coal deposit and one water pump feed two coal generators; tier 4, a refinery's fuel runs slightly more than the refinery and its oil pump need.
- **Power draw** starting values per machine, and **upgrade factors**: with n mainsprings, speed 1 + n/2 and power speed²; each escapement ×0.75 energy per item; harmonic core ×4 power.
- **Not planned:** solar (no day/night gameplay, spec non-goals), nuclear (waste handling is a special material rule of the kind #76 removed), capacity limits on wires (belts and pipes already teach capacity).

Also:

- *(Confirmed as #98.)* **Connections across teams (open question 42).** Recommended: none. Belts, pipes and wires connect only to the own team's buildings, so every grid and network belongs to one team: protection (#72) covers it as a whole, its brownouts and statistics (#80) are the team's own, and no team pulls items out of another team's container. Teams that want to share a factory join one team.

## 2026-11-27 — Team connections, loose stones, day and night

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 98 | Connections across teams | Confirmed as proposed (open question 42): belts, pipes and wires connect only to the own team's buildings. | Every grid and network belongs to one team: protection (#72) covers it as a whole, its brownouts and statistics (#80) are the team's own, and no team pulls items out of another team's container. Teams that want to share a factory join one team. |
| 99 | Loose stones with a full inventory | Building over loose stones or branches with a full inventory is allowed; what does not fit is voided (open question 57). | Supersedes the refusal in #39. Nothing respawns (#20), so voided stones and branches are gone for good; stone deposits stay infinite (#40). Assumed: the build preview says how many will be lost. |
| 100 | Day and night | There is a day and night cycle. It is purely visual: no gameplay derives from it. | The spec's non-goal "day/night gameplay effects" stays. Nights stay bright enough to build, find the way and read every status display; caves stay dark with the player's light, as before. All players in a world see the same time of day, computed from the real time since the world was created, so it also runs while the world is unloaded (like sapling growth, #41) and needs no catch-up. Solar power stays out, since it would tie output to the time of day. Renderer: sun direction, sky colour and ambient light become uniforms. Cycle length proposed below. |

### Open

58. **Nuclear power.** Answered by #101.

### Proposed, awaiting confirmation

- *(Confirmed as #102.)* **Day length (#100).** A 30-minute cycle: 20 minutes of day, 10 of night including dusk and dawn. Since nothing depends on it, a per-player display setting can keep it at day.
- *(Option B confirmed as #101.)* **Nuclear power (open question 58).** Left out because its interesting part in factory games is radioactive waste that must be stored or reprocessed, plus radiation damage: a special material rule of the kind #76 removed, and radiation has nothing to act on without health or damage (spec non-goals). Without waste it is only a bigger fuel generator and adds no new problem. Options:
  - *A. Leave it out* (current energy draft).
  - *B. A reactor as tier 6's generator* (recommended). Fuel cells made from tier 3–5 products (thrumite, pyrelith and rimeglass parts), a very high output (e.g. 1.5 GW), and a large water demand as an ordinary recipe input; no waste, no radiation. Its fuel cells need all three far-apart biomes, which is tier 6's long-distance problem, and it powers the final rate test (#66). An invented reactor (e.g. a resonance reactor) fits the invented materials better than uranium.
  - *C. As B, plus spent cells* that must be carried away (the general rule that a full output stops a machine) and are reprocessed into something useful, as the refinery's fuel is (#92). Adds a loop, closer to Satisfactory's nuclear chain.

## 2026-11-27 — Resonance reactor, day length, remaining questions

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 101 | Resonance reactor | Option B (open question 58): a resonance reactor is tier 6's generator. It burns resonance cells made from thrumite, pyrelith and rimeglass products, has a very high output and a large water demand as an ordinary input; no waste, no radiation. | Replaces "no new generator in tier 6". Its cells need all three far-apart biomes (tier 6's problem), and it powers the final rate test (#66). Starting values in GDD section 12: 1.5 GW, one resonance cell per minute, 300 m³ of water per minute. "Resonance reactor" joins the name check (open question 37). |
| 102 | Day length | As proposed: a 30-minute cycle with 20 minutes of day; a display setting keeps it at day. | — |

### Open

59. **Player health.** Split into open questions 76–80 (entry *Sharing items confirmed, player health*). Original text: players should have health points (author); details are discussed later. Touches the spec's non-goals (combat, creatures) and needs: what causes damage (falls, machines, the reactor?), what happens at zero (respawn point, inventory), and how the server checks it.
60. **Schedule.** Answered by #117.

### Proposed, awaiting confirmation

- *(Confirmed as #103, with felling.)* **Better tools (open question 46).** Each tool tier above the minimum a target requires cuts the mining time by 25 % (2 s → 1.5 s → 1.125 s), down to 1 s. One axe without tiers: trees have no tier, 2 s per wood.
- *(Confirmed as #104.)* **Player collision (open question 48).** Players collide with every building except wires; foundations, ramps and the tops of machines are walkable. The server's movement check uses the occupancy map next to the terrain. A building cannot be placed where a player stands.
- *(Confirmed as #105.)* **Travel (open question 49).** Sprinting from the start (walking 5 m/s, sprinting 8 m/s). From tier 3, teleport beacons: a player jumps between their own team's beacons and the spawn; a beacon needs power. No vehicles or trains in v1: vehicles need their own physics and network prediction, trains are a second logistics system; both can come later. Cargo keeps moving on belts and pipes, within the distances #96 bounds.
- *(Confirmed as #106, plus a minimap.)* **Map (open question 50).** A map overlay (key M) drawn from the terrain functions, so it needs no stored data: explored area only, shaded by biome, with the own team's buildings and members, the engine, discovered ruins, scanner hits, beacons and the player's own markers.
- *(Confirmed as #107.)* **Chat (open question 51).** Team chat and world chat; the world owner can turn world chat off; world admins mute players. Messages live only in the running world's memory (the last 100 per world, for moderators) and are never stored in the database. Team members can also ping a spot on the map or in the world.
- *(Confirmed as #108.)* **Names (open question 52).** One display name per user for the game, chosen at the first start (the username is suggested and may be kept). Other players only ever see display names; solo teams are named after them (#29). Usernames are visible to the world owner and world admins of private worlds (the join dialog says so, so a teacher knows their students) and to platform admins; never to other players in public worlds. Bans are stored by user id.
- *(Confirmed as #109.)* **Teacher view (open question 53).** The world owner and world admins get a world overview: teams and their members, each team's current phase and its progress, last activity, and the team statistics (#80). Teachers run class worlds as their owner (#43).
- *(Confirmed as #110, plus list crafting.)* **Onboarding (open question 54).** A recipe browser (what makes and what uses an item; locked recipes show what unlocks them), an unlock tree per tier, and short first-steps hints for tiers 0 and 1 (stones and branches → stone tools → workbench → furnace → first extractor) that players can hide. No quest system.
- *(Answered by #111.)* **Art (open question 55).** v1 builds placeholder models in code for every catalogue entry (simple shapes in palette colours, a distinct silhouette per kind) and renders the icons from them, so the asset test of #51 passes from the start. CC0 asset packs fill in where they fit (credits per #51); real models replace the placeholders over time. Still open: who makes the real models.
- *(Confirmed as #112.)* **Inventory and stacks.** 40 slots, 8 of them a hotbar for tools. Stack sizes: 100 for resources and simple parts, 50 for larger parts, 10 for engine parts, relics and upgrades, 1 for tools. No inventory upgrades in v1.
- *(Confirmed as #113.)* **Keys.** Hold the left mouse button to mine or harvest; E to pick up and to interact (containers, machines, workbench); Q build menu; R rotate and X remove (#7); Tab inventory; M map; T chat.
- *(Replaced by #114.)* **Audio.** No audio in v1 beyond a few UI sounds; machine and ambient sounds later.

## 2026-11-27 — Interface, tools, art and audio

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 103 | Better tools and felling | As proposed (open question 46): each tool tier above the minimum a target requires cuts the mining time by 25 %, down to 1 s. Trees are felled: a player chops a tree with the axe until it falls and disappears, dropping its logs and at least one sapling (#41). One axe, without tiers. | Replaces "2 s per wood" for trees. Assumed: logs are the existing wood item. Chopping time and logs per tree come with the balance numbers. |
| 104 | Player collision | As proposed (open question 48): players collide with every building except wires; foundations, ramps and machine tops are walkable; nothing can be placed where a player stands. | The server's movement check uses the occupancy map next to the terrain. |
| 105 | Travel | *(Vehicles join v1 after all: #263.)* As proposed (open question 49): sprinting from the start (walking 5 m/s, sprinting 8 m/s); from tier 3, powered teleport beacons between the own team's beacons and the spawn. No vehicles or trains in v1. | Beacons join tier 3's unlocks; their power draw comes with the machine roster. |
| 106 | Map and minimap | As proposed (open question 50), plus a minimap in the top right corner. | Assumed: the minimap shows the same content around the player, north up, and can be hidden. |
| 107 | Chat | As proposed (open question 51). | New protocol messages for chat and pings, size-limited and rate-limited like build actions. |
| 108 | Display names | As proposed (open question 52). | Display names need length and character rules, as world and team names do; platform admins can reset one. They replace usernames in `PlayerJoined` and in default solo team names (#29). |
| 109 | World overview | As proposed (open question 53). | — |
| 110 | Onboarding and crafting | As proposed (open question 54). Crafting works from a recipe list, as in Satisfactory and Terraria: no crafting grid. | The list shows hand recipes, plus workbench recipes while a workbench is in reach; crafting is instant (#77). The crafting list and the recipe browser share one view of the recipe data. |
| 111 | Art | The author's team makes the real assets: 3D models, textures, shaders, VFX, music and sound. | Placeholders built in code stand in until a model exists (as proposed for open question 55); asset tasks go into the stage plans; #51's conventions apply. The renderer's layers leave room for custom WGSL shaders and VFX. |
| 112 | Inventory and stacks | As proposed: 40 slots with an 8-slot hotbar; stacks of 100, 50, 10 and 1. | Revisited with balancing. |
| 113 | Keys | As proposed. | — |
| 114 | Audio | Audio is in scope: the author produces it on request. | Replaces "no audio in v1". Scope proposed below; #51 gains an audio format. |

### Name check (open question 37)

A web search on 2026-11-27 found no existing use of thrumite, pyrelith, rimeglass or concordite, and no game called "Resonance Reactor". Only near misses: Thrumstål (a material on a worldbuilding site), thumite (an old name for the mineral axinite), pyrolite and "The Pyrolith" (a ceramics material and an EP title), HAY's "Rim Glass" drinkware, and cordite (an explosive). A web search is not a trademark search; before a public release, check the trademark registers. The author can settle the names.

### Proposed, awaiting confirmation

- *(Confirmed as #115.)* **Audio scope for v1 (#114).** UI sounds; footsteps per ground (grass, sand, rock, snow, foundation); tool hits (pickaxe on stone and ore, axe on wood, a falling tree); one positional loop per machine class, fading with distance (extractors, furnaces, constructors, generators, pumps, the reactor); a quiet belt loop; ambience per biome and for caves; a few calm music tracks. Volume per category (master, effects, ambience, music, UI). Playback through the Web Audio API with positional sources. The asset test of #51 also checks that every machine class has its loop. The file format is chosen for the browsers that run WebGPU and added to #51.

## 2026-11-27 — Names and schedule

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 115 | Confirmations | #103: logs are the existing wood item. #106: the minimap is north up and can be hidden. #114: the audio scope for v1 as proposed. | — |
| 116 | Names | Thrumite, pyrelith, rimeglass, concordite and the resonance reactor are settled (open question 37). | The engine part names stay placeholders until the tier content review. |
| 117 | Schedule | The target stays March 2027 with everything in v1 (open question 60). The author's team works on Automata nearly full time. | Confirms #11 after the scope grew. The rewritten stage plans keep every feature in v1 and propose a stage for each feature added since #49 (energy in full, reactor, day and night, travel, map, chat, display names, world overview, onboarding, audio). |

## 2026-11-27 — Energy discussion

The author went through five points of the energy draft.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 118 | Machine speed | Every machine's speed can be set in its menu, as in Satisfactory. The same menu holds the upgrade slots. | Answers the tier 4 by-product trap (unburned fuel backing up into the refinery when fuel generators throttle with the rest): players underclock the refinery or the coal generators, or buffer fuel in tanks. Generator priorities (discussed) are not needed. Speed range and mainsprings: proposed below. |
| 119 | Geothermal swing | Stays as drafted (50–150 % over 60 s). Batteries cover the swing, demand spikes and fuel running out. | — |
| 120 | Wiring | Machines are wired to poles by hand, as in Satisfactory (as drafted). | No automatic connection within a pole's range. |
| 121 | Final rate test | Engine phase 6 is sized so that the required production needs about 1–2 GW. | The resonance reactor (#101) is the natural route; many gas turbines also work. Phase 6 numbers come with the tier content review. |
| 122 | Fuse | Overload trips the grid's fuse, as in Satisfactory: when demand exceeds what generators and batteries deliver, the whole grid stops until a player resets the fuse. | Replaces the brownout rule (spec *Simulation*, satisfaction ratio; GDD section 12) and the Stage 5 review focus "power fairness". Machines run at full speed or not at all, so the speed setting (#118) is the tool for fitting demand to supply. A grid on geothermal without enough batteries trips once per cycle (#119). Details proposed below. |

### Proposed, awaiting confirmation

- *(Confirmed as #123.)* **Speed range (#118).** The slider runs from 1 to 100 % on every machine from the start; each mainspring raises the maximum by 50 %, up to 250 % with three. Speed is set in whole percent.
- *(Confirmed as #123.)* **One power curve (#118).** Power draw follows speed^1.6 over the whole range (50 % → 0.33×, 150 % → 1.9×, 200 % → 3.0×, 250 % → 4.3×) instead of speed² for mainsprings only. Underclocking saves energy per item and overclocking costs extra, so "fewer fast machines or more slow ones" is a real trade-off. Core computes it from a fixed table, so it stays integer and deterministic.
- *(Confirmed as #123.)* **Upgrades per machine kind.** Mainsprings fit every machine, generators and extractors included; on a generator, output and fuel use both scale linearly with speed. Escapements fit machines that draw power or burn fuel, not generators. Harmonic cores fit production machines and extractors, not generators (double output without extra input would be free power).
- *(Confirmed as #123.)* **Fuse details (#122).** The fuse trips when demand exceeds generation plus what the batteries can discharge (50 MW each). Everything in the grid stops, and generators stop burning fuel. A player of the owning team resets it at a generator, battery or power switch of that grid; if demand is still too high, it trips again at once. A fuse that trips while nobody is near, or during catch-up, stays tripped until someone resets it, and the grid stands still meanwhile. The power panel shows a tripped fuse and its cause.
- *(Confirmed as #123.)* **Switches (#122).** A power switch (tier 2) joins or separates two grids by hand. A priority switch (tier 3) cuts off the grid behind it before the fuse would trip, so a team can protect its important lines.

## 2026-11-27 — Upgrade names, long-distance power

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 123 | Energy proposals | Confirmed as proposed: speed range (1–100 %, +50 % per speed upgrade, up to 250 %), one power curve (speed^1.6), upgrades per machine kind, fuse details, power and priority switches. | Assumed: the confirmation covers these five; the rest of the energy draft (GDD section 12) stays the working basis, its numbers starting values to tune. |
| 124 | Upgrade names | The mainspring is called **speed upgrade**, the escapement **efficiency upgrade**; the harmonic core keeps its name. | Earlier entries keep the old names; the GDD uses the new ones. |

### Proposed, awaiting confirmation

- *(Confirmed as #125.)* **Long-distance power (author's question: which tier, where does it make sense?).** The draft puts power towers in tier 5, but tier 3 is where power first has to come from far away: geothermal vents sit in the highlands (#38), while bases start in grassland or forest (#38), up to about 2 km apart (#96). With 40 m steel poles that is up to 50 poles per line. Proposed:
  - Steel poles (40 m) move to tier 2: steel is a tier 2 product, so they unlock once the team has steel (#18).
  - Power towers (150 m, 2 wires, about 20 m tall so their wires clear hills) move to tier 3, made from steel, concrete and copper wire, together with geothermal. A 2 km line takes 14 towers.
  - Superconducting towers (400 m) in tier 5, made with superconducting wire, for tier 6's three-biome network: a 2 km line takes 5 of them.
  - Drag placement (#52) for tower lines places the towers along the line at their range and wires them, showing the total cost as for belts (#61). Machines are still wired to poles by hand (#120).
  - Wires cost copper wire by length, so long lines keep the tier 1 copper wire line busy.

## 2026-11-27 — Long-distance power and insulation

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 125 | Long-distance power | As proposed: steel poles (40 m) in tier 2 once the team has steel; power towers (150 m, about 20 m tall) in tier 3 with geothermal; superconducting towers (400 m) in tier 5; dragging a tower line places and wires the towers and shows the total cost; wires cost copper wire by length. | Pole table and tier rows in the GDD updated. Machines are still wired to poles by hand (#120). |

### Open

61. **Insulation.** Answered by #126.

### Proposed, awaiting confirmation

- *(Option A confirmed as #126.)* **Insulation (open question 61).** Real overhead lines are bare as well: transmission lines are uninsulated conductors, held off their towers by glass or porcelain insulators, and only cables near people or inside buildings are insulated. Options:
  - *A. Bare lines, insulated cable later* (recommended). Wires between poles stay bare copper wire; each pole and tower carries insulators that are part of its recipe, with no separate item. Rubber brings **insulated cable** (copper wire + rubber) in tier 4 as an ingredient for tier 4–6 parts and the superconducting tower. The models show the insulators.
  - *B. Early insulation from wood.* A resin from trees (tier 2, tree farm) coats wire into an early insulated wire; rubber cable replaces it in tier 4. More realistic indoors, but one more item and one more source.
  - *C. Abstract it away.* A cable item made from copper wire, as in Satisfactory, with insulation never mentioned.

## 2026-11-27 — Insulation and superconducting wire

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 126 | Insulation | Option A (open question 61): wires between poles stay bare copper wire, as real overhead lines are; every pole and tower carries insulators as part of its recipe, with no separate item. Rubber brings insulated cable (copper wire + rubber) in tier 4. | Insulated cable is an ingredient for tier 4–6 parts and the superconducting tower (#125). The pole and tower models show their insulators. |

### Proposed, awaiting confirmation

- *(Confirmed as #127.)* **Superconducting wire (author's question: what is it made of?).** The draft names it as a tier 5 product but gives no recipe. Proposed: **copper wire + rimeglass + coolant**, made in a machine with three inputs; the coolant is used up while the wire is drawn. In the fiction, rimeglass makes copper superconduct at normal temperatures, so the wire needs no cooling once made (#76). It follows #62: tier 5's new sources (rimeglass, ice via coolant) combined with a tier 1 product, so the copper wire line stays busy until the end. Real high-temperature superconductors are copper-oxide ceramics, so copper plus a crystal is not far off. Used in superconducting towers (#125), superconducting coils (engine phase 5) and, as a rimeglass product, resonance cells (#101). Ratios come with the balance numbers.

## 2026-11-27 — Superconducting wire confirmed

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 127 | Superconducting wire | As proposed: copper wire + rimeglass + coolant, in a machine with three inputs; the coolant is used up in making it; no cooling in operation. | Recorded in the tier 5 row of the GDD. |

## 2026-11-27 — Catalogue and remaining gaps

The design now covers the systems, but not the full content: many items, machines and recipes are only named in the tier table, without recipe, machine or numbers. Open questions 62–65 frame a full catalogue; once they are answered, a catalogue draft follows for review. Questions 66–73 are remaining design gaps.

### Open

62. **Playtime target.** Answered by #128.
63. **Machine roster.** Answered by #129.
64. **Belt and pipe tiers.** Answered by #130.
65. **Where the catalogue lives.** Answered by #131.
66. **Water and the world's edge.** Answered by #132.
67. **Items between players.** Answered by #133.
68. **Item sink.** Answered by #134.
69. **UI language.** Answered by #135.
70. **Cosmetic building pieces.** Answered by #136.
71. **Weather.** Answered by #137.
72. **Settings menu.** Answered by #138.
73. **Defaults.** Answered by #139.

### Proposed, awaiting confirmation

- *(Confirmed as #128.)* **62:** about 40 hours of play for a team of three to wake the engine, roughly a semester at a few hours a week; phase 1 after about 2–3 hours, each later phase longer than the one before.
- *(Confirmed as #129.)* **63:** a Satisfactory-style roster with one machine per job shape: one input, two inputs, four inputs, smelting, alloy smelting, refining, fluid mixing. Production machines have no tiers; extractors get one tier per tiered ore (#17); speed comes from speed settings and upgrades (#118).
- *(Confirmed as #130.)* **64:** five belt tiers that double each time (30, 60, 120, 240, 480 items/min, in tiers 1 to 5); two pipe tiers for fluids and gases (300 and 600 m³/min, in tiers 2 and 4).
- *(Confirmed as #131.)* **65:** `docs/automata/catalogue.md` now, with resources, items, machines, buildings and recipes at starting numbers. Once Stage 4 brings `automata/core/src/catalog/`, the code is authoritative and the document points to it, as the GDD intro says.
- *(Confirmed as #132.)* **66:** a global sea level: terrain below it is water, so a sea surrounds the world beyond its radius and inland basins become lakes. Water pumps work on any lake or the sea; water wells stay for places without open water. Players can wade and swim slowly.
- *(Not taken: #133 shares items by drops and containers instead.)* **67:** a trade dialog between two nearby players in which both confirm; no ground drops, so no loose items to store.
- *(Confirmed as #134.)* **68:** an item sink (tier 1) and a fluid vent (tier 2) that destroy what they receive, without any reward.
- *(Confirmed as #135.)* **69:** English first, with every text in one string table, so German can follow without code changes.
- *(Confirmed as #136.)* **70:** a small cosmetic set (walls, windows, roofs, stairs, railings, lamps) without gameplay effects, since the team makes the art.
- *(Confirmed as #137.)* **71:** later, visual only, if time remains.
- *(Confirmed as #138.)* **72:** key rebinding, mouse sensitivity, field of view, view distance and graphics quality, volumes per category (#115), always day (#102), minimap on or off (#106), hints on or off (#110).
- *(Confirmed as #139.)* **73:** no team size limit below the world's maximum players; 32 players per world by default; default building limits 2 000 per player, 6 000 per team and 20 000 per world (the spec's entity cap). Whether an endgame factory at 1–2 GW (#121) fits under that cap and the tick budget is checked against the Stage 4 benchmark.

## 2026-11-27 — Catalogue frame, remaining gaps and sharing items

The author confirmed the proposals for open questions 62–73, except 67: items change hands by dropping them or through containers, not in a trade dialog.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 128 | Playtime target | As proposed (open question 62): about 40 hours of play for a team of three from first login to waking the engine, roughly a semester at a few hours a week. Phase 1 after about 2–3 hours, each later phase longer than the one before. | Sets every quantity in the catalogue: phase amounts, recipe times, extractor rates. The pacing draft's "first power grid after about 1 h" no longer fits, since power arrives with tier 2 after phase 1 (#64); assumed: about 3 h. |
| 129 | Machine roster | As proposed (open question 63): a Satisfactory-style roster with one machine per job shape: one input, two inputs, four inputs, smelting, alloy smelting, refining, fluid mixing. Production machines have no tiers; extractors get one tier per tiered ore (#17). | Speed comes from speed settings and upgrades (#118, #123). Names, footprints, power and the recipes per machine come with the catalogue, which also fills the machine gaps for steel, concrete, sulfuric acid and coolant. |
| 130 | Belt and pipe tiers | As proposed (open question 64): five belt tiers that double each time (30, 60, 120, 240, 480 items/min, one in each of tiers 1 to 5); two pipe tiers for fluids and gases (300 and 600 m³/min, in tiers 2 and 4). | Tier rows in the GDD updated. The first pipe carries the water of five water pumps (target 60 m³/min) or one resonance reactor (300 m³/min, #101). |
| 131 | Catalogue location | As proposed (open question 65): `docs/automata/catalogue.md` now, with resources, items, machines, buildings and recipes at starting numbers. Once Stage 4 brings `automata/core/src/catalog/`, the code is authoritative and the document points to it. | Same rule as the GDD intro. The catalogue draft is the next step. |
| 132 | Water and the world's edge | As proposed (open question 66): a global sea level. Terrain below it is water, so a sea surrounds the world beyond its radius and inland basins become lakes. Water pumps work on any lake or the sea; water wells stay for places without open water. Players wade and swim slowly. | The generator lowers the terrain below sea level towards the radius and keeps the spawn (#38), the biome guarantees (#71, #96) and cave entrances (#69) on land, pinned by tests. The renderer draws a water surface, the map (#106) shades water, and the movement check gains wading and swimming. Assumed: the sea level is the same in every world, not a world setting (#45); the server stops swimmers a set distance beyond the radius; buildings may stand on the ground under shallow water as on land (#57). |
| 133 | Items between players | Not the trade dialog proposed for open question 67: players share items by dropping them on the ground, where anyone can pick them up, or through containers. Assumed from "public/team containers": containers gain a third setting, **public**, next to private and team: every player in the world can put items in and take them out. | Supersedes "only one private level" in #28 and extends #72: opening a public container is the one exception to "only that team opens it"; configuring and removing it stay with the owning team and the world owner (#24). Belts and pipes still connect only to the own team's buildings (#98), so public containers are filled and emptied by hand. Picking up another team's item counts as obtained (#74); recipes and buildings still need their tier (#64, #81). Opened: dropped items in detail (74), items above a team's tier (75). |
| 134 | Item sink and vent | As proposed (open question 68): an item sink (tier 1) and a fluid vent (tier 2) destroy what they receive, without any reward. | Tier rows in the GDD updated. The vent also takes gases once they arrive (tier 5). Assumed: the statistics panel (#80) counts what they destroy as consumed. |
| 135 | UI language | As proposed (open question 69): English first, with every text in one string table, so German can follow without code changes. | Assumed: item, machine and recipe names from the catalogue go through the string table too; a test checks that every key has an English text. |
| 136 | Cosmetic pieces | As proposed (open question 70): walls, windows, roofs, stairs, railings and lamps, without gameplay effects. | The team makes their art (#111). Assumed: like every building they cost materials and count towards the building limits (#87); collision follows #104 (stairs walkable); lamps need no power and are light sources for caves and nights in the renderer. |
| 137 | Weather | As proposed (open question 71): visual-only rain and snow, later and only if time remains. | Not part of the v1 scope confirmed by #117; the stage plans list it as optional. |
| 138 | Settings menu | As proposed (open question 72): key rebinding, mouse sensitivity, field of view, view distance and graphics quality, volumes per category (#115), always day (#102), minimap on or off (#106), hints on or off (#110). | Assumed: stored per user; view distance and graphics quality per device, since they depend on the GPU. |
| 139 | Defaults | As proposed (open question 73): no team size limit below the world's maximum players; 32 players per world by default; default building limits 2 000 per player, 6 000 per team and 20 000 per world (the spec's entity cap). | The world owner adjusts both later (#87), within the server cap. Whether an endgame factory at 1–2 GW (#121) fits under 20 000 buildings and the tick budget is checked against the Stage 4 benchmark. |

### Open

74. **Dropped items.** Answered by #140.
75. **Items above a team's tier.** Answered by #141.

### Proposed, awaiting confirmation

- *(Confirmed as #140.)* **74:** dropping a stack (drag it out of the inventory window, or G for the selected hotbar item) puts it into a ground pile at the player's feet. A pile works like the dismantle crate (#89), but open to everyone: it holds whatever is dropped at that spot, shows the items' belt models (#8), and disappears when empty. Any player takes from it with E (#113). Piles never disappear on their own, since nothing respawns (#20). While it exists, a pile counts towards the building limit (#87) of the player who started it, so drops cannot fill a world, and the world owner can remove any pile (#24).
- *(First option confirmed as #141.)* **75:** one rule for use: an item can always be held, stored and passed on, but it works at most at the highest tier its holder's team has unlocked. A pickaxe from a later tier mines like the team's best pickaxe; an upgrade from a locked tier cannot be installed. This also covers a player who joins a team that is behind their solo team (#81). Engine parts and relics cannot be dropped or put into public containers, so each team still builds its own phases (#64); inside a team they move freely. Alternative: allow everything and treat it as cooperation, which the world overview (#109) shows a teacher.

## 2026-11-27 — Sharing items confirmed, player health

The author confirmed the proposals for open questions 74 and 75 (the first option for 75) and the assumption in #133. Player health (open question 59) is settled before the catalogue, since healing and protection add items to it; it is split into open questions 76–80, each with a proposal.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 140 | Dropped items | As proposed (open question 74): dropping a stack (drag it out of the inventory window, or G for the selected hotbar item) puts it into a ground pile at the player's feet. A pile works like the dismantle crate (#89) but is open to everyone: it holds whatever is dropped at that spot, shows the items' belt models (#8) and disappears when empty. Any player takes from it with E (#113). Piles never disappear on their own. | Nothing respawns (#20), so a pile that expired would destroy items for good. While a pile exists it counts towards the building limit (#87) of the player who started it, so drops cannot fill a world, and the world owner can remove any pile (#24). G joins the keys of #113. Assumed: a pile occupies its 1 m cell like a building, so nothing can be placed there until it is empty or removed. |
| 141 | Items above a team's tier | First option (open question 75): an item can always be held, stored and passed on, but it works at most at the highest tier its holder's team has unlocked. A pickaxe from a later tier mines like the team's best pickaxe; an upgrade from a locked tier cannot be installed. Engine parts and relics cannot be dropped or put into public containers; inside a team they move freely. | Each team still builds its own phases (#64). Also covers a player who joins a team that is behind their solo team (#81). Assumed: the item's tooltip says when it is above the team's tier; engine parts and relics a player carries when leaving a team go with them, as the rest of the inventory does (to confirm). |
| 142 | Public containers | Confirms the assumption in #133: containers have a third setting, **public**, next to private and team. Every player in the world can put items in and take them out. | Configuring and removing stay with the owning team and the world owner (#133). |

### Open

76. **Damage sources.** Answered by #143.
77. **Health and healing.** Answered by #144.
78. **Protective gear.** Answered by #145.
79. **Death and respawn.** Answered by #146.
80. **Damage setting, checks and display.** Answered by #147; the damage setting became the items-on-death setting of #146.

### Proposed, awaiting confirmation

- *(Confirmed as #143.)* **76:** two sources only.
  - *Falls:* harmless up to 5 m, then 10 HP per metre, so a 15 m fall from full health is fatal. Landing in water does no damage.
  - *Hazard zones:* heat in the deep desert caves where pyrelith lies (tier 4) and cold in the deep tundra caves where rimeglass lies (tier 5), computed from biome and depth like the deposits, so they need no stored data. Without the matching suit (78) a player loses 5 HP/s there: about 20 s from full health to get out.
  - Nothing else hurts: no combat or creatures (the spec's non-goals stay), no hunger, no damage from machines, belts or the reactor (#101), no drowning (players swim at the surface, #132).
- *(Confirmed as #144.)* **77:** 100 HP. Health regenerates 0.5 HP/s once a player has taken no damage for 10 s (full in about 3.5 min), so nobody is stuck at low health far from home. Two healing items (names are placeholders, recipes and amounts come with the catalogue):
  - *Salve* (tier 0, workbench): heals 40 HP. Made from *resin*, a new resource that felled trees drop next to logs and saplings (#103) and the tree farm (tier 2) produces, so healing renews as wood does (#41).
  - *Medkit* (tier 4, with the first hazard zone): heals to full.
  - Using one takes 1 s: select it in the hotbar and press the right mouse button. A healing item from a locked tier does not work (#141).
- *(Confirmed as #145.)* **78:** one suit slot next to the inventory; a suit protects while worn, as Satisfactory's hazmat suit does (inspired by, not copied). A *heat suit* joins tier 4's entry recipes and a *cold suit* tier 5's (#64), since each tier's ore lies in its zone; the cold suit could be lined with pyrelith, which holds heat. Suits have no durability (#13) and use up nothing. Swapping suits is a drag in the inventory window. A suit from a locked tier does not protect (#141).
- *(Confirmed as #146, with a world setting for items on death.)* **79:** at 0 HP the player comes back after 5 s at their team's engine link (#79), or at the world spawn if the team has none; from tier 3 they may pick a powered teleport beacon of the team instead (#105). The hotbar and the worn suit stay with the player. The other 32 slots go into a death crate at the spot, as in Satisfactory: it belongs to the player's team like the dismantle crate (#89), disappears when empty, never on its own, and is marked on the player's map (#106). Nothing is destroyed. Alternative: players keep everything, so death costs only the walk back.
- *(Confirmed as #147, without the damage setting: damage is always on.)* **80:**
  - *Setting:* a world setting **player damage** (on / off, default on) that the world owner can change at any time (#45), so a teacher can run a class world without it. With damage off, suits and healing items still exist but are not needed.
  - *Checks:* health lives on the server and is stored per player and world, next to the inventory. The movement check (#104) measures falls; the server computes hazard zones from the terrain functions; using a healing item is a player action like crafting. Nothing happens to players who are offline.
  - *Display:* a health bar with its number in the HUD, and a warning with an icon on entering a hazard zone (never colour alone, GDD section 15). A short hurt and heal sound join the audio scope (#115).
  - *Spec:* the non-goals keep combat and creatures; health from falls and hazard zones becomes part of the scope and gets a stage in the spec rewrite (#117).

## 2026-11-27 — Player health

The author confirmed the assumptions in #140 and #141 and the proposals for open questions 76–80, with one change: damage cannot be turned off. Instead, a world setting decides whether a player who dies loses their items into a death crate.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 143 | Damage sources | As proposed (open question 76): falls and hazard zones only. Falls are harmless up to 5 m, then cost 10 HP per metre; landing in water does no damage. Heat in the deep desert caves where pyrelith lies (tier 4) and cold in the deep tundra caves where rimeglass lies (tier 5) cost 5 HP/s without the matching suit (#145). No combat, creatures, hunger or drowning, and no damage from machines, belts or the reactor. | The spec's non-goals (combat, creatures) stay. Zones are computed from biome and depth like the deposits and need no stored data. Assumed: a zone covers the caves below the depth where its ore starts, so every pyrelith and rimeglass deposit lies inside one; whether the desert and tundra vaults (#67) lie inside comes with the ruins in the catalogue. |
| 144 | Health and healing | As proposed (open question 77): 100 HP, regenerating 0.5 HP/s once a player has taken no damage for 10 s. The *salve* (tier 0, workbench) heals 40 HP and is made from *resin*, a new resource that felled trees drop next to logs and saplings (#103) and the tree farm (tier 2) produces. The *medkit* (tier 4) heals to full. Using one takes 1 s: select it in the hotbar and press the right mouse button. | Resin joins the tree's yields and the tree farm's output; amounts and recipes come with the catalogue (names are placeholders). The right mouse button joins the keys of #113. A healing item from a locked tier does not work (#141). Assumed: the hotbar (#112) holds healing items as well as tools. |
| 145 | Protective gear | As proposed (open question 78): one suit slot next to the inventory; a suit protects while worn. The heat suit joins tier 4's entry recipes, the cold suit tier 5's (#64). Suits have no durability (#13) and use up nothing. | The cold suit may be lined with pyrelith, which holds heat; recipes come with the catalogue. A suit from a locked tier does not protect (#141). Assumed: the suit slot is not one of the 40 inventory slots (#112). |
| 146 | Death and respawn | As proposed (open question 79): at 0 HP the player comes back after 5 s at their team's engine link (#79), or at the world spawn if the team has none; from tier 3 they may pick a powered teleport beacon of the team instead (#105). New world setting **items on death**: *death crate* or *keep everything*. With the death crate, the hotbar and the worn suit stay with the player; the other 32 slots go into a crate at the spot that belongs to the player's team like the dismantle crate (#89), disappears when empty, never on its own, and is marked on the player's map (#106). | Replaces the damage setting proposed for open question 80. Nothing is destroyed either way. Assumed: *death crate* is the default, and the world owner can change the setting at any time, like the building limits (#87), since generation does not depend on it. |
| 147 | Health checks and display | As proposed (open question 80), without the damage setting: damage is always on. Health lives on the server, stored per player and world next to the inventory. The movement check (#104) measures falls, the server computes hazard zones from the terrain functions, and using a healing item is a player action like crafting. Nothing happens to players who are offline. The HUD shows a health bar with its number and a warning with an icon on entering a hazard zone; a hurt and a heal sound join the audio scope (#115). | Health from falls and hazard zones becomes part of the v1 scope and gets a stage in the spec rewrite (#117). |
| 148 | Confirmed assumptions | #140: a pile occupies its 1 m cell, so nothing can be placed there until it is empty or removed. #141: engine parts and relics a player carries when leaving a team go with them, as the rest of the inventory does. | Accepted: a leaving player can deliver carried engine parts for their solo team. |

## 2026-11-27 — Health assumptions confirmed

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 149 | Confirmed assumptions | #143: a hazard zone covers the caves below the depth where its ore starts. #144: the hotbar holds healing items as well as tools. #145: the suit slot is not one of the 40 inventory slots. #146: *death crate* is the default, and the world owner can change the setting at any time. | Already reflected in GDD sections 4, 5 and 16. Whether the desert and tundra vaults lie inside a zone still comes with the ruins in the catalogue. |

## 2026-11-27 — Catalogue draft

The author asked to go straight to drafting. [`catalogue.md`](catalogue.md) holds the first full draft (#131): resources and deposits, extractors, tools and gear, items and recipes by tier, the machine roster, logistics and storage, power buildings, building pieces, engine phases with quantities and reference factories, ruins, loot tables and alternative recipes. Its numbers come from a recipe model that checks rates, machine counts, raw needs and power for each phase. Nothing in it is decided yet; the choices that need the author are open questions 81–89.

### Open

81. **Catalogue as working basis.** Is the draft accepted as the working basis, with every number open to tuning in playtests?
82. **Burner extractor and the tier 1 belt.** #93 asks for more than 30 items/min from the burner extractor; #130 sets the tier 1 belt to 30 items/min. Which gives way?
83. **Workbench scope.** Workbench crafting is instant (#77), so a workbench that makes every part makes the constructor pointless. Where does the workbench stop?
84. **Smelting.** Does smelting move to an electric machine in a later tier, or does the furnace stay the only smelter?
85. **Electric extractor tiers.** Do extractor Mk2–Mk5 differ only in what they mine, or also in rate?
86. **Phase sizing.** How are the engine phase quantities sized against the pacing targets (#128)?
87. **Vaults in hazard zones.** Do the desert and tundra vaults lie inside the heat and cold zones (#143, #149)?
88. **Spawn guarantees.** Which deposits does the generator guarantee near the spawn, and at what distance (GDD section 6, #88)?
89. **Names.** Which placeholder names stay?

### Proposed, awaiting confirmation

- *(Confirmed as #152, with 2 resin/min from the tree farm.)* **81:** yes. Numbers are starting values; the first playtests tune phase quantities before recipes (catalogue section 11). Additions that go beyond earlier decisions and come with this confirmation:
  - Intermediates *rotor* (tier 2, so the motor keeps its three ingredients without a four-input machine before tier 3) and *concordite blend* (tier 6, the first of two fusing steps).
  - An *advanced scanner* in tier 3 as the GDD's "later upgrade" that finds ruins.
  - The tree farm needs 10 m³ water/min and yields 1 resin/min next to 12 wood; the salve also runs in a constructor, the medkit (2 salve + 1 plastic) in an assembler.
  - Gas rules: a gas network carries its weakest pipe's capacity times its pressure in bar; the mixer takes gas from 0.5 bar; compressors move up to 600 m³/min (at 1 bar) and raise pressure up to 5 bar; pressure tanks hold up to 10 bar.
  - Container sizes: wooden chest 16 slots (tier 0), storage container 32 (tier 2), steel container 48 (tier 3); tanks and pressure tanks 400 m³.
- *(Superseded by #150: belt T1 grows to 60/min instead.)* **82:** keep the burner extractor at 40 items/min. On a normal deposit the belt is then the bottleneck from the first line on, which makes the status display and the speed setting the first lesson: at 75 % the extractor fits the belt and burns about 37 % less fuel per minute (#123).
- *(Confirmed as #153.)* **83:** the workbench makes tools, suits, healing items, upgrades, scanners and the parts of tiers 0 and 1. From tier 2 on, parts come only from machines, so automating pays off. Tier 2's first buildings (water pump, coal generator, wooden poles, pipes, extractor Mk2) cost tier 1 parts; the constructor costs iron ingots, which a furnace smelts from hand-mined iron ore. This narrows GDD section 8's "until machines take over" to a fixed line.
- *(Not taken: #154 adds an electric smelter in tier 2.)* **84:** the furnace stays the only smelter and burns wood, charcoal or coal in every tier; the foundry (alloys) draws power. Coal stays needed to the end (about 28 coal/min at the phase 6 reference factory), and a furnace hall keeps a fuel belt to plan.
- *(Not taken: #155 raises the rate with each tier.)* **85:** all electric extractors yield 60 items/min at 5 MW; a higher tier only widens what they mine. Rate grows through speed upgrades and pure deposits, up to 300 items/min, so the faster belt tiers find a use. One extractor per job keeps the roster to one building per tier (#129).
- *(Confirmed as #156.)* **86:** each phase asks for about 60–105 minutes of output from a reference factory for that phase (catalogue section 9); the rest of the phase's time goes into building, exploring and fetching the relic. A team that builds bigger finishes sooner.
  - Phase 1: 150 wired frames, 150 brick housings (about 2.5 h from first login).
  - Phase 2: 350 motors, 350 reinforced casings, 350 wired frames (6.5 h).
  - Phase 3: 600 resonant coils, 750 storage cells, 900 motors, humming relic (12.5 h).
  - Phase 4: 1 400 heat exchangers, 1 800 polymer housings, 1 400 resonant coils, ember relic (20 h).
  - Phase 5: 2 000 superconducting coils, 2 000 cryo lattices, 2 000 heat exchangers, frost relic (30 h).
  - Phase 6: 20 concordite assemblies per minute held for 10 minutes, concord relic (40 h). Its reference factory draws about 1.3 GW (#121), which one resonance reactor covers.
- *(Confirmed as #157.)* **87:** yes. Desert vaults lie in the heat zone and tundra vaults in the cold zone, so the suit unlocked with the previous phase (#145) is the key to the relic. Vault puzzles: delivery (grassland, forest), pipe routing (highlands), holding 40–45 MW into the door (desert), holding a gas chamber at 3–3.5 bar (tundra); the ancient seal needs the concordite pickaxe, then 4 superconducting coils/min while 200–210 MW flow in, for 3 minutes.
- *(Confirmed as #158.)* **88:** a stone deposit within 100 m of the spawn, copper ore and coal within 200 m, limestone and open water within 500 m, iron ore within 1 km. Pinned by the generator test next to #71 and #96; still no guarantee per team (#88).
- *(Confirmed as #159.)* **89:** keep the draft's names as placeholders until the string table (#135) and the team's art (#111) give a reason to change them: the engine parts, *extractor Mk2–Mk5*, the relics (*humming*, *ember*, *frost*, *concord*), *resin*, *salve*, *medkit* and the alternative recipes. The GDD's "electric extractor" becomes extractor Mk2.

## 2026-12-02 — Belt and pipe capacities

The author asked whether belts and pipes keep up with each tier, and set the rule: scale them so each tier has headroom for merging without making the next tier's belt or pipe useless; belts and pipes are not boostable. The numbers below come from the recipe model behind catalogue section 9, reading each phase's biggest per-item line (40, 72, 200, 256, 360 and 684 items/min for tiers 1–6).

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 150 | Belt and pipe capacities | Each tier's belt and pipe carries that tier's biggest line with room for merging (about 1.2× or more), and stays below the next tier's biggest line, so every new tier has a job. Belts and pipes cannot be boosted: no speed upgrades, no harmonic cores. Belts: **60, 120, 240, 300, 800** items/min in tiers 1–5. Pipes: **240** m³/min (tier 2) and **600** m³/min (tier 4). Tiers and costs stay as in #130; the numbers replace #130's. | Answers open question 82: the burner extractor (40/min) fits belt T1, and #93 stands. An extractor Mk2 fills belt T1 exactly, so merging electric extractors needs belt T2. Belt T4 carries one pure extractor with three speed upgrades (300/min); boosted extractors may outrun smaller belts. One resonance reactor (300 m³/min) now needs pipe T2. The check tables live in catalogue section 6; tier rows and logistics sections of the GDD updated. Tier 4's step is the smallest (256 vs. belt T3's 240), because phase 4's lines grow little (open question 86). |
| 151 | Gas pressure in pascal | Gas pressure stays a throughput multiplier, measured in kPa instead of bar: a gas network carries its weakest pipe's capacity times its pressure over 100 kPa; gases are measured in m³ at standard pressure (100 kPa). | Converted 1 bar = 100 kPa: gas extractors push up to 100 kPa, turbines need 200 kPa, mixers take gas from 50 kPa, compressors reach 500 kPa, pressure tanks hold 1 000 kPa, the tundra vault asks for 300–350 kPa. Assumed: the HUD shows kPa and the simulation counts whole pascals. |

### Open

90. **Pipe T2's tier.** Pipe T2 arrives in tier 4 (#130), but tier 4's biggest fluid line (120 m³/min of crude oil) fits pipe T1, so pipe T2 has no job before tier 5. Does it move?

### Proposed, awaiting confirmation

- *(Confirmed as #160.)* **90:** move pipe T2 to tier 5, with natural gas. Two gas extractors (300 m³/min at 100 kPa at most) already exceed pipe T1, and the wells' side of a turbine plant (450 m³/min for three turbines) needs pipe T2, while the compressed side fits pipe T1 at 200 kPa. Its cost (steel + plastic) still works. Tier 6's reactor water (about 410 m³/min with production) keeps it in use.

## 2026-12-02 — Catalogue review

The author answered open questions 81 and 83–90 and the energy assumption of #123. Asked whether the tree farm's numbers make sense: its 12 wood/min match phase 2's need (6 wired frames/min); its wood is worth exactly its 3 MW as fuel, so it is no power source (underclocked to about a third it nets about 0.3 MW per farm, which is harmless); only its resin was low against a felled tree. After #154 and #155 the reference factories were re-checked with the recipe model.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 152 | Catalogue | As proposed (open question 81): `catalogue.md` is the working basis, every number a starting value to tune in playtests, phase quantities before recipes; including its additions (rotor, concordite blend, advanced scanner, the tree farm's water, gas rules as in #151, container sizes). Changed: the tree farm yields 12 wood + 2 resin per minute, as two felled trees (6 wood : 1 resin each). | The GDD drops the **Draft** markers the catalogue settles (biomes, spawn, ruins, tier ladder, machine upgrades) and points to it. |
| 153 | Workbench scope | As proposed (open question 83): the workbench makes tools, suits, healing items, upgrades, scanners and the parts of tiers 0 and 1; from tier 2 on, parts come only from machines. | GDD section 8 narrowed to that line. |
| 154 | Electric smelter | Not the proposal (open question 84): an **electric smelter** arrives in tier 2. It runs every furnace recipe at twice the furnace's speed (60 copper ingots/min), draws 6 MW and burns no fuel. | Smelting is the one job shape with two machines, an exception to #129. The furnace stays for tiers 0–1 and as a fallback; coal stays needed for steel and coal generators, no longer for smelting. Assumed from the proposal made for tier 3: speed, power and footprint (2 × 2 × 2). A tier 2 entry recipe may only cost tier 1 items, so it is a normal tier 2 building costing 10 iron plate, 10 stone brick and 8 copper wire, and follows the constructor. Phases 2–6 now use 3, 5, 11, 9 and 16 smelters instead of 4, 10, 18, 15 and 29 furnaces. |
| 155 | Extractor rates | Not the proposal (open question 85): each extractor tier mines 30 items/min more: Mk2 60, Mk3 90, Mk4 120, Mk5 150, drawing 5, 7.5, 10 and 12.5 MW (the same energy per item). | On a normal deposit each fits its own tier's belt with at least 2× room; a pure Mk5 with three speed upgrades (750/min) fits belt T5 (#150). Phases 3–6 need 8, 9, 9 and 12 extractors instead of 9, 13, 15 and 24, so late phases need fewer deposits. |
| 156 | Phase sizing | As proposed (open question 86): each phase asks for about 60–105 minutes of a reference factory's output; quantities as in catalogue section 9; about 2.5, 6.5, 12.5, 20, 30 and 40 h from first login. | Reference factory power after #154 and #155: 85, 294, 533, 703 and 1 367 MW for phases 2–6. One resonance reactor (1.5 GW) still covers phase 6 with its fuel lines; four coal generators cover phase 2 with theirs. |
| 157 | Vaults in hazard zones | As proposed (open question 87): desert vaults lie in the heat zone, tundra vaults in the cold zone; puzzles as in catalogue section 10. | The suit unlocked with the previous phase (#145) is the key to the relic. |
| 158 | Spawn guarantees | As proposed (open question 88): a stone deposit within 100 m of the spawn, copper ore and coal within 200 m, limestone and open water within 500 m, iron ore within 1 km; no guarantee per team (#88). | Pinned by the generator test next to #71 and #96. |
| 159 | Names | As proposed (open question 89): the catalogue's names stay placeholders until the string table (#135) and the team's art (#111) give a reason to change them. The GDD's "electric extractor" becomes extractor Mk2. | Covers the electric smelter too. |
| 160 | Pipe T2's tier | As proposed (open question 90): pipe T2 moves from tier 4 to tier 5. | Arrives with natural gas, where two gas extractors already exceed pipe T1; tier 6's reactor water keeps it in use. |
| 161 | Energy draft | The assumption of #123 confirmed: GDD section 12 (generators, fuels, batteries, dispatch, fuse, poles) is the working basis, its numbers starting values. | Section 12 drops its **Draft** marker. |

## 2026-12-02 — Plan rewrite

The author asked for a last scan of the design, an analysis of the codebase and a new spec and plan that fully replace the old ones, and delegated the technical decisions that follow from the code. The new spec is [`2026-12-02-automata-design.md`](../superpowers/specs/2026-12-02-automata-design.md) (section 3 gives the reasons for each decision below); the six stage plans sit next to it in `docs/superpowers/plans/`. The 2026-11-13 spec and plans are deleted (#54).

**Scan findings.** The GDD's healing table still said "with the catalogue"; it now names the salve and medkit recipes. Otherwise the GDD, the catalogue and this log agree.

### Decided (delegated to the rewrite; each can be revisited)

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 162 | Connection | One WebSocket per game session, `/ws/game/:assignment`, carries the main menu and, after entering a world, the world traffic. The backend checks access and pipes bytes; it does not import `automata-core`. | Review A1 and A3 shrink to the frontend; the backend image build stays as it is. Supersedes the old spec's REST world list and per-world WS path. |
| 163 | Game assignment shape | A game assignment carries only type, description and lab sheet; the loader rejects steps, terminals, editable files, stop commands, provider and submission fields, `isExam` and instance lab sheets for it, in the file loader and in the MongoDB path (A6). The frontend parses assignment types tolerantly. | Removes the deploy-order trap of `z.enum` (review, smaller findings). |
| 164 | Builds | The frontend and all-in-one images build from the repo root; core is declared as `file:../automata/core`; CI path filters gain `automata/**`, a core and server job and an `automata-server` image. | Answers review A1 and A2. |
| 165 | Server runtime | `automata-server` runs on ts-node like the backend, worker threads with `ts-node/register/transpile-only`; core is consumed as TypeScript source. Fallback: a `tsc -b` build, if Stage 1 Task 1's check fails. | — |
| 166 | Messages | JSON control messages and binary hot-path messages in one framing; guards in core, no schema library; the server sends reason codes, never text. | Keeps core and server free of new dependencies; texts come from the string table (#135). |
| 167 | Runs | Belts, pipes and wires are stored as runs between two anchors (belts and pipes at most 16 m, #60; wires pole to pole); a run counts as one building. | Keeps endgame factories under the entity cap and the tick budget (#139). |
| 168 | Heights | Sea level y = 0, bedrock −160 m, build ceiling +192 m. | — |
| 169 | Persistence | Collections as in spec section 8.4: worlds, profiles, teams, team progress, players, entities, sim state, world objects, stats. | Replaces the old list (no course, group or sandbox worlds, no grading metrics). |
| 170 | Statistics | Minute buckets per team and item kept 24 h; totals kept for the world's life; catch-up adds to the totals and shows a summary, without minute buckets. | Completes #80. |
| 171 | MongoDB-mode bug | `Configuration.ts` exports a copy of the assignment map, so assignments loaded from MongoDB never reach the routes (verified on 2026-12-02: 26 entries before and after `updateEnvironments(new Map())`). Raised as an issue and fixed in its own PR, not in Automata. | Review A6's premise does not hold today; game validation runs in both paths (#163), so a later fix cannot open a hole. |
| 172 | Frontend tests | Vitest, React Testing Library and jsdom as dev dependencies, as AGENTS.md prescribes. | — |
| 173 | String table | In the frontend (`frontend/src/automata/i18n/`), keyed by catalogue ids, UI keys and reason codes; a test checks every key has an English text. | Completes #135. |
| 174 | Models | GLB through a small in-repo parser; placeholders built in code until a model exists. | No glTF library needed (#51, #111). |
| 175 | Write ownership | The server's main thread writes metadata of unloaded worlds; a loaded world's worker owns every write for it. | No locks between threads. |
| 176 | Plan granularity | Stage 1 is planned to step level; Stages 2–6 to task level, refined at each stage's start. | Same approach as the old plans. |

## 2026-12-02 — Stage 1 implementation

Stage 1 started with Tasks 1 and 2 (workspaces, protocol in core). Task 1's check for #165 passed: ts-node compiles and type-checks the linked core sources without an `ignore` override, and a worker thread started with `ts-node/register/transpile-only` imports core in about 100–160 ms on Node 22, so the `tsc -b` fallback is not needed. While writing the lobby messages, the plan's `userId` turned out to conflict with #108: the plaintext auth provider uses the username as the user id.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 177 | Member ids | Lobby messages address world members by an opaque, world-scoped member id (`memberId`), never by the platform user id; the world server maps member ids to user ids. Bans stay stored by user id (#108). | Platform user ids never leave the world server, so no username reaches world admins of public worlds through an id. Replaces `userId` in SetWorldRole, Kick, Ban, Unban and TransferOwnership (Stage 1 Task 2); Stage 1 Task 6 generates and stores the ids. |

## 2026-12-02 — Tracking issue

[issue 443](https://github.com/prona-p4-learning-platform/learn-sdn-hub/issues/443), "Extending consoles to allow GPU-intense content", is assigned to the authors and has no description. Its title speaks of extending the consoles, but Automata runs in its own view, and the spec excludes embedding the game as a terminal tab.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 178 | Tracking issue | [issue 443](https://github.com/prona-p4-learning-platform/learn-sdn-hub/issues/443) tracks Automata as a whole. The environment view's consoles are not extended for GPU content. | The spec's non-goal "embedding the game as a terminal tab" stays; the game keeps its own view `/game/:assignment`. |

### Proposed, awaiting confirmation

- **Closing the tracking issue.** The issue closes with the merge of `feature/lax-trauty-automata` into `master` after Stage 6 (v1), through `Closes #443` in that PR; stage PRs into the feature branch do not close it. No step in the plans merges into `master` yet, so Stage 6's plan gains that step. A short comment on the issue now states the scope (Automata, link to the spec) and this closing point, since the title still says "extending consoles".

## 2026-12-02 — Stage 1 Task 4: the proxy

While writing the proxy (Stage 1 Task 4), the plan's internal hello `{ token, user: { id, username, role } }` "from the verified JWT" turned out to have no id to send: `createUserLogin` (`backend/src/service/user.service.ts`), the only place that signs platform tokens, signs username, group number, role and session id; `TokenPayload.id` is declared but never set or read. The spec also left open how the proxy and the world server meet on the wire.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 179 | Platform user id | The internal hello sends the platform username as `user.id`, next to `username`. The world server keys owners, members and bans by this id (#108, #177). | The platform already keys users by username (`filterAssignmentList`, `GetUserAccount`; `MemoryPersister` sets `_id` to the username), and it has no rename feature. Login stays unchanged; per #177 the id never leaves the world server. |
| 180 | Proxy wire details | The world server's session endpoint is `AUTOMATA_SERVER_URL` + `internal/session` (a path prefix is kept; ws maps http and https to ws and wss). The hello is the first upstream frame, a **text** frame with JSON `{ token, user: { id, username, role } }`, `role` `null` when the JWT has none; after it, browser frames are forwarded unchanged, binary as binary. Refusals send a Notice frame (`0x02` + JSON `{ code }`) and close: `access.denied` with 4403, `server.unavailable` with 1013 (URL or token unset, the connection fails, or the world server closes before it opened). Exceeded limits (frame over 64 KiB, more than 64 KiB held before the upstream opens, `bufferedAmount` over 1 MiB) close both sides with 1009, without a Notice. When one side closes, the other closes with the same code and reason if ws can send it, otherwise with 1000 (closed without a code) or 1011 (dropped). | Stage 1 Task 5's host accepts upgrades on `/internal/session` and reads the hello from the first text frame; a close with 4401 for a wrong token reaches the browser unchanged. The frontend (Task 7) reads the Notice codes; close codes are secondary. |

### Confirmed by the author (2026-12-28)

All as written below.

- **Failing access check.** If the access check itself fails (an auth provider throws, e.g. the user database is unreachable), the proxy sends `Notice{server.unavailable}` and closes with 1011, rather than `access.denied`: the user is not refused, the platform is failing, and trying again later is the right advice. Implemented this way in Stage 1 Task 4.

## 2026-12-02 — Stage 1 Task 5: the world server

While building the world server (Stage 1 Task 5), three cases came up that neither the plan nor this log covered: a user with two sessions, entering a world before choosing a display name, and the loaded-world cap of spec section 17. The author decided them (#181–#183). The smaller wire details the server needed are proposed below.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 181 | Sessions per user | The world server keeps one game session per user. A newer session (a second tab, a reconnect) replaces the older one, which gets `Notice{session.replaced}` and is closed with 4409. | Stage 3 stores players per world and user, so a user is never two players in one world; a dropped connection never blocks reconnecting. The frontend (Task 7) does not reconnect automatically after `session.replaced`, so two tabs do not take turns. New reason code `session.replaced`. |
| 182 | Entering without a display name | `EnterWorld` is refused with `displayName.required` until the user has chosen a display name; a username never stands in for one (#108). | The frontend asks for the name at the first start (Task 7); Task 6 Step 8 adds `SetDisplayName` with its rules. New reason code `displayName.required`. |
| 183 | Loaded-world cap | At `AUTOMATA_MAX_LOADED_WORLDS`, entering a world that is not loaded first unloads the loaded world that has been empty longest; only if every loaded world has players does `EnterWorld` answer `server.busy`. | New reason code `server.busy`. |

### Confirmed by the author (2026-12-28)

All as written below.

- **Close codes of the world server.** 4401 when the internal hello is missing after 10 s, malformed, or carries a wrong token, without a Notice, since the peer is not authenticated (#180 passes the code on to the browser); 1002 after `Notice{protocol.version}` or `Notice{protocol.malformed}`; 4409 for #181; 1011 when a world's worker dies; 1001 on shutdown. The frontend (Task 7) can treat 4401 like `server.unavailable`: a deployment fault, not the user's. Implemented this way in Stage 1 Task 5.
- **PlayerStates** lists every player in the world, the receiver included, so one encoded frame serves the whole world; the client skips its own `playerId` (from `Welcome`). Stage 2's area of interest replaces this.
- **Frames around EnterWorld.** The world server passes a world's frames only to sessions still in that world. When a session leaves a world and enters it again, frames of its earlier stay can still arrive between `Result{ok}` and the new `Welcome`; the client ignores in-world frames from its `EnterWorld` until the next `Welcome` (Task 7's `GameConnection`).
- **`lastActiveAt`** of a world is when its last player left (at shutdown with players inside, the shutdown time), written by the world's worker when it unloads the world (#175); until someone has played, it is the creation time. The admin tab's "last activity" (spec section 16) shows it.
- **Store failures.** When the world server's store fails (e.g. MongoDB unreachable), a request is answered with `server.unavailable`, the proxy's "try again later"; the code's comment in `codes.ts` says so.

## 2026-12-03 — Stage 1 Task 6: lobby, worlds and moderation

While building the lobby (Stage 1 Task 6), eight rules turned out to be open: how non-members get into public worlds, what platform admins may do to a world owner, how a member leaves a world, what a session hears when it is removed from its world, how members learn about a deletion, what presets set, the character rules for names, and how long lists fit one frame. The author decided them (#184–#191). The wire details the lobby needed are proposed below.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 184 | Entering public worlds | Entering a public world makes the user a member (player), so it appears under their worlds and they get a member id; a private world needs membership (an invite code). Platform admins enter every world, also when it is full or they are banned, and do not become members of private worlds they visit. | Kick, ban and roles work in public worlds through the member id (#177); a kicked player comes back to a public world from the public list. |
| 185 | Platform admins and the owner | Platform admins have world-admin rights in every world (invite codes, members, kick, ban, unban) and act against world admins and the owner: they can kick the owner out of the running world and ban them. The owner stays owner (and member) but cannot enter until unbanned or the world is transferred. Settings, roles, transfer, deletion and restore stay the owner's in game; platform admins use the admin tab (Stage 6) for those. | Refines #82's "platform admins against the world owner". |
| 186 | Leaving a world | New lobby request `QuitWorld{worldId}`: a member ends their own membership (a code brings them back, as after a kick); the owner gets `permission.denied` until they have transferred ownership (#44). | Gives #44's "the owner cannot leave without transferring" something to guard. |
| 187 | Removed while inside | A session whose player is kicked or banned, or whose world is deleted, gets `Notice{world.kicked}`, `Notice{world.banned}` or `Notice{world.deleted}`, is taken out of the world (the others get `PlayerLeft`) and stays connected in the main menu. | Answers what Stage 1 Task 5 left open. The frontend (Task 7) shows the reason in the menu. |
| 188 | Deleted worlds for members | During the grace period a deleted world stays in its members' "mine" list, marked with its purge time (`WorldSummary.purgeAt`); the owner restores it from there. It cannot be entered, is not in the public list, and its codes are refused (`world.deleted`). | #44's "members get a notice" without per-member state. |
| 189 | Presets | A preset sets deposits and surface resources only; world size, relief and biome size stay the creator's choice. A world's preset is derived from its stored settings: the matching preset, or `custom`. | New string-table key `custom` (Task 7). |
| 190 | Names | Display names and world names: 1–32 code points of letters (any script), combining marks, digits, spaces and `- _ . '`; no space at either end and no two in a row, no control or invisible characters; names need not be unique. A display name can be changed in the lobby at any time; a world shows the new one from the user's next enter. | `core/src/world/names.ts`; the lobby answers `name.invalid` (#108). |
| 191 | List sizes | So every answer fits one 64 KiB frame: world lists hold at most 100 worlds (public: most players first, then latest activity; "mine": owned first, then latest activity); `ListMembers` pages by 100 from an optional `offset` and returns the total; a world holds at most 50 active invite codes (`invite.limit`). | `ListMembers.offset` and `MembersData.total` in the protocol. |

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way in Stage 1 Task 6.

- **Settings on the wire.** `CreateWorld.settings` takes `seed`, `worldSize`, `relief`, `biomeSize`, `deposits` and `surfaceResources`, each optional (missing → default). The options are indices into their lists in `core/src/world/settings.ts` (never reordered); the seed is a u32 (spec section 9 hashes with `Math.imul`). A numeric seed is used as is, a text seed (1–64 code points) is hashed in core with FNV-1a 32 over its UTF-8 bytes, a missing seed is a random u32 from the server's CSPRNG; only the integer is stored. Values outside core's bounds fail the guard (`protocol.malformed`); a world size above `AUTOMATA_MAX_WORLD_RADIUS` answers `settings.limit`.
- **New reason codes:** `world.limit`, `world.deleted`, `world.banned`, `world.kicked`, `settings.limit`, `name.invalid`, `confirm.mismatch` (DeleteWorld), `member.notFound` (also for Unban without a ban), `member.notAdmin` (transfer to a non-admin), `invite.limit`.
- **New wire pieces.** `GetWorld{worldId}` (tag 0x24, members and platform admins) gives a world's details for the settings dialog, with the caller's role and member id; `QuitWorld` is tag 0x23. Result data shapes and their client guards live in `core/src/protocol/lobbyData.ts`: `{worldId}` for CreateWorld and JoinWithCode, `{code, expiresAt}` for CreateInvite, the active codes for ListInvites, and for ListMembers entries `{memberId, role, since, banned?, displayName?, username?}`: owner, admins (by appointment), players (by join), then banned users (newest first, with the role they had). Times are ms since the epoch. JoinWithCode makes the user a member but does not enter the world.
- **Display name at the first start.** Right after the server's Hello, a user without a display name gets `Notice{displayName.required}`, so the client asks before anything else (#182); reading one's own profile comes with the settings sync (#138, Stage 2).
- **Limits.** Worlds waiting for their purge do not count towards `AUTOMATA_MAX_WORLDS_PER_USER`; creating, restoring and a transfer to a new owner at the limit answer `world.limit`. A new world starts with 32 players and building limits 2 000 / 6 000 / 20 000 (#139), each lowered to the server cap if that is lower. Lowering a limit removes nobody and nothing (#87). Variable bounds: worlds per user 1–1000, radius 4096–16384, players 1–65535, buildings 1–2³²−1, grace days 0–365.
- **Ids and codes.** World and member ids are 96 bits from the CSPRNG (16 base64url characters). Invite codes are 13 characters of Crockford base32 (65 bits), shown as `XXXX-XXXX-XXXXX`; redemption accepts lower case, missing dashes and the look-alikes O, I, L. Codes are stored without dashes; revoked and expired codes are kept (#26), so redeeming them answers `invite.invalid` or `invite.expired`; the creator is stored but not listed.
- **Redemption rate limit (#22):** per user, 5 attempts at once, then one every 12 s; every attempt counts; kept in memory.
- **Check order.** The caller's rank is checked before anything that would tell whether a member id, ban or code exists. Changes to a deleted world answer `world.deleted`, except RestoreWorld and QuitWorld (members dismiss a deleted world by quitting it); lists, ListInvites, ListMembers and GetWorld still answer. A non-member entering a private world gets `permission.denied`. DeleteWorld needs the exact name, case included. RestoreWorld on a world that is not deleted answers `ok`; past the grace period it answers `world.notFound`.
- **Transfer, unban, banned owner.** On a transfer the former owner becomes a world admin, appointed at the transfer. Unban lifts the block only: the user comes back with a code or, for a public world, from the list. A banned owner keeps the owner's lobby rights; the ban only keeps them out of the world (#185). A banned platform admin enters a public world without becoming a member.
- **Usernames** in member lists are the user ids (#179), shown under #108's rule.
- **Write path (#175).** The lobby runs one request per world at a time and replaces whole lists (members, invites, bans). For a loaded world the change goes to its worker as `update` and the worker writes it (`updated` answers); for any other world the main thread writes it, and a load waits for that write. The purge job runs at startup and then every 24 h, under the same per-world order, and leaves a still-loaded world for the next run.
- **Growth to watch.** Every visitor of a public world stays a member, and expired or revoked codes stay stored; both grow a world's document. Fine for v1 sizes; revisit if a world nears MongoDB's 16 MB document limit.

## 2026-12-03 — Stage 1 Task 7: the frontend

While building the frontend (Stage 1 Task 7), three points turned out to be open, and a fourth came from the author's first test (moderating from inside a world, #195): the plan's lab sheet drawer was to import "the Markdown/Mermaid components of `Environment.tsx`", which exports none (it renders `ReactMarkdown` inline and runs mermaid in its own effects); `@testing-library/react` 16 requires `@testing-library/dom` as a peer dependency, which spec section 24 does not list; and nothing said what the game view does in a browser without WebGPU. The author decided them (#192–#195). The smaller details the frontend needed are proposed below.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 192 | Lab sheet drawer | `LabSheetDrawer` renders the sheet with `react-markdown` and `mermaid` itself, with the same calls as `Environment.tsx`; the environment view stays untouched. | About 20 lines resemble `Environment.tsx`; no refactoring of the environment view. Replaces "(imported)" in Stage 1 Task 7 Step 4. |
| 193 | Without WebGPU | The main menu works in every browser (lists, create, join with code, invite codes, members, settings); a `NoWebGpu` banner says that entering a world needs WebGPU, and Enter is disabled. | A teacher can manage a class world from any browser. Spec section 10. |
| 194 | `@testing-library/dom` | Declared in the frontend's dev dependencies, as the install instructions of `@testing-library/react` prescribe. | Spec section 24 lists it next to #172's packages. |
| 195 | Moderation inside a world | While the mouse is free (after Esc), the world view shows Leave world and, by role, the same World settings (details), Members and Invite codes dialogs as the main menu's world row; quitting stays in the main menu. | Owners, world admins and platform admins kick, ban and manage codes without leaving the world; the world server already answers lobby requests during a stay. No plan had an in-world menu (Stage 2's settings dialog is the player's own settings, #138; Stage 6's world overview is teams and statistics, #109). Spec section 16. |

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way in Stage 1 Task 7.

- **Reconnecting.** A dropped connection is retried after 1 s, then 2, 4, 8, 16 and 30 s (reset after the server's Hello): for 1006, 1001 (shutdown), 1011 (a world's worker died), 1013 or `Notice{server.unavailable}`, and 4401 (shown as `server.unavailable`, a deployment fault). No automatic retry after `session.replaced` (#181), `access.denied`, `protocol.version`, `protocol.malformed` (also 1002 and 1009 without a Notice) and a refused login; the view offers "Reconnect" (for `protocol.version`, "Reload page"). After a reconnect the session is in the main menu; it does not enter the earlier world again. Open requests answer `client.disconnected` when the connection closes and `client.timeout` after 30 s.
- **The client's own codes.** `client.timeout`, `client.disconnected`, `client.connectionLost` and `client.authFailed` are string-table keys of the frontend, not reason codes (#166 is about what the server sends). A text frame before the server's Hello is the backend's handshake refusing the JWT (`websocket/index.ts`), shown as `client.authFailed` ("log in again").
- **Wire conventions of positions.** y is up, x east, z south (north is −z); `Move` and `PlayerStates` give the player's feet; yaw is the compass heading, 0 north and 16 384 (a quarter turn) east, growing clockwise seen from above. The eye is 1.6 m above the feet. Every player starts at the origin, as the world server places them. Stage 2's movement check builds on this.
- **Presence.** Other players are drawn 150 ms in the past (1.5 `PlayerStates` intervals), interpolated between the two states around that time by receipt time, without extrapolation; yaw turns the short way. `Move` goes at most at 20 Hz and only when position or heading changed. Players are boxes of 0.6 × 1.8 × 0.6 m, the face ahead darker; display names are DOM labels over the canvas, set as text, never HTML.
- **Fast mice.** With a mouse at 8 kHz polling, turning got stuck in Firefox on KDE Wayland; at 1 kHz it works. The browser merges mouse reports and loses movement before the page sees it. Adding up the merged moves from `getCoalescedEvents()` did not help in the author's test, so mouse look stays on plain `mousemove`, and the lab sheet advises lowering the polling rate (1 kHz). *(The cause was found later: Firefox drops the fraction of a pixel of each event; see the 2026-12-03 "Fixes after the movement playtest" entry.)*
- **Create dialog.** Visibility defaults to private. The seed field is trimmed; 1–10 digits up to 4 294 967 295 are sent as a number, any other text up to 64 code points as text, empty means random. World names and display names are trimmed and checked with core's `isValidName` before sending. World sizes show their radius.
- **Invite codes** are created valid for 1 hour, 1 day, 7 days (default) or 30 days.
- **Where actions live.** Each world row has Enter and an actions menu by role: owner — settings (editable), members, invite codes; world admin — details (read-only), members, invite codes, quit; player — details, quit; platform admins in worlds they are not owner of — details, members, invite codes (#185). A deleted world (#188) shows its purge date, with Restore for the owner and Quit for members. Roles and transfer are in the members dialog (owner only), deletion in the settings dialog with the typed name. Kick, ban, transfer and quit ask first.
- **Display name dialog.** It suggests the name saved in this session, else the username; reading the stored name waits for the settings sync (#138, Stage 2). When `EnterWorld` answers `displayName.required`, saving the name enters the world.
- **String table keys.** `reason.<code>`, `client.*`, `preset.<label>`, `option.<setting>.<option>`, then UI keys by area (`menu.*`, `create.*`, `members.*`, …). The table's type requires a text for every reason code, preset label and setting option, so a missing text fails `type-check` as well as the test. The assignment list's "Games" group and its "Play" button use it too.
- **A retrying tab can take over.** Found in the browser check: a tab that lost its connection keeps retrying; if the user opened the game in a second tab meanwhile, the first tab's successful retry is the newer session and replaces the second (#181), which then waits for "Reconnect". Proposed: accept for v1 (it needs a server outage plus two tabs, and it does not flip back and forth); if it bites, tabs of one browser can tell each other through a `BroadcastChannel` to stop retrying.

## 2026-12-03 — Stage 1 Task 8: CI, images and repository docs

While building the images (Stage 1 Task 8), the plan's command for the world server image, `npm run start --workspace automata/server`, turned out to lose the server's shutdown: npm runs the script through `sh -c`, dash does not exec, and on `docker stop` npm passes SIGTERM to the shell only, so npm exits with 1 and node is killed before it saves its loaded worlds (verified: no `SIGTERM: saving loaded worlds` line in the log). Three more points were open: the plan's `automata/assets` row for AGENTS.md names a folder that does not exist yet; `build-push-images.yaml` pushes images only for release tags, not for branch pushes; and AGENTS.md's "Quality gates (identical to CI)" block would no longer match CI. The author decided them (#196–#199). The push of Task 7 (`3e1a765`) had failed the frontend image job of `build-push-images.yaml` (`npm install` exit code 1): the old Dockerfile ran `npm install` on `frontend/package.json` alone, without the lockfile, and npm refused vitest 5.1.2's optional peer `@types/node` `^22.0.0 || >=24.0.0` next to the frontend's `@types/node` `^20.17.10` (ERESOLVE); `file:../automata/core`, outside the `./frontend` context, would have failed next. Task 8's build from the repository root runs `npm ci --workspace frontend` on the lockfile, where vitest sits at the root next to `@types/node` 22.20.1 and the frontend's 20.19.43 is nested, and builds. Also found: the server's integration tests use `@shelf/jest-mongodb`'s default MongoDB 6.0.14, which has no binary for Debian 12 or later, so they fail in Debian-based containers; on Ubuntu 24.04 (CI's `ubuntu-latest`) and Arch they use the `ubuntu2204` build and pass. The backend's integration tests share that default.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 196 | Server image command | The `automata-server` image starts ts-node directly (`WORKDIR /app/automata/server`, `CMD ["/app/node_modules/.bin/ts-node", "src/main.ts"]`), not through npm, so node is PID 1 and receives SIGTERM. | `docker stop` and `docker compose stop` run the server's shutdown (loaded worlds saved, exit 0). Replaces the plan's `npm run start --workspace automata/server`. The backend and all-in-one images keep their npm and shell entry points (outside Automata). |
| 197 | `automata/assets` in AGENTS.md | The architecture map lists `automata/assets/` (source art per #51, not shipped) marked "not created yet". | Agents know where the first source art goes; the note goes when the folder exists. |
| 198 | Publishing the server image | `automata-server` follows the existing rule of `build-push-images.yaml`: built on pushes to `master`, `feature/**`, `fix/**` and on PRs into `master` and `feature/**`, pushed to `ghcr.io` only for release tags (`v*.*.*`). | A branch push writes nothing to the registry. Stage 6's Helm chart deploys a tagged image, or that stage changes the rule. |
| 199 | Repository docs | AGENTS.md's quality gates follow CI (frontend: lint, test, type-check, build; Automata: core and server test, lint, type-check, server integration tests), its purpose and install lines name the four workspaces; README's "Automata game server" section documents the image's repository-root context and the compose service. | Extends Task 8's AGENTS.md change beyond the map, the CI sentence and the start command. |

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way in Stage 1 Task 8.

- **CI jobs.** `ci-checks.yaml`'s job "Automata checks" installs with `npm ci --workspace automata/core --workspace automata/server` from the root and runs core and server `npm test`, `lint` and `type-check`, then the server's `test:integration`. `build-push-images.yaml` gains `check-automata` (the same without integration tests) in front of the `automata-server` image job, as `check-frontend` and `check-backend` gate their images. Both workflows keep their names.
- **Server image.** `node:22-slim`; all dependencies of the workspace are installed, since ts-node and typescript are dev dependencies (as in the backend image); `MONGOMS_DISABLE_POSTINSTALL=1` keeps the test-only MongoDB binary out (image 382 MB). It runs as the base image's unprivileged `node` user; the sources stay owned by root. `EXPOSE 3002`.
- **Frontend image.** Manifests first, `npm ci --workspace frontend`, then the sources, so dependency layers stay cached; `npm run build --workspace frontend`. `.dockerignore` gains `automata/core/node_modules` and `automata/server/node_modules`.
- **Compose.** The backend's `AUTOMATA_SERVER_URL` defaults to `http://automata-server:3002`; `AUTOMATA_INTERNAL_TOKEN` comes from the shell, never from the tracked `.env`. New entries are written without quotes: the existing `- KEY="${VAR}"` entries keep the quotes in the value (`docker compose config` shows `BACKEND_HTTP_PORT` as `""` when unset). The service has `expose: 3002` and no published port, no `MONGODB_URL` (in memory; README says how to add it) and `restart: unless-stopped` like the other services; without a token it exits with its configuration error and restarts, and the backend answers `server.unavailable`. Image names follow each file's pattern (`learn-sdn-hub-automata-server`; `ghcr.io/prona/learn-sdn-hub-automata-server:latest` in `docker-compose-build.yml`).

## 2026-12-03 — Stage 1 Task 9: end-to-end verification

The push of Task 8 (`2446896`) ran both workflows with the new jobs, and both passed: "CI Checks" (Automata checks with the server's integration tests, and the frontend checks; the backend jobs were skipped, since the backend did not change) and "Build and Push Docker Frontend and Backend Image" (check-frontend, check-automata, then the frontend and `automata-server` images for amd64 and arm64, pushed nowhere, #198). The frontend image job, which had failed on `3e1a765`, now builds from the repository root. Task 9's manual check passed every item of the plan with four users (two players; a third user to kick and ban; one without Automata in the assignment list) against a local stack, with an SSH host for the normal lab. It found one gap (open question 91), fixed in Stage 1 (#201). Stage 1 sits on the feature branch itself, so spec section 22's stage PR had nowhere to go; the author decided how the stage is reviewed (#200), and then that the later stages are reviewed the same way, without branches and PRs of their own (#202).

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 200 | Stage 1 review | Stage 1 has no PR. It is reviewed through the comparison from `ba44ee3` (the last commit before Stage 1) to Stage 1's last commit, and its description (gates, manual check, screenshots, AI usage) goes on [issue 443](https://github.com/prona-p4-learning-platform/learn-sdn-hub/issues/443) as a comment. From Stage 2 on, each stage is one PR from its own branch into `feature/lax-trauty-automata`, as spec section 22 says. | The feature branch keeps its pushed history (no force-push, AGENTS.md). Spec section 22 records Stage 1's exception; Task 9 Step 4's PR description becomes that comment. |
| 201 | Role changes during a stay | As proposed (open question 91): the in-world menu reads the caller's role with `GetWorld` each time the mouse is freed, as well as after each dialog. Fixed in Stage 1. | A new world admin sees Members and Invite codes at their next Esc. One request per Esc, no protocol change; `WorldView` tells `WorldMenu` when it shows. |
| 202 | Stages without their own branches | Every stage is committed on `feature/lax-trauty-automata` and reviewed like Stage 1 (#200): through the comparison of its commits, with its description (gates, manual check, screenshots, numbers, AI usage) as a comment on issue 443. The only PR is the final one from the feature branch (target and timing: the 2026-12-02 tracking-issue entry). | The repository's usual flow, one feature branch and one PR; PRs into a feature branch would be new to it. Replaces #200's stage PRs from Stage 2 on and the stage-branch proposal below. Spec sections 18, 20, 22, 23 and 25 and the Stage 2, 4, 5 and 6 plans say "review comment" where they said "PR". The tracking-issue entry's closing point stays; it has no stage PRs to set apart any more. Before the final PR, master is merged into the feature branch, as other feature branches do. |

### Open

91. **Role changes during a stay.** The in-world menu (#195) reads the caller's role with `GetWorld` when the world view opens and after each of its dialogs closes, not when the mouse is freed. If the owner makes a player a world admin while that player is inside the world, the player's menu still offers only Leave world and World details. It updates once they open and close a dialog or enter again. The world server already accepts their admin requests. Found in Task 9: the new admin's menu showed Members and Invite codes only after World details had been closed.

### Proposed, awaiting confirmation

- *(Confirmed as #201.)* **91:** the in-world menu reloads the caller's role with `GetWorld` each time the mouse is freed (Esc), as well as after each dialog: one request per Esc, no protocol change. A message from the server on role changes would also reach a player who never presses Esc, but that needs a new message for little gain, since the menu shows only while the mouse is free.
- *(Withdrawn: #202.)* **Stage branches.** From Stage 2 on, a stage's branch is `feature/lax-trauty-automata-stage-N`, created from `feature/lax-trauty-automata` when the stage starts. CI runs on its pushes (`feature/**`) and on its PR into the feature branch.

## 2026-12-03 — Stage 2 plan refinement

Refining the Stage 2 plan to step level (#176) turned up four rules that the generator, the movement check and the player record depend on, and that the log left open: what lies at the world centre, where the ancient engine stands (#65), and where the spawn is relative to it; where a player appears on re-entering a world; whether generated objects block movement (#104 covers buildings only); and the biome distance bound for small and large biomes (#96 gives about 2 km for normal ones). The generator fixes the first and the last for good (B5: a later change bumps `generatorVersion`). The author decided them (#203–#206). The starting numbers of the refined plan (terrain shape, movement, the server's tolerances, the explored area) are proposed with the task that implements them.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 203 | World centre and spawn | The biome at the world's origin is grassland or forest. A flat clearing of about 48 m radius around the origin stays free of world objects, deposits and ruins for the ancient engine (#65). The spawn lies at the clearing's edge, on land. | Generator v1 fixes the centre now, so Stage 4 places the engine without a generator bump. Meets #38's spawn rule; the spawn guarantees (#158) count from the spawn. |
| 204 | Position across visits | A player re-enters a world where they left it: position and heading are stored in `automata_players` next to the explored area (#106), written on leave and on unload. The first visit starts at the spawn. | Stage 2 creates the player record (spec section 8.4); Stage 3 adds inventory, health and the rest. Respawning after death (#146) still goes to the engine link or the spawn. |
| 205 | Object collision | Tree trunks, rock formations, wall formations, ruin walls and closed vault doors block players, on the client and on the server alike. Loose stones, branches, leaves and deposits do not. | Core's capsule collides with colliders generated next to the objects, and the server's movement check uses the same ones. Felled trees and mined formations (Stage 3) stop blocking once harvested. Vault doors stay closed until Stage 4's puzzles open them per team (#90). |
| 206 | Biome distance bound | Every biome lies within 1.5 / 2 / 3 km of the spawn for small / normal / large biomes; biome cells scale by 0.75 / 1 / 1.5. | Completes #96, pinned by the guarantee test over every world size and biome size. Even with large biomes no biome is more than 3 km away, so tiers 4–6 never need a 10 km trip. |

### Open

92. **Movement options.** The log settles part of movement. Walking at 5 m/s and sprinting at 8 m/s come from the start; travel adds teleport beacons from tier 3 and no vehicles or trains (#105). Players jump (GDD section 13), wade and swim slowly at the surface (#132), and take fall damage (#143). Collision covers buildings (#104) and objects (#205). The rest of movement was never explored: stamina, crouching and edge safety, climbing, getting unstuck, traversal gear in later tiers, and the feel numbers of Stage 2 Task 6. The author raised this while agreeing to the refined Stage 2 plan. It is settled before Task 6, which implements movement; Tasks 1–5 do not depend on it. *(Answered by #207–#213; traversal gear stays open as 93.)*

## 2026-12-03 — Movement options

The author answered open question 92 in two rounds: stamina, crouching, climbing, traversal gear, getting unstuck, hold or toggle, a fly mode, and the feel. Traversal gear is left for later (open question 93). The numbers below are starting values for Stage 2 Task 6, to tune in playtests.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 207 | Sprinting | Unlimited, no stamina (open question 92). | No meter besides health (#143, #147); the server's check needs no sprint time. |
| 208 | Crouching | *(While sprinting it becomes a slide: #265.)* Players crouch while holding a key: 1.2 m tall, 2.5 m/s, fitting under low gaps. While crouched on the ground they cannot walk off an edge (open question 92). | Safe building on foundation floors where falls over 5 m hurt (#57, #143). `Move` and `PlayerStates` carry a crouch flag, so others see the player lower and the server checks the shorter capsule. The edge guard is a client aid; the server does not enforce it. Assumed: the crouch key defaults to C, because browsers keep Ctrl+W and Ctrl+D even under pointer lock. Standing up needs room above. |
| 209 | Climbing | None (open question 92): players get up by terrain, ramps and stairs (catalogue section 8); a jump clears one 1 m foundation. Terrain steeper than 45° cannot be walked; players slide down it. | Simplest capsule and server check: the rise rule stays at the jump plus a step. No ladders or mantling; the generator's walkable paths (cave tunnels at most 1:2, #69) are unaffected. |
| 210 | Getting unstuck | An entry in the in-world menu returns the player to the spawn after they stand still for 10 s, keeping everything, like a respawn without dying (open question 92). Once Stage 4 brings engine links, it returns them to their team's engine link if there is one, as respawning does (#146). | Rescues players trapped in pits or walled in by buildings (no climbing, #209). A free trip home, as beacons give from tier 3 (#105). New in-world control message `ReturnToSpawn`; moving cancels it. |
| 211 | Hold or toggle | Sprint and crouch each have a hold-or-toggle choice in the settings menu, hold by default, synced per user (#138; open question 92). | An accessibility setting; two more synced settings in Stage 2 Task 7. |
| 212 | Fly mode | Platform admins, who are the teachers on this platform, can fly freely without collision to check on students (open question 92). Other players see them as usual. | The server's movement check skips collision and the movement rules for platform admins, but keeps the world bounds and a speed cap. `Move` and `PlayerStates` carry a fly flag; the flag from anyone else is ignored and their move is checked as usual. World owners and world admins walk like everyone else, so a teacher who runs a class world as its owner (#43) flies only with the platform admin role. Assumed: a key toggles it (F by default), Space rises and the crouch key sinks, 16 m/s and 48 m/s with sprint. |
| 213 | Feel | Snappy (open question 92): full speed on the ground in about 0.1 s and about 30 % steering in the air. | Starting values for Stage 2 Task 6's capsule; the server's speed budget already allows this. |

### Open

93. **Traversal gear.** Beyond teleport beacons from tier 3 (#105), should v1 have traversal gear in later tiers, such as jump boots, a jetpack or hover pack, zip lines along power poles or jump pads? Left open by the author (open question 92). Decided before Stage 4 Task 1 puts the catalogue into code; Stage 2 builds plain locomotion either way. *(Answered by #265: slides for everyone, and boots.)*

## 2026-12-03 — Stage 2 Task 2: terrain

Stage 2 Task 2 built the world plan, biomes, heights, water, hazard zones and caves in core (`automata/core/src/terrain/`), with the guarantees of #69, #71, #96, #132, #157, #158, #203 and #206 holding by construction and pinned by a test over 72 worlds. The generation numbers that neither the catalogue nor this log set are proposed below; all live in `terrain/params.ts`, version 1's table.

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way in Stage 2 Task 2.

- **Biome map.** Biome sites lie on a jittered grid (768 / 1024 / 1536 m cells, #206; up to a quarter cell of jitter), and every point belongs to the nearest site. The origin's site sits at the origin and is grassland or forest (#203); its four axis neighbours take the other four biomes in a seeded order, so every biome lies within about 1.3 cells of the spawn, inside the bound. Other sites take their biome from temperature, moisture and ruggedness noise four cells wide, with thresholds from the noise's quantiles, so a biome covers about a fifth of a world on average (by seed between about a tenth and a third). Relief and colours blend over 64 m at cell borders.
- **Relief.** One shared noise field (256 m, 5 octaves), offset and scaled per biome, times 0.6 / 1 / 1.5 for gentle / normal / rugged: grassland +8 ± 10 m, forest +12 ± 18 m, highlands +40 ± 50 m plus ±15 m ridges, desert +6 ± 8 m plus ±3 m dunes, tundra +16 ± 24 m. Heights stay between −24 m and +160 m. Measured over medium worlds: average heights 7, 11, 47, 5 and 15 m.
- **Water (#132).** Lakes form where a basin noise 700 m wide is high, down to −12 m; they cover about 5 % of the land. From 85 % of the radius the ground sinks to −24 m at the radius and stays there. The guaranteed pond has a 24 m radius and is 3 m deep, 260–340 m from the spawn (#158). Open water is the space between a column's ground and the sea level.
- **Clearing and spawn (#203).** The clearing is flat within 48 m of the origin, at the ground's height there but at least +4 m, blending out over 32 m. The spawn lies 56 m from the origin in one of 16 seeded directions, facing the origin. The origin's surroundings (160 m) and the axis sites (64 m) are lifted to at least +2 m, so the spawn, the sites and the planned cave mouths are land.
- **Caves (#69, #70, #71).** A 512 m cave region inland (within 80 % of the radius) holds a random system with a 60 % chance, 80 % in highlands: 2–5 chambers of 8–16 m radius, 32 m apart, and an entrance on land at ≥ +4 m with gentle ground. Every biome site holds a planned system: its 3 vaults (12 m radius) within a quarter cell of the site, and under the origin the seal (16 m) 150–180 m out with its floor below −100 m. Desert and tundra vaults lie below −60 m with their whole volume (#157). Tunnels are 2.5–4 m in radius, built in 16 m steps at a slope of at most 1:2 (#60). Where a path must drop faster, it spirals around a 20 m octagon. Paths are built downwards, and tunnels meet a chamber's floor 0.6 of its radius from the centre, so the middle of a floor stays flat for deposits and vaults.
- **Dry caves.** Apart from entrance tunnels, caves stay below −18 m, at least 6 m under the deepest lake floor, so no cave opens under water. An entrance tunnel stays under land until it is that deep. This replaces the plan's "6 m of rock under the ground". Random systems stay out of regions within reach of a planned chamber, so nothing random cuts into a vault's or the seal's floor. Caves end at −150 m, above bedrock.
- **Heights on a 2 m lattice.** Heights are computed every 2 m and interpolated bilinearly (about 1.1 µs per node). A 34³ density block takes about 1 ms in Node, inside the 5 ms chunk budget before meshing (Task 3 measures the rest).

## 2026-12-03 — Stage 2 Task 4: deposits, objects and ruins

Stage 2 Task 4 generated deposits, world objects and ruins per 64 m region (`automata/core/src/gen/`), with the spawn's deposits (#158) and the vaults (#157) guaranteed through the world plan, and colliders for #205. The catalogue sets the deposit densities, purities, spawn distances and ruin rates; the rest is proposed below, all in version 1's parameter table.

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way in Stage 2 Task 4.

- **Surface deposits.** Each 64 m region draws one candidate per surface kind with the catalogue's chance: its area over 200 × 200 m for common kinds, over 400 × 400 m for rarer ones, times 0.5 / 1 / 1.5 for sparse / normal / rich. A candidate is kept where its biome fits and the spot is good:
  - level land at ≥ +2 m, rising at most 4 m within 4 m;
  - outside the clearing and the pond;
  - at least 24 m from cave mouths and wrecks;
  - 24 m from other deposits, by hash-priority thinning across region borders.
  A geothermal vent comes with its sulfur 16 m away and keeps 40 m. The ground is flat within 4 m and blends out over 4 m. Over three medium worlds the densities came out at 0.7–1.2 of the catalogue's; thinning and exclusions take about 10 %.
- **Cave deposits.** A flat chamber floor holds a deposit with a 50 % chance (times the deposits setting):
  - thrumite where the floor lies below −30 m in forest and highlands;
  - coal or iron ore in shallower highland chambers;
  - pyrelith below −60 m in the desert and rimeglass below −60 m in the tundra, so both lie in their hazard zones (#143).
  Chambers with a vault or seal hold none.
- **Spawn deposits (#158).** Planned: stone 70–90 m from the spawn, copper ore and coal 130–180 m, limestone 260–460 m, iron ore 620–900 m. Each takes the first good spot over 16 headings per distance and has normal purity. Assumed: the guarantee overrides the biome, so iron ore may lie next to a grassland spawn.
- **World objects.**
  - Trees and rock formations: at most one per 8 m cell. Loose stones and branches: one per 4 m cell.
  - Per region at normal surface resources, by biome (grassland, forest, highlands, desert, tundra): trees 6 / 28 / 4 / 0 / 5 (the catalogue has no trees in the desert), stones 6 everywhere, branches 4 / 15 / 3 / 0 / 3, rock formations 1 / 1 / 3 / 1 / 1. Times 0.5 / 1 / 1.5.
  - Not in water, the clearing or the pond, not on deposit footprints, and 10 m from cave mouths and wrecks. Trees and rocks only where the ground rises at most 1.5 m within 2 m.
  - Wall formations (#70): 4 per chamber, of thrumite in forest and highland chambers below −30 m and of rimeglass in tundra chambers below −60 m.
  - Ids are `<kind>:<rx>:<rz>:<i>`.
- **Ruins.**
  - Wrecks: one per 256 m cell with a 73 % chance (about one per 300 × 300 m), on level land inland, 128 m from the origin and 32 m from cave mouths. One in three is sealed. Each stands on a flattened 8 × 8 m footprint.
  - Vaults: in the planned chambers, and in one in eight random chambers of at least 10 m radius with a flat floor.
  - Ancient seals: the planned one, and one in sixteen random chambers with floors below −100 m.
  - Ids: `wreck:<cx>:<cz>`, `vault:<x>:<y>:<z>`, `seal:<x>:<y>:<z>`. Relics by biome as in catalogue section 10.
- **Colliders (#205).**
  - Tree trunks: 0.4 m radius, 4 m tall. Rock formations: 2 m radius, 2 m tall. Both scaled with the object (0.75–1.25).
  - Wall formations: 1 m.
  - Wreck walls: 0.5 m thick and 3 m tall, with a 2 m entrance unless sealed.
  - Vaults: a closed 6 × 4 × 6 m block until Stage 4's puzzles.
  - Seals: eight pillars on a 5 m ring.
- **Flat discs and the map.** The final surface is the height field plus the flat discs of deposits and wrecks. Sampling it sparsely over a large area generates deposits in every region it touches (about 2 ms per sample). So the map (Task 7) draws from the height field without discs; discs only level single footprints.

## 2026-12-03 — Stage 2 Task 5: terrain in the browser

Stage 2 Task 5 brought the terrain to the browser: protocol version 2 carries a world's generation settings to the client, a pool of terrain workers generates and meshes chunks, and the world view draws terrain, water, objects, ruins and the sky of the day cycle. The browser check in headless Chromium found that pipelines with an automatic layout cannot use dynamic offsets (every frame failed validation until the terrain and water layers got explicit layouts). It also found that nights were too dark, so the night's ambient light rose from the plan's 35 % to 70 %.

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way in Stage 2 Task 5.

- **Welcome (protocol 2).** `Welcome` carries the world's settings (the seed as u32, the five options as u8), its `generatorVersion` (u16), the time of day (`dayTimeMs`, u32 milliseconds into the cycle) and the player's start pose (feet in 1/256 m, yaw). The client generates the same terrain from them; nothing else about the world is sent (B5). The world server builds the world's terrain when it loads a world and answers `server.unavailable` for a generator version it does not know.
- **Day cycle (#100, #102).** The cycle starts at sunrise; a new world starts two minutes after sunrise. The sun rises in the east, passes south and sets in the west. Light by time of day:
  - nights keep 70 % of the day's ambient light, tinted like moonlight;
  - in caves the ambient light fades to 5 % between 8 and 24 m below the ground;
  - the player's light reaches 16 m.
- **Streaming (B7).** The view distance is 384 m for now, with objects and ruins within 192 m (Task 7 makes both settings). The rule:
  - the surface band of each column, from 8 m below its lowest ground to 8 m above its highest;
  - every chunk within 64 m of the player;
  - unloading 64 m beyond the view distance;
  - chunks out of view wait as if twice as far.
  Play starts once the chunks within 24 m are loaded; until then the view says "Loading the world…". The pool has min(4, cores − 1) workers; in development builds the first runs the generation self-test.
- **Rendering.**
  - Terrain is coloured per vertex by the blended biomes, grey rock on slopes steeper than about 40°, and darker rock below 2 m under the ground.
  - Water is a blended surface at the sea level.
  - Objects, deposits and ruins are placeholders built in code, instanced.
  - Everything is drawn relative to the eye: chunk origins per frame, instances relative to an anchor that moves every 1 km (#91).
- **Development builds** expose `window.automataDebug` with the numbers below, a teleport, a time-of-day shift and the planned places, for manual checks. Production builds have none of it, and the movement check (Task 6) refuses teleports anyway.
- **Numbers** from headless Chromium with SwiftShader (CPU rendering), 1280 × 720, at 384 m:
  - the area around the player loaded in 0.3–0.8 s;
  - chunks took 2.1–2.6 ms on average in the worker, 95th percentile 2.7–4.1 ms, within the 5 ms budget;
  - 174–230 chunks with 370–480 k triangles and 580–940 object instances were drawn;
  - 28–36 fps. That frame rate says nothing about a GPU; the integrated-GPU number comes with Task 8.

## 2026-12-03 — Stage 2 Task 6: movement

Stage 2 Task 6 brought movement (#207–#213): core's physics predicts on the client and checks on the server against the same terrain and colliders, players come back where they left (#204), and the in-world menu returns them to the spawn (#210).

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way in Stage 2 Task 6.

- **The body.** 0.3 m radius, 1.8 m tall standing and 1.2 m crouched, in 1/256 m.
  - It is sampled at nine columns, every 0.4 m up to the head.
  - It moves in 16 ms sub-steps of at most 0.25 m, each axis on its own, so walls slide.
  - Round colliders (trunks, rock formations) are glided round, leaning 14° outwards, instead of stopping a body that walks straight at them.
  - Slopes are judged by the density gradient over ±0.25 m. Over 45° the body slides down at 4 m/s, and can't walk up (#209).
- **Speeds and feel** as planned:
  - walk 5, sprint 8, crouch 2.5, wade 3, swim 2 or 3 sprinting, fly 16 or 48 m/s;
  - full speed in 0.1 s, 30 % steering in the air;
  - a jump apex of 1.25 m, gravity 20 m/s², terminal speed 50 m/s;
  - a 0.5 m step.
- **The server's check** (tolerances as in the plan's Task 6):
  - **Speed slack:** the 0.5 m is a debt later moves pay back, not a per-move allowance (which would add 10 m/s at 20 Hz).
  - **Corrections:** a correction restarts the ballistic curve at rest from the corrected point but keeps the last ground, so collecting corrections never lifts the rising limit.
  - **Correction counter:** moves sent before the client saw a correction are dropped.
  - **Logging:** every refused move is logged with its rule, at most once a second per player, without names.
  - **Cost:** 8 µs per move on a generated world (512 cached blocks); the client's prediction costs 10 µs per 16 ms frame.
- **Platform admins fly (#212)** with F. The server skips collision and the movement rules for them, but keeps the bounds and a cap of 1.25 × 48 m/s horizontally and vertically; anyone else's fly flag is ignored.
- **Others see crouching:** `Move` and `PlayerState` carry flags (crouched, flying), and others draw a crouching player 1.2 m tall.
- **Return to spawn (#210)** is the first in-world control message (tag 0x30). The Host passes tags 0x30–0x3F to the world's worker undecoded, and answers `permission.denied` outside a world.
  - The server answers `ok` after 10 s of standing still, and moves the player with a `PositionCorrection`.
  - Moving more than 0.25 m answers `move.cancelled`, as does a second request; turning on the spot doesn't.
  - The menu shows a countdown.
- **Player records (#204)** live in `automata_players`, unique per world and user. They hold the pose (Task 7 adds the explored area).
  - The worker reads the record before the join, and a leave meanwhile cancels the join.
  - It writes the record on leave and on unload, chained per player, so a quick re-entry reads the last write.
  - A stored pose off the world or in rock falls back to the spawn.
  - Purging a world removes its players.
- **Development builds** expose movement state, facing helpers and terrain lookups on `window.automataDebug`, for the scripted check; there is no teleport any more, since every move goes through the check.

### Found in the browser check

- **Cave entrances can trap a player.** The planned entrance spirals can be walked down, but not back up their top joint. Where two inclined tunnels meet, the next tunnel's rounded end gives a lower floor that ends abruptly, a lip of about 60° (43° on the lattice). Return to spawn gets a stuck player out. The proposed fix is a generator change, still within generator version 1: planned entrances become walkable both ways, pinned by a core test that walks every planned system of 8 seeds. It will be its own commit before Task 7.
- **The edge guard** is covered by the core tests only. The nearest drop steep enough near the spawn of seed 42 is 470 m away in the highlands, and the scripted walk there was blocked on the way.
- **One unexplained correction:** one `speed` correction at the spawn in an earlier run; the per-correction log will show more in Task 8's runs.
- **Name labels show through rock.** They are an overlay from Stage 1; Stage 3 Task 10's area of interest is where hiding them belongs.

### Open questions

94. **Teachers reaching students.** Flying is capped at 1.25 × 48 m/s, so a teacher crossing a 3 km world waits about a minute. Should platform admins get a "go to player" (it would need its own server check)? Decided before Stage 3 Task 10. *(Answered by #228.)*

## 2026-12-03 — Walkable cave floors

214. **Cave floors are walkable both ways.** The generator gives cave tunnels a walkway floor without lips where tunnels meet, still within generator version 1. A core test walks every planned system of 8 seeds down and back up with the physics body, and Task 2's cave guarantees are checked again. The alternatives were straighter entrances (random systems could still trap a player), steeper steps in caves (departing from #209) and leaving it to Return to spawn. Decided by the author after Stage 2 Task 6's browser check (2026-12-03 Task 6 entry).

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way after Stage 2 Task 6. Generator version 1 changed (its golden files are rewritten); generator version 1 stays open until Stage 2's last commit (B5).

- **No hairpins.** Where a path must change height more steeply than 1:2, it circles an octagon (radius 20 m) through its way in whole laps. It enters and leaves within 22.5° of its heading and turns at most 45°. This replaces the spirals that stepped out radially from a centre and back (112° turns). Each lap changes the height by at least 2r + 4 m, so stacked laps keep rock between them, and laps never overshoot: the walks before and after take at most 3/4 of what their slope allows.
- **Laps away from chambers.** A path circles at a site on its way clear of its system's chambers and entrance spiral: the middle, a third, two thirds, or 16 m or 32 m to the side. Only where none is clear does it circle at its end as before.
- **Chambers' connections spread out.** A chamber's next tunnel joins it at least r1 + r2 + 4 m from the earlier ones, turned in 22.5° steps from the side facing its target. Paths leave and arrive radially through a point outside the rim, level with the connection, and walk round the chamber in 45° steps until they face their target. No tunnel runs back across or under a chamber's floor.
- **Unrelated pieces keep 2 m of rock between them.** A new tunnel step keeps clear of the system's pieces it does not meet; near its own chambers, the tunnels already joined there are exempt. Each path tries up to eight random streams, and only if all fail is it built unchecked.
- **Walkways.** Each tunnel has a floor straight between its ends' floors: the radius below the joint, or the floor of the chamber the end lies in. Chambers have their flat floor. Near pieces, the cave field is raised to the blend of these floors, by at most 3 m.
  - The weights fall off with the squared distance in plan, fade out at r + 2 m and 1.5 m beyond a tunnel's ends, and count only within 2 m of the piece's own surface.
  - Only the walkways of the piece whose air holds the point most deeply count there, with those of the pieces it meets. So a passage crossing another keeps its floor and headroom.
  - The fill only adds rock, so chambers keep their flat middles.
- **Cost.** Cave chunks mesh in 2.1 ms on average (p95 2.6 ms) in Node; surface chunks are unchanged at 1.4 ms.
- **The test.** 8 seeds × every planned system, every chain of tunnels walked joint by joint to its end and back: 5,211 legs, none stuck (`test/physics/{walk.ts,caves.test.ts,cavesMore.test.ts}`).
- **Movement, changed by this work** (2026-12-03 Task 6 entry):
  - Swimming and wading apply only in open water, at most 0.5 m below the bed. Before, walking in a cave under a lake counted as swimming and lifted the body to the surface, which the server corrected again and again.
  - Slopes are judged by the density gradient over ±0.75 m instead of ±0.25 m. That is the terrain's resolution, which the mesh shows, so kinks of the interpolation inside a lattice cell no longer count as slopes over 45°.
- **Faster core tests.** Hot generator and physics modules bind `Math`'s functions to module constants. Under jest's sandbox a global lookup is about 100 times slower; outside it nothing changes. The core suite runs in 43 s instead of 58 s.

## 2026-12-03 — Fixes after the movement playtest

The author's playtest after the walkable cave floors found three problems: no jump on sloped ground, mouse look losing small movements, and stones lying upright on slopes.

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way after Stage 2 Task 6. Generation is unchanged, so generator version 1 and its golden files stay as they are.

- **Jumping on slopes.** The rising body was checked from its feet up, so on slopes over about 20° the uphill side of the 0.3 m body met the ground and cancelled every jump. It is now checked from the step height up (0.5 m), as horizontal movement is: below that the body may overlap the ground, and the head still stops at a ceiling.
  - **No jump while sliding.** On ground steeper than 45° the body slides (#209) and cannot jump, so no one hops up a cliff.
  - **Landing on slopes.** A body in the air now steps up onto ground ahead of it, as a walking one does: up to 0.5 m, no steeper than 45°. Before, a body that jumped or fell against a slope could move its feet into it, miss the ground under them and fall through the terrain.
  - The server's check is unchanged. In the browser a jump on a 27° slope rose 1.15 m with no correction. Core tests cover slopes from 15° to 44°, the cliff and the landing.
- **Mouse look in Firefox on Wayland.** The cause is in Firefox, not in the game or the polling rate itself. Firefox turns each Wayland relative-motion event into whole pixels, drops the fraction, and drops events that round to zero (`widget/gtk/nsWindowWayland.cpp`, `relative_pointer_handle_relative_motion`; [bug 1990345](https://bugzilla.mozilla.org/show_bug.cgi?id=1990345), unconfirmed since 2025-09). The deltas are the accelerated ones and are multiplied by the display scale first.
  - So a pointer speed below the default makes it worse: at −0.5 on a flat profile, each mouse count is half a pixel, and single counts vanish. The higher the polling rate, the fewer counts per report, so 8 kHz loses nearly everything (2026-12-03 Task 7 entry, "Fast mice").
  - The page cannot recover the movement, since the events never reach it. `unadjustedMovement` would not help either, since Firefox reads only the accelerated deltas.
  - The lab sheet now advises the default pointer speed with flat acceleration, a lower DPI instead of a slower pointer, and 1 kHz.
- **Stones and branches lie on slopes.** Only they are placed on any ground (trees and rock formations need gentle ground). The terrain workers give each one the ground's slope from the surface height a metre either side, which is the height the terrain's mesh follows. The object shader turns them onto the ground's normal and sinks them 3 cm, so curved ground shows no gap. This is drawing only: the generator, the server and the colliders are unchanged (loose stones block no one, #205).

## 2026-12-04 — Mouse look spikes on Windows

A playtest on Windows found the view turning by about 180° at once now and then while looking around.

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way in `frontend/src/automata/input/FirstPersonControls.ts`. The server and the wire are unchanged: the heading is the client's alone.

- **The cause is in the browser.** The view turns only with mouse moves (and faces the stored yaw on Welcome); position corrections never touch the heading. A 180° turn is about 1,250 px in one move at 0.0025 rad per pixel. Under pointer lock on Windows, browsers now and then report a single move of up to about half the window, more often with high polling rates and right after the lock ([one project's report](https://github.com/seanmizen/seanorepo/issues/868), [a Stack Overflow question](https://kiwix.lema.org/stackoverflow.com_en_all_2023-11/questions/47985847/javascript-mouseevent-movementx-and-movementy-large-spikes)). No browser documents the cause.
- **Raw mouse movement.** The lock asks for `unadjustedMovement`, which reads the mouse without the system's acceleration ([web.dev](https://web.dev/articles/disable-mouse-acceleration)). Where the browser answers NotSupportedError, the plain lock follows; any other refusal waits for the next click, as before. Firefox supports it since 152 on macOS and Windows ([bug 2037802](https://bugzilla.mozilla.org/show_bug.cgi?id=2037802)).
  - So on those platforms the system's acceleration no longer changes how fast the view turns; the sensitivity setting (#138, Task 7) is the place for that. Assumed: raw input is wanted, as in most first-person games.
  - Whether raw movement alone avoids the spikes is not documented, so the filter below covers both paths.
- **Spike filter.** A move larger than 150 px and 8 times the recent average is dropped, but never two in a row, so a real fast turn after a stall still counts. The thresholds are the linked project's. The average takes a fifth of each move and fades over 100 ms while the mouse is still, so a spike after a pause is dropped even after a fast turn; it starts at zero with each lock.
  - Cost: a real move of over 150 px (about 21°) as the very first after the lock or after a pause is lost once. Turns speed up over a few frames, so this should be rare.
  - Tests: a 1,257 px spike among 10 px moves, a spike 2 s after a fast turn, a turn speeding up from 20 to 300 px per move, two large moves in a row, and the lock's fallback.
- **Not yet checked on Windows.** Verified by tests only; a look-around on Windows is due, and on Linux Firefox a check that both axes still turn.

## 2026-12-04 — Asset brief: scales, footprints and ports

The author asked what the team needs to pre-produce art, at which scales, and how a machine's inputs and outputs sit at the edge of its bounding box so that connections look right. #51 fixed units, axes and formats, and the catalogue gave footprints; nothing said where ports sit, how large belts, pipes and items are, or how models move. Questions 95–106 were put with a recommendation each and answered at once ("all of that"). The asset brief that collects them is [`automata/assets/README.md`](../../automata/assets/README.md).

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 215 | Footprint axes | Footprints read width × depth × height: width along X, across the front; depth along Z, the direction of flow; height along Y (open question 95). | Matches #51 (the front faces +Z). Ports are placed by these axes. |
| 216 | Port standard | A port is the outer face of one edge cell of the footprint. Its anchor is that face's centre, 0.5 m above the bottom of the cell's row; a belt's top surface or a pipe's axis passes through it. A support N m tall carries its run at N − 0.5 m, through the centre of its top cell (open question 96). | Belts run through cell centres, so a port on a face 2 or 4 m wide sits at ±0.5 m, never centred. A 1 m support holds a belt at port height, so lines run level from a machine to a support (refines #60). The 1 × 1 × 1 wooden chest takes a belt, and a belt's surface equals the 0.5 m step height, so players walk over belts on the ground instead of jumping each one. A building sinking into a slope (#57) can bury the ports on its higher side; foundations avoid that. |
| 217 | Port layout | Inputs on the back (−Z), outputs on the front (+Z). On even faces items sit at x = −0.5 and fluids at +0.5; on odd faces one port takes the centre and two take ±1 (open question 97). | Lines run straight through machines. The layout per building is catalogue section 12; single buildings may change at blockout. |
| 218 | Port collars | Port collars (belt in, belt out, pipe) are small shared models that the code places at the catalogue's ports. Building models leave a flat notch there (open question 98). | Port positions have one source (core), and in and out look the same everywhere. Stage 3 Task 11 places them. |
| 219 | Profiles | Belts at most 0.8 m wide, pipes at most 0.6 m across, item models within a 0.4 m cube with the origin at the bottom centre (open question 99). | Parallel belts keep 0.2 m between them. Belt speeds in m/s are not set: at 800 items/min, 0.4 m items need belt T5 to move at least 5.3 m/s to stay apart. Settled with Stage 4's transport lines. |
| 220 | Wire anchors | Every building that takes wires has one wire anchor at the top centre of its box. Wooden poles are 1 × 1 × 6 m and steel poles 1 × 1 × 10 m, with their insulator at the anchor (open question 100). | Wires attach there by hand (#120); machine tops stay walkable (#104). |
| 221 | Moving parts | GLB models may hold named child meshes with their pivot at the node's origin (e.g. `spin_y`), turned by code while the building works. Glow and belt scrolling come from palette regions in the shaders (open question 101). | Extends #174's parser in Stage 3 Task 11 to named nodes and their transforms. |
| 222 | Palette | One shared 256 × 256 PNG of 16 px swatches; UVs collapse onto swatch centres. One row takes the instance colour (leaves, ores, deposits), one row is emissive (open question 102). | Replaces the per-vertex tint weight for GLB models; the placeholders built in code keep theirs. |
| 223 | Budgets | Items at most 200 triangles, buildings of 1–2 m at most 2 000, of 3–5 m at most 5 000, landmarks (reactor, engine, seal) at most 15 000, within #51's 200 KB. No LODs in v1 (open question 103). | Items get the tightest budget, since belts draw them by the thousand. |
| 224 | Icons | Item icons are rendered from the GLB by a script in `automata/assets/tools/`: 128 × 128 PNG with transparency, one fixed camera and light. Status and UI icons are SVG on a 24 px grid (open question 104). | Icons cannot drift from models. |
| 225 | Avatar and held tools | A simple avatar sized to the player's capsule (1.8 m tall, 0.6 m wide) for other players, and first-person models for the axe, the pickaxes, the scanner and the healing items, with the grip as origin (open question 105). | New assets outside the catalogue; the asset test of #51 covers them. Presence swaps its placeholder for the avatar; held tools come with gathering in Stage 3. |
| 226 | Run directions | Belts and pipes run along the grid axes only and turn 90° at supports and ports, with corner pieces. They still pitch up to about 27° (1:2, #60) (open question 106). | Square support heads; a run occupies a row of cells. |

### Confirmed by the author (2026-12-28)

All as written below.

Implemented this way; core's gates pass (spec section 9's determinism lint does not cover `catalog/`, which holds integers and halves only).

- **Footprints and ports in code now.** [`automata/core/src/catalog/shapes.ts`](../../automata/core/src/catalog/shapes.ts) holds every building's footprint, ports and wire anchors, ahead of Stage 4 Task 1, which adds the rest of the catalogue around it; Stage 3 Task 5 rotates the ports. Catalogue section 12 mirrors it.
  - Ports are given by face, cell along the face and row (negative rows count from the top, for pieces of adjustable height), with kind (item or fluid, which covers gases), flow (in, out, or both for tanks and vertical pipes) and a fuel mark.
  - Ids are camelCase like the deposit and object kinds; Stage 4 Task 1 may rename them. `isBuildingId` checks a string before it indexes the shapes, since `constructor` is an id.
  - A core test checks that every port lies on an edge cell, that no two share a cell face, the layout rule of #217 on the back and front, the production machines' ports against catalogue section 5, and the anchors of a few buildings.
- **Blockouts.** [`automata/assets/tools/blockouts.ts`](../../automata/assets/tools/blockouts.ts) writes one GLB per building, plus `all.glb` with every building in rows. It runs with `npx ts-node --transpile-only automata/assets/tools/blockouts.ts`. Each building shows its footprint's edges and floor cells as lines, a stub per port (belt or pipe profile, half a cell long, with an arrow) on a node whose origin is the anchor, the collar space, the wire anchors and a 1.8 m figure. Checked by importing into Blender 5.3 headless: the front lands on −Y and port origins at 0.5 m.
  - Assumed: blockouts are derived, so `automata/assets/blockouts/` is git-ignored and regenerated.
  - The root `.gitignore` ignores every folder named `tools`; an exception keeps `automata/assets/tools/` tracked, as #51 places dev scripts there.
- **Sizes the catalogue did not give** (Assumed):
  - splitter, merger and item sink 1 × 1 × 1; fluid vent 1 × 1 × 2;
  - power switch and priority switch 1 × 1 × 2, with two wire anchors at x = ±0.25, one per grid;
  - roof and ramp 4 × 4 × 1, stairs 4 × 4 × 4, railing 4 × 1 × 1.
- **Vertical belts and pipes** take their input at the back of the bottom row and give their output at the front of the top row, so a piece N m tall lifts N − 1 m; stacked pieces continue the shaft through their top and bottom. Assumed; Stage 3 Task 5 settles stacking.
- **Ports not in the catalogue's tables** (Assumed): the burner extractor's fuel input, the coal generator's fuel and water inputs, the reactor's resonance cell and water inputs, the fuel generator's and gas turbine's fuel inputs, both-way ports on tanks and pressure tanks, and one engine link input on each face at −0.5 along it (#79).
- **Brief details** (Assumed, in the README): palette row 14 tinted and row 15 emissive; moving parts named `spin_x`, `spin_y` or `spin_z` in the game's axes; collar space 1 × 1 m and 0.25 m deep (`COLLAR_DEPTH`); runtime files under `frontend/src/automata/assets/models/` and `icons/`, named by catalogue id; source files named by catalogue id too.
- **Folder.** `automata/assets/` exists now, with `README.md` (the brief) and `CREDITS.md` (#51), so AGENTS.md drops its "not created yet" note (#197).

## 2026-12-04 — Stage 2 Task 7a: map, minimap, explored area and markers

Task 7 is split (stage 2 plan): 7a brings the map side, 7b the settings (#138). Until 7b, the minimap's switch is kept per device.

### Confirmed by the author (2026-12-28)

All as written below.

- **Explored area** (`automata/core/src/world/explored.ts`): 32 m cells; a cell is explored once the player stood within 160 m of its centre (centre distance, inclusive). Cells come in sparse tiles of 32 × 32 (1024 m square), one bit each, 128 bytes per tile; a large world has at most 33 × 33 tiles (about 140 KB). Integer math on 1/256 m positions, so server and client agree.
  - The server reveals on every move it accepts and at the corrected pose after a correction; the client reveals around its predicted pose every 8 m moved, so the map grows at once. The server's record wins on the next visit.
  - Stored in `automata_players.explored` as bytes (u32 tile count, then i16 tx, i16 tz and 128 bytes per tile); unreadable bytes start over from the current pose. Records from before 7a lack the field and start empty.
- **Markers** (`automata/core/src/world/markers.ts`): at most 100 per player and world, visible only to them; a position (1/256 m) and a label of 0–32 code points, which follows the name rules (#190) when not empty. Ids count up per player and world from the highest stored one. Stored in `automata_players.markers`.
- **Wire** (protocol version 2, still open in Stage 2): `AddMapMarker` (0x31, Result data `{markerId}` or `marker.limit`), `RemoveMapMarker` (0x32, `ok` or `marker.notFound`), the server's `MapMarkers` (0x33, all markers, after `Welcome` and after each change) and `ExploredTiles` (0x46, after `Welcome`, at most 496 tiles per frame to stay under 64 KiB). The host refuses marker requests outside a world with `permission.denied`, like `ReturnToSpawn`.
- **Saving:** the player record is written on leave and unload as before, and every 30 s while the player is in the world and it changed (pose, explored area or markers).
- **Tiles:** 256 × 256 px at 2, 8 or 32 m per pixel, rendered in the terrain workers at a priority after every chunk, object and ruin. Ground colour by biome (`GROUND_COLOURS`), shaded by slope with light from the north-west (factor 0.55–1.35); below the sea level blue, from (64, 132, 178) to (22, 56, 104) at 40 m depth. Read from `Terrain.heights` without the flat places (Task 4). The client keeps 96 tiles, least recently used first; a missing tile shows a coarser cached one.
- **Map and minimap:** the map opens with M (also from the in-world menu), frees the mouse and closes with M or Esc; drag pans, the wheel zooms from 0.5 to 64 m per screen pixel (4 at first), a click places a marker, a list removes them. The minimap sits under the lab sheet button, 192 px for 384 m, north up, redrawn at 10 Hz. Unexplored cells are a flat dark grey on both.
- **Session:** the map state lives in the game session from the first `Welcome` on, like presence, so the messages right after `Welcome` are not lost before the world view mounts.

## 2026-12-10 — Stage 2 Task 7b: player settings

The settings menu of #138 with #211's hold or toggle. The GDD and spec name the settings; these details are this task's.

### Decided

- **Field of view is horizontal** (the author's choice): 60–110°, default 90°. The camera turns it into a vertical angle each frame for the view's aspect ratio, capped at 120° for very tall windows. The fixed vertical 70° of Task 5 was about 102° across a 16:9 view, so the default view is a little narrower than before.

### Confirmed by the author (2026-12-28)

All as written below.

- **Synced settings** (`automata/core/src/world/userSettings.ts`), stored in `automata_profiles.settings`:
  - one key per action, a `KeyboardEvent.code`, for forward, back, left, right, jump, sprint, crouch, fly (platform admins only, #212) and map; W S A D, Space, left Shift, C, F and M by default. Both sides of Shift and Control count as one key, so right Shift still sprints. Two actions on one key are refused, by the dialog and by the guard;
  - hold or toggle for sprint and for crouch, hold by default (#211). A toggled sprint or crouch ends when the mouse is freed, like a held key. While flying, holding the crouch key sinks in either mode;
  - mouse sensitivity 1–100, default 50, which is Task 6's 0.0025 rad per pixel; it scales linearly;
  - always day (#102) and the minimap (#106), off and on by default. The minimap switch of Task 7a moves from the device into these settings; the old `automata.minimap` key is ignored.
- **Reading old records:** the guard fills a missing field or action with its default and drops actions it does not know, so a record stays readable when later stages add actions; a stored value it refuses reads as the defaults.
- **When changes apply:** the synced settings at once, also inside a world. View distance and graphics quality the next time a world is entered: changing them in place would rebuild the renderer and lose the predicted movement.
- **Per device** (`frontend/src/automata/settings/settings.ts`, `localStorage` key `automata.device`): view distance 128, 256, 384, 512 or 768 m (384 by default, confirmed by Task 8's numbers on 2026-12-11) and graphics quality:

  | Quality | Canvas pixels per CSS pixel | World objects drawn up to |
  |---|---|---|
  | low | 0.75 | 128 m |
  | medium (default) | 1 | 192 m |
  | high | the device's ratio, at most 2 | 256 m |

  Before, the canvas always used the device's ratio, so on a high-density screen medium draws fewer pixels than Task 5 did.
- **Wire** (protocol version 2, still open in Stage 2): lobby requests `GetProfile` (0x25), answered with `{displayName?, settings}` (the defaults if nothing is stored), and `SaveSettings` (0x26) with the complete settings. The client reads the profile on every connect; the display-name dialog now suggests the stored name. A refused save keeps the previous settings and shows the reason.
- **Store:** `updateProfile(userId, changes)` sets only the fields given (MongoDB `$set` with upsert), so saving the display name and saving the settings never overwrite each other. A profile may hold settings without a name: entering a world still asks for a name, and member lists show none for it.
- **Dialog:** opens from **Settings** in the main menu and in the world menu. "Change" waits for the next key, Esc cancels; Reset restores every default, the device's included. The texts that name keys (click to play, the map button and help) show the bound keys.
- **Lab sheet inside a world** (the author's choice, after the commit above): a **Lab sheet** button in the world menu instead of the corner button, so nothing covers the view while playing; the main menu keeps the corner button. The minimap moves up into the top-right corner it frees.
- **Minimap corner** (the author's choice): a synced setting `minimapCorner`, one of the four corners, top right by default; a stored record without it reads as top right. Picked in the settings dialog (disabled while the minimap is off), 12 px from both edges. The world menu stops short of a top-right minimap; a top-left one moves below the menu while the menu shows (the menu's height is measured) and returns to the corner while playing. A world server older than this change drops the field when saving, so the corner comes back as top right until it is restarted.

## 2026-12-10 — Stage 2 Task 8: verification

All gates pass in the four workspaces (counts in the stage's review comment). The two-user check ran in headless Chromium (WebGPU on SwiftShader) against an own stack on ports 3100–3102: alice and bob, each in their own browser context, in a public world with seed 42 and the default settings.

- **Same world:** 20 distinct chunks (8 at the surface around the spawn, 6 down the nearest cave entrance, 6 in the hills 200–400 m out) and the 9 generation regions around the spawn (objects, ruins, deposits) have the same checksum from both clients' terrain workers, 29 of 29. Both drew 150 chunks, 314 394 triangles and 579 objects at the spawn, and the dev self-test found no mismatch. Two screenshots from the same pose match except for the minimap (each player explored other ground) and a few far trees still fading in at the edge of the object distance, which depends on when each client loaded their regions.
- **Movement:** alice sprinted 168 m to the nearest cave mouth and down its entrance tunnels to 34 m below the surface; bob walked about 245 m east to the pond near the spawn and swam across it. Neither got a correction, here or in 43 s of both sprinting around a square near the spawn. Bob's presence view showed alice at her exact pose in the cave.
- **Time of day:** after a fresh `Welcome`, both clients' times of day differ by 115–169 ms, the delay between the two reads.
- **Re-entry:** after walking 134 m and 155 m from the spawn, leaving and entering again kept both poses to the 1/256 m and the explored area cell for cell. From the spawn, the server's record held 2–3 cells more than the client had revealed (the client reveals every 8 m, the server on every accepted move), as Task 7a intends.

**Numbers:**

| Measure | Value |
|---|---|
| Chunk generation and meshing, plain Node (5 seeds, every chunk with a surface within 384 m of the spawn, 2 573 chunks) | mean 1.55 ms, p95 2.07 ms, max 11.8 ms (the first chunk fills caches) |
| The same in the browser's terrain workers, from `automataDebug.stats` (two clients, 520–740 chunks each) | mean 2.7–3.2 ms, p95 3.8–4.2 ms |
| Game socket per client, two players standing still | in 0.44 KiB/s (10 presence frames/s), out 0 |
| Game socket per client, both sprinting | in 0.44 KiB/s, out 0.28–0.31 KiB/s (14–15 move frames/s) |
| Firefox on this desktop (RTX 4070), measured by the author: fps, chunks drawn, chunk time in the workers | 180 fps, 141 chunks drawn, mean 4.17 ms, p95 7.00 ms, no corrections |
| Laptop, integrated GPU (measured by the author 2026-12-11, see below): fps at the default view distance (384 m) and medium quality, Firefox and Chromium, standing and after 30 s in a straight line | 142–144 fps in both browsers, the display's 144 Hz refresh rate; 139–146 chunks drawn, no corrections, nothing pending |
| Laptop, chunk time in the workers, Firefox: standing at the spawn (549 chunks) / after 30 s sprinting (766) | mean 6.6 / 7.4 ms (the 217 chunks of the sprint alone: about 9.4 ms), p95 10 / 14 ms |
| Laptop, chunk time in the workers, Chromium: standing at the spawn (512 chunks) / after 30 s in a straight line (730) | mean 3.8 / 4.0 ms (the 218 chunks of the run alone: about 4.4 ms), p95 5.6 / 5.6 ms |

The browser numbers come from a Ryzen 9 7950X3D, while SwiftShader rendered both views on the same CPU, so the workers shared it with the renderer. They meet the 5 ms budget, but a slower laptop CPU may not. Firefox, on the same CPU without a renderer competing for it, misses it: its workers take about 1.4 times as long as Chromium's on average, and its 95th percentile is 7 ms. The whole 7.00 suggests that Firefox's coarser timer rounds to whole milliseconds, so the exact figure is uncertain, but the miss itself is clear.

The laptop numbers (2026-12-11) come from a Ryzen 7 5800H with its integrated Radeon (Vega, Cezanne), on mains power with the balanced power profile, a development build and the whole stack on the same machine. The laptop also has an RTX 3070 Mobile, and the client asks for the high-performance adapter (`frontend/src/automata/render/gpu.ts`), so each browser ran in a fresh profile with `VK_DRIVER_FILES=/usr/share/vulkan/icd.d/radeon_icd.json`, which hides the NVIDIA Vulkan driver. Both browsers loaded only the Radeon Vulkan driver, and `nvidia-smi` listed neither (Firefox leaves `GPUAdapterInfo` empty, so its adapter could not be read in the page). The sprint-only means are derived from the two cumulative means and counts. Firefox's workers take about 1.7 times as long as Chromium's standing and about 2.1 times while moving. Chromium meets the budget on average and its p95 is just over it; Firefox misses it by about 2× while moving. Both keep up with a moving player (nothing pending), so the miss delays streaming but does not show in the frame rate.

### Open

- **The chunk budget in Firefox.** 5 ms per chunk is missed in Firefox (p95 7 ms on a Ryzen 9 7950X3D). The worker time decides how fast the world streams in, not the frame rate (180 fps on the RTX 4070), so this delays the world loading rather than making play stutter. Plan: record the terrain worker in Firefox's profiler while sprinting, compare it with Chromium's, and speed up the hottest core functions (density sampling and meshing are the likely ones) without changing their results, since the golden vectors must stay. The laptop's numbers tomorrow show how far it misses on a slower CPU.
  - **Parked** (the author's choice, 2026-12-10), until after the main plan's next steps: a Node profile puts 85 % of a chunk's time in meshing (1.35 of 1.58 ms), with `surfaceNets` alone at 31 %. It reads each sample up to 8 times through the `at()` closure, loops over the edges with a destructuring `for … of`, makes a closure per surface cell and grows plain arrays with `push`; the fixed-point normals (`nodeQ`, `isqrt`, `mulShift64`, `densityBlockQ`) take most of the rest. Two options, in this order:
    1. Rewrite `surfaceNets` in TypeScript: signs read once into a bitfield, a flat edge table, no closures per cell, preallocated typed arrays. Its output stays bit-identical (golden vectors).
    2. Only if Firefox on the laptop is still over 5 ms after that: the mesher and its normals as a small WebAssembly module (64-bit integers, the same speed in every browser), keeping the rest of core in TypeScript. That needs a new toolchain (Rust or AssemblyScript), so it is a decision under spec section 24 and AGENTS.md; the build and images change with it.
  - **Laptop measured (2026-12-11):** Firefox misses the budget there too, by about 2× while moving (sprint chunks about 9.4 ms on average, p95 14 ms), so the condition for option 1 is met. Option 1 is unparked and done (#231–#233, 2026-12-11 "Chunk time" entry); WebAssembly is judged only by the laptop's Firefox numbers after it.
- **fps on an integrated GPU, and the chunk time on a laptop CPU.** Headless Chromium on this machine offers only SwiftShader (a fallback adapter): with hardware Vulkan its GPU process crashes, and the machine's Radeon 610M is not exposed to the system. SwiftShader's 15–27 fps say nothing about a GPU. As the plan says, the author measures on a laptop with an integrated GPU: a development build, a world at the default settings, and `automataDebug.stats` in the browser console (`fps`, `chunkMeanMs`, `chunkP95Ms`, `chunksDrawn`) after standing at the spawn for 30 s and after sprinting for 30 s. The default view distance of 384 m (Task 7b) stays proposed until then. If the laptop misses 60 fps or 5 ms, the plan is: default view distance 256 m, and the object distance of medium quality down to 128 m; a profile in Chromium's performance panel decides whether the terrain or the objects cost more.
  - **Measured (2026-12-11, numbers above):** 142–144 fps in Firefox and Chromium on the integrated Radeon of a Ryzen 7 5800H, held at the display's 144 Hz, so the GPU has headroom at 384 m and medium quality. The miss is only the chunk time, which delays streaming and is not a cost of the view distance per frame. **Confirmed by the author (2026-12-11):** 384 m stays the default view distance; the 256 m fallback is not used.

### Confirmed by the author (2026-12-28)

All as written below.

- **Development hooks for the check:** `automataDebug` (development builds only) gains `workerChecksum(request)` (an FNV-1a checksum of what this client's terrain workers make for a chunk or region request, without the timing; `frontend/src/automata/workers/checksum.ts`, with a test), `dayTimeMs()`, `explored()` (tiles and cells) and `entrances` (the ends of each planned cave's entrance tunnels). Production builds have none of them.
- **A hot reload shifts the time of day** (development only): when Vite reloads the world view, it mounts again with the stored `Welcome` but a new start time, so its time of day lags by the time since `Welcome` (1.3 s in the check). Entering again fixes it. Nothing to change.

## 2026-12-10 — Stage 3 plan refinement

Refining the Stage 3 plan to step level (#176) against the code after Stage 2 turned up a gap and a question of order. Stage 3 keeps machines inert, but every tier 1 building piece costs stone bricks or copper parts, which only the furnace makes, and the furnace works from Stage 4 on: without a way to get them, nobody could place a foundation, a wall or a belt in Stage 3. And the plan put region replication (Task 10) and the whole client (Task 11) at the end, so nothing of Tasks 1–9 could be checked in the browser until the last weeks. The author decided both, which tier 0–1 buildings Stage 3 places, and open question 94 (#227–#230). The starting numbers of the refined plan are proposed with the task that implements them.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 227 | Items before smelting | Platform admins can give themselves items from the in-world menu, but only while the world server runs with a development flag, off by default. | Stages 3–5 check tier 1 and later pieces in the browser before their machines work. Assumed: the flag is `AUTOMATA_DEV_COMMANDS=1`, documented in README; given items count as obtained (#74), so they unlock recipes as picked-up ones do; a world server without the flag refuses the request like any other unknown request. |
| 228 | Go to player (open question 94) | Platform admins can pick a player and land next to them, checked by the server like flying (#212). Students never see the action. | A new in-world request, refused for everyone but platform admins. Assumed: it lands the admin at the nearest free spot within 3 m of the player, in caves too, and the player is not told; others see the admin arrive as after any move. |
| 229 | Stage 3 task order | Vertical slices, as in Stage 2: region replication and an entity layer come first, and each task then brings its rules, server actions and UI together, with a browser check per task. Same scope as before. | The plan's tasks are renumbered: the old Task 10, replication, becomes Task 2, and hiding name labels behind rock (2026-12-03 Task 6 entry) moves with it. |
| 230 | Buildings in Stage 3 | Every tier 0–1 building of the catalogue can be placed in Stage 3, except the engine link (Stage 4, #64). Machines stay inert until Stage 4. | Workbench, wooden chest, wooden supports, foundations, ramps, walls, roofs, stairs, railings, lanterns, belt T1 runs, vertical belts, splitter, merger, item sink, furnace and burner extractor. An inert machine has no recipe, buffer or menu yet; an extractor still snaps to a free deposit and holds it (#72). |

### Confirmed by the author (2026-12-28)

All as written below; the starting values are still tuned in playtests.

- **In-world requests by subject:** the in-world control range 0x30–0x3F has 12 free tags, and Stage 3 adds several dozen requests. Each subject takes one tag with an `op` field in its JSON: `Inventory` (moves, splits, drops, give), `Gather`, `Craft`, `Build` (place, remove, configure, drag), `Container`, `Team`, `Chat` (messages and pings), `Player` (use item, respawn, go to player). Results keep the `Result` frame with reason codes (#166).
- **Starting values of the plan** (tuned in playtests): reach 5 m for picking up, mining, felling and opening, 24 m for building (#52); region subscriptions up to 768 m (the largest view distance) around the player; team invites valid for 5 minutes while both stay in the world; chat messages up to 200 code points, 1 per second with a burst of 5, pings 1 per 2 s; holding the mouse button keeps mining progress only while the target stays the same.

## 2026-12-11 — Chunk time: the mesher rewrite

The laptop numbers (Task 8 entry) put Firefox's chunk time at about twice the 5 ms budget while moving. A fresh Node profile on the laptop (Ryzen 7 5800H; 1 410 surface chunks around the spawn of 5 seeds) split a chunk in the worker into `surfaceNets` 1.19 ms, density sampling 0.44 ms, the rest of `meshChunk` 0.40 ms, and `columnSummary` about 0.56 ms per call, which the worker repeated for every chunk request although it depends only on the column. The author unparked option 1 of that entry and took all three proposed changes.

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 231 | Mesher rewrite (Task 8 entry, option 1) | Unparked now, before Stage 3 Task 1. | WebAssembly stays parked; it is judged by the laptop's Firefox numbers after this change. |
| 232 | Scope | The `surfaceNets` rewrite, no second column summary per chunk, and a cheaper biome lookup in `meshChunk`. | See below: the third turned out not to pay. |
| 233 | Normals in the golden meshes | The golden mesh rows gain a checksum of the normals' float bits, written from the code before the rewrite. | A change of the mesher cannot change the normals unnoticed. Adding the column changed no existing value. |

### Done

- **`surfaceNets`** (`automata/core/src/mesh/surfaceNets.ts`): the signs read once into a byte array, the cell's mask from eight byte reads, a flat edge table instead of destructured pairs, no closures in the loops, and typed arrays reused from call to call and copied out at the end. Each edge runs from the corner whose bit on its axis is 0, and its crossing t lies in [0, 1], so the old sum terms are exactly t along the edge's axis and the start corner's bits on the other two; the rewrite adds those in the same edge order, so the floats come out the same. 1.19 → 0.40 ms per chunk in Node.
- **No second column summary:** the main thread sends the column's `ColumnInfo` with each chunk request, when it has it, and the worker rebuilds the summary from it (`summaryOf` in `frontend/src/automata/workers/handler.ts`): heights go out as Q16.16 / 65 536, which a double holds exactly, so they come back unchanged. Chunks asked for before their column's info arrived (those near the player) still summarise the column. Empty and full chunks now cost next to nothing in the worker.
- **Not done: the biome lookup.** Measured, the copy, sort and `Map` in `meshChunk` cost about 0.02 ms per chunk; the 0.40 ms are `biomeWeights` itself (about 0.42 ms per chunk's columns) and `surfaceHeightQ` (about 0.11 ms). Caching them per worker would hit rarely, since the pool hands each job to whichever worker is free. A faster `biomeWeights` changes terrain code pinned by golden vectors, so it is a separate step if the numbers ask for it.
- **Checks:** every output array of `surfaceNets` and `meshChunk` (float bits) and every column summary of the 1 410 chunks and 845 columns is identical before and after; the golden meshes pass with the normals pinned; a frontend test checks that the summary rebuilt from the info equals `columnSummary` and that a chunk meshed with the info equals one meshed without. All gates pass: core 730 tests, lint and type-check; frontend 202 tests, lint (the 7 older warnings outside Automata), type-check and build.

**Numbers in Node on the laptop**, per surface chunk in the worker:

| | Before | After |
|---|---|---|
| column summary | 0.56 ms | 0 with the column's info |
| density sampling | 0.44 ms | 0.45 ms |
| `surfaceNets` | 1.19 ms | 0.40–0.43 ms |
| rest of `meshChunk` | 0.40 ms | 0.41 ms |
| total | about 2.6 ms | about 1.3 ms |

`automataDebug.stats` averages over every chunk the workers answer, empty and full ones included, which are now cheaper too; the 95th percentile is set by the surface chunks.

**Firefox on the laptop after the change** (measured by the author, as in the Task 8 entry, iGPU, fresh profile):

| Firefox, laptop | Before | After |
|---|---|---|
| standing at the spawn: chunk mean / p95 | 6.6 / 10 ms (549 chunks) | 2.7 / 4 ms (523 chunks) |
| after 30 s sprinting: mean of the sprint's chunks alone / p95 | about 9.4 / 14 ms (217 chunks) | about 4.8 / 10 ms (187 chunks) |
| fps | 142–144 | 142–144 |

Standing now meets the budget, and the moving mean is just under it; the moving p95 still misses it by about 2×. The mean includes the empty and full chunks, which this change made cheaper, so it flatters the surface chunks somewhat; the p95 does not.

### Open

- *(Answered by #234 and #235.)* **The moving p95 in Firefox (10 ms on the laptop).** A mean of about 4.8 ms with a p95 of 10 ms points at a tail rather than at every chunk: possibly garbage collection in the worker, cave chunks with more surface, or the workers competing with the main thread while sprinting. Firefox's worker timer counts whole milliseconds here. Next: a Firefox Profiler recording of the terrain workers while sprinting, to see what the slow chunks spend their time on, before choosing between `biomeWeights`, density sampling and WebAssembly.
  - **Recorded (2026-12-11, about 27 s of sprinting, 4 terrain workers, 497 jobs of which 154 chunks; the profiler adds overhead, chunk jobs mean 5.4 ms, p95 13.6 ms).** Garbage collection itself costs about 0.2 ms per job. The tail comes from the JIT: every 5.0–5.2 s each worker runs a major collection (reason `DOM_WORKER`) that discards all of its compiled code, Baseline, Ion and the type feedback included (`DiscardJit` markers), so the terrain code runs cold again and warms up anew. The slowest 10 % of chunk jobs (≥ 10.8 ms) show about 34 bailouts and 5 invalidations each, against 8 and 0.9 for the rest, nearly all "first execution" bailouts in code that runs on every chunk (the `surfaceNets` loops among them), which only happens after the feedback is gone. Jobs in the second after a discard have a p90 of 8.9 ms against about 4.3 ms later; they hold half of the jobs of 8 ms or more. Without that second, the p95 of all jobs falls from 9.4 to 7.4 ms, so the discards explain part of the tail, not all of it.
  - A page cannot turn this collection off. Making the JavaScript cheaper shortens warm and cold chunks alike. WebAssembly code is not discarded by these collections and needs no type feedback, so it would remove this tail, but only for the code that moves; after the rewrite the mesher is about a third of a chunk, and density and biomes are terrain code the server also runs, pinned by golden vectors.

## 2026-12-11 — Chunk time: what remains

Answers to the questions after the Firefox profile ("Chunk time" entry, open item).

### Decided

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 234 | Firefox's moving p95 | Accepted for now. Stage 3 goes on with Task 1; the tail is taken up again in Stage 6's performance pass (Task 5): first cheaper `biomeWeights` and density sampling, which shorten warm and cold chunks alike, and WebAssembly only after that, then for the whole chunk path and as its own decision under spec section 24. | The "Chunk time" entry's open item is closed by this. A WebAssembly mesher alone is not pursued: after the rewrite it would cover about a third of a chunk. |
| 235 | The chunk budget per browser | Chunk generation and meshing ≤ 5 ms per chunk in a worker **on average** in every supported browser; the **95th percentile** ≤ 5 ms in Chromium and best effort in Firefox, whose workers discard their compiled code every 5 s (2026-12-11 profile). | Spec section 21 and Stage 6 Task 5 say so. Measured as in the Task 8 entry; the review comments give mean and p95 per browser. Assumed: "on average" is `chunkMeanMs` after 30 s of sprinting, and the laptop with an integrated GPU (Ryzen 7 5800H) is the reference machine. |

## 2026-12-18 — Stage 3 Task 1: items, inventory and solo teams

Stage 3 Task 1 is implemented (plan `2026-12-02-automata-stage-3-building.md`): the tier 0–1 catalogue subset in code, the inventory with its hotbar and suit slot, solo teams, obtained items, the batched writer, protocol version 3 with `Inventory` and `InventoryView`, the development give command (#227), and the HUD with the hotbar, the inventory window and the give dialog.

### Done

- **Core** (`automata/core`): `src/catalog/{items,recipes,buildings,tiers}.ts` (the tier 0–1 subset with the catalogue's stack sizes, tiers, hand and workbench recipes and building costs; a test ties every tier 0–1 building to its shape in `shapes.ts`), `src/items/inventory.ts` (40 slots, 8 of them the hotbar, and the suit slot; add, take, move, split, counts), `src/rules/teams.ts` (team roles of #27, team names under #190, the solo team's name, #29, #108) and `src/rules/health.ts` (100 HP, GDD section 16). The determinism lint covers `src/items/**` and `src/rules/**`. `KEY_ACTIONS` gains `inventory` (Tab).
- **Protocol 3**: `Inventory` (0x34) with the ops `move`, `split`, `select` and `give`; `InventoryView` (0x47); `Welcome` carries the team id and whether the player may use the development commands; five reason codes `inventory.*`.
- **World server**: the player record gains team, inventory, hotbar selection, suit and health; `automata_teams` and `automata_team_progress` in all three stores (unique per world and team in MongoDB, removed with the world); `world/Teams.ts`, `world/Inventories.ts`, `world/Batch.ts`; `AUTOMATA_DEV_COMMANDS` in `config.ts`, passed to the workers and documented in README.
- **Frontend**: `world/inventory.ts` (the client's view), `ui/{Hud,Hotbar,InventoryWindow,GiveDialog}.tsx`; 1–8 and the wheel pick the hotbar slot, Tab opens the inventory window and frees the mouse like the map, Esc or Tab closes it; the world menu offers "Give items" when Welcome allows it; item names and the new texts in the string table; `automataDebug.inventory()` in development builds.

### Checks

- **Gates**: core 38 suites, 807 tests, lint and type-check clean; server 18 suites, 398 tests, 38 integration tests, lint and type-check clean; frontend 31 files, 224 tests, lint (the 7 older warnings outside Automata), type-check and build. Prettier clean.
- **Browser check** (headless Chromium with WebGPU on SwiftShader, own stack on ports 3100–3103: scratch MongoDB, world server with `MONGODB_URL` and `AUTOMATA_DEV_COMMANDS=1`, backend `start:docker` with the MongoDB login, Vite): `admin` (a platform admin) created a world; Welcome allowed the give command and the world menu showed "Give items". Gave 150 stone (two stacks: 100 and 50) and 80 wood; moved the 50 stone to slot 14 by clicking, split the wood with Shift onto slot 21 (40 and 40), dragged one wood stack onto slot 5 with a real drag (CDP `Input.setInterceptDrags`), and got "Only a suit goes into the suit slot." for wood dropped on the suit slot. 3 and the mouse wheel under pointer lock selected hotbar slots 3 and 4. After a page reload and entering again, slots and selection were identical; MongoDB held the record (inventory, `hotbar: 3`, `health: 100`, `teamId: 1`), the solo team "Teacher" (the display name) and the progress `obtained: ["stone", "wood"]`. With the world server restarted without the flag, the same admin's menu had no "Give items" and the inventory was unchanged. No console errors. The settings dialog lists the Inventory key (Tab).

### Confirmed by the author (2026-12-28)

All as written below, except the key binding, which #241 changes.

- **Inventory rules** (`items/inventory.ts`): adding fills stacks of the item first, then empty slots, both in slot order, so the hotbar fills first; it never fills the suit slot. Taking (crafting and costs, Tasks 3 and 4) takes from the last slots first, so the hotbar's stacks last longest, all or nothing; a worn suit is neither counted nor taken. A whole-stack move merges onto the same item as far as it fits (the rest stays) or swaps with another item; a split moves a count into an empty slot or onto the same item, and is refused onto another item or a full stack (`inventory.occupied`). Only suits go into the suit slot, also in a swap.
- **The window**: dragging or clicking a stack and then a slot moves it; Shift moves half, rounded up. The hotbar row sits apart above the other 32 slots, the suit slot beside them. Until the icons of Task 10, item names stand in, with the count when above 1.
- **Hotbar selection**: the client's. It changes at once and goes to the server as `Inventory{select}`, answered without an `InventoryView`; only the first view of a stay sets it (from the record), so a view the server sent before it saw a selection never turns it back. The record keeps it, written with the batch.
- **Catalogue subset**: the heat and cold suits (tiers 4 and 5) are in the item list already, so the suit slot has items and the give command can hand them out; their recipes come with Stage 4. Pickaxes carry a harvest level apart from their item tier (stone 0: mines ores up to tier 1, #17). Belt T1 is a run cost per metre (`RUN_COSTS`), a vertical belt costs 2 copper sheet per metre; costs are looked up with `buildingCost()`, since a missing id such as `constructor` would reach `Object.prototype`. Each recipe's tier is its output's.
- **Wire**: `Inventory` requests carry a `requestId` and are answered with `Result`, as every other request (the plan wrote `seq`). Slots outside 0–40, counts out of range and unknown ops fail the guard, so the connection closes with `protocol.malformed` as for every other range check (the plan's "unknown slot → Result code"); an empty slot answers `inventory.empty`, more than held `inventory.count`. `give` takes 1–4 000 of a known item, answers `Result` data `{ added }`, `inventory.full` if nothing fits, and what does not fit is not given (no ground pile before Task 6). `InventoryView`: u8 selected, u8 count, then per slot that holds something u8 slot, u16 item index in `ITEM_IDS`, u16 count, in slot order, each slot once, within its stack size, only suits in slot 40; sent after `Welcome` (before the markers) and after each change. Appending to `ITEM_IDS` keeps the indices; any other change needs a new protocol version. `Welcome` gains `teamId` (u32) and a flags byte with `devCommands` (bit 0), set only for platform admins on a server with the flag.
- **Give without the flag**: answered `permission.denied`, as the plan's Step 2 says (#227 had assumed "like an unknown request"). `AUTOMATA_DEV_COMMANDS` takes `1` or `true`, `0` or `false`; anything else stops the server at start, and a server with the flag logs a warning when it starts.
- **Teams and records**: team ids are u32 per world, counting up from 1 (the largest stored id + 1). A solo team is named after the display name, cleaned up if it breaks the rules of #190 ("Team" if nothing is left), with the player as its owner and their join time. The team's member list decides a player's team; the record's `teamId` is a copy. `automata_team_progress` keeps obtained items by catalogue id, also ids this server does not know, for a later catalogue. Items count as obtained (#74) when a player enters holding them and after every inventory change. A record's stacks that cannot be read (unknown item, slot out of range or taken twice, more than a stack, no suit in the suit slot) are dropped on entering, with a log line naming the player id, never the user (#108); health reads as 100 until Task 8.
- **Batch**: one per world; the first change after a flush starts its 2 s, and then the latest state of every marked player, team and progress is written once. Leaving drops the player's pending write, since leaving writes the record; unloading forces the batch. The 30 s pose save stays.
- **Key binding**: `inventory` defaults to Tab, which the world view keeps from moving the focus. A player who had bound Tab to another action before loses their saved settings to the defaults, since the guard refuses two actions on one key; the guard could instead give the new action a free key.

## 2026-12-18 — Stage 3 Task 2: entities, region replication and the entity layer

Stage 3 Task 2 is implemented (plan `2026-12-02-automata-stage-3-building.md`): the building grid in core, entities with their occupancy and colliders, harvested objects, region subscriptions with snapshots and changes, presence limited to the subscribed regions, the development Build ops that stand in for building until Task 4, and the client's entity store and entity layer.

### Done

- **Core** (`automata/core`): `src/grid/cells.ts` (1 m cells, rotations, footprints and ports after rotation, regions as generation's 64 m squares, `regionsWithin`), `src/grid/entities.ts` (`Entity`, `entityProblem`, `shapeBoxes`, `entityColliders`, and `EntitySet`: entities by region, occupancy and harvested objects, the physics' overlay), `src/grid/occupancy.ts` (cells per region). `PhysicsWorld` takes the overlay (`setOverlay`) and drops the cached colliders of the 16 m cells a change touches (`invalidate`); `Generation.collidersIn` and `Terrain.collidersIn` leave out removed objects; `gen/objects.ts` reads and writes object ids. Protocol 3 gains `SubscribeRegions` (0x48), `RegionSnapshot` (0x49), `EntityAdded` (0x4A), `EntityRemoved` (0x4B), `EntityUpdated` (0x4C), `Build` (0x37) with `devPlace` and `devRemove`, and the reason codes `build.occupied` and `build.notFound`.
- **World server**: `automata_entities` and `automata_world_objects` in all three stores (unique per world and id in MongoDB, indexed by region, removed with the world); `world/Entities.ts` (entities with builder and time, harvested objects, their records), `world/Regions.ts` (subscriptions, regions whose snapshot went out, paced snapshots); `WorldRuntime` places, removes and changes entities and harvests objects through the batch and tells each region's subscribers, sends each session its own PlayerStates, and answers `Build`; the worker loads entities and changed objects with the world and routes `SubscribeRegions` and `Build`; the Host refuses `Build` outside a world. A shared scenario (`test/entityReload.ts`) unloads and reloads a world with the memory store and with MongoDB.
- **Frontend**: `world/entities.ts` (`EntityState`: follows the player, applies snapshots and changes), `render/entityModels.ts` and `render/layers/EntityLayer.ts` (placeholder boxes, one instance per entity), `ObjectLayer` leaves harvested objects out, `ChunkManager` subscribes as it streams, `PlayerMovement` predicts against the entities, `Presence` stops drawing a player the server no longer lists; the session keeps the entity state per stay. Development builds: `automataDebug.entities()`, `harvested(id)`, `place(kind, x, y, z, rotation, height)`, `remove(id)`, and `stats.entities` and `stats.regions`.

### Checks

- **Gates**: core 42 suites, 1 286 tests, lint and type-check clean; server 20 suites, 424 tests, 44 integration tests (the reload scenario against MongoDB among them), lint and type-check clean; frontend 33 files, 237 tests, lint (the 7 older warnings outside Automata), type-check and build. Prettier clean on the changed source and test files (README and this log were not Prettier-formatted before and stay so).
- **Browser check** (headless Chromium with WebGPU on SwiftShader, own stack on ports 3100–3103: scratch MongoDB, world server with `MONGODB_URL` and `AUTOMATA_DEV_COMMANDS=1`, backend `start:docker` with the MongoDB login, Vite): `admin` (a platform admin) created a public world and `user1` entered it from the public list. The admin placed 11 entities near the spawn with `automataDebug.place` (foundation, wall, furnace, ramp, stairs, lantern, a 5 m wooden support, chest, splitter, workbench, burner extractor); both clients listed the same entities and drew them. Two were removed and placed again, which both clients followed; a placement on a taken cell answered `build.occupied`, a second removal `build.notFound`. `user1` walked into the wall and stopped at x 15.305 (its face at 15 plus the body's 0.3 m) and jumped onto the foundation, standing on its top at y 9.000, with no correction. The admin flew 1 km east and back: their client dropped all 11 entities between 407 and 601 m out (view distance 384 m, kept one region longer) and had the same 11 back on return; over the same stretch `user1` stopped getting the admin's states, so neither their box nor their name label showed, and got them again on return; no corrections. MongoDB held the 11 entities with builder and region, and not the removed ones. No console errors; the only warnings were the development build's double connect of the session socket, from before this task.

### Confirmed by the author (2026-12-28)

All as written below; loading a world's entities with the world was asked separately and kept.

- **A world's entities load with the world**: the plan had them loaded per region on demand. The server loads a world's entities and changed objects with the world instead, as its teams and progress: Stage 4's simulation ticks every machine of a loaded world whether a player is near or not (spec section 13, catch-up in section 15), so a region could never unload while its world runs, and at the cap of 20 000 entities (#139) a world's records stay a few MB. Regions are what clients subscribe to and what the store indexes.
- **Entity record**: `{entityId, kind, cell, rotation, height, teamId, config}` on both sides; the server and the store add `builder` (the user id, #36, never sent) and `placedAt`, the store `worldId` and `region`. `height` joins the plan's fields, since supports and vertical pieces are built at a chosen height (#60) and the occupancy needs it; for other pieces it is the shape's own. `cell` is the footprint's lowest corner after rotation, and the model's origin (#51) is the bottom centre of that footprint. Entity ids are u32 per world, counting up from the largest stored id + 1, records that could not be read included. An entity belongs to the region of its cell; its footprint may reach into the next one. Stored records of an unknown kind or overlapping another are left out on load (and left in the store) with a log line.
- **Rotation**: quarter turns clockwise seen from above, as ruins turn: the front (+z, south) faces west after one turn, and ports turn with it (`placedPorts`).
- **Collision**: every Stage 3 piece blocks with its footprint's box (#104), its top walked on like other flat colliders; ramps rise towards their front in 8 steps of 0.125 m, stairs in 32 steps of 0.125 m (a body's front edge reaches 0.3 m ahead, so steps of 0.25 m on a 45° flight would meet the step height and stop it); railings and lanterns are full boxes until their models. Walking through wires waits for wires (Stage 5), and Task 5 decides whether belts are walked on.
- **Harvested objects**: stored per object in `automata_world_objects` (state `harvested`, with the time); the snapshot carries them as object kind and index in its region, and the server's physics lets players through at once. Until Task 3's gathering tells subscribers, a harvest reaches clients with the next snapshot only.
- **Subscriptions**: `SubscribeRegions` names the whole set each time (u16 count, then i16 rx and rz each, at most 1 024 regions). The client sends it whenever its set changes: the regions within its view distance (at most 768 m), each kept until it is a region (64 m) further away. The server keeps those within 768 + 128 m of where it has the player, sends a snapshot of each new one, nearest first, on subscribing and on every tick until 32 KiB went to the session, at least one region each time (_starting value_; the proxy closes a socket with 1 MiB buffered), and from then on the region's `EntityAdded`, `EntityRemoved` and `EntityUpdated`; an entity that moves to another region is removed for the old region's subscribers and added for the new one's. A region left out gets nothing more; the client forgets it at once and ignores news of a region whose snapshot has not arrived, since the snapshot brings them.
- **RegionSnapshot**: i16 rx, i16 rz, u8 part, u8 parts, u16 entity count and the entities, u16 harvested count, then u8 object kind and u16 index each; the parts of a region follow each other under 64 KiB, and part 0 replaces what the client knew of it. An entity is 23 bytes plus its configuration (u16 length and UTF-8 JSON; none for an empty one, at most 1 024 bytes). `EntityUpdated` sends the whole entity.
- **Presence**: each session gets its own PlayerStates, with the other players standing in its subscribed regions and without itself; the client stops drawing and labelling a player once a state leaves them out. Labels are hidden by distance only; hiding them behind near rock would need a depth test.
- **Development Build ops**: `Build{devPlace}` (kind, cell, rotation, height for adjustable pieces) places for the caller's team with the caller as builder and checks only the occupancy; `Build{devRemove}` removes any entity; both only for platform admins on a server with `AUTOMATA_DEV_COMMANDS`, anyone else gets `permission.denied`. Task 4 brings `place` with costs and rules; README documents the flag's new use.
- **Placeholders**: the boxes of `shapeBoxes`, coloured by group (production orange, extractors red-brown, logistics yellow, storage brown, power blue, building pieces grey, the workbench wood, lanterns light yellow), with a dark strip low on the front of machines and storage; lit as on the surface (no underground flag yet).

## 2026-12-18 — Stage 3 Task 3: gathering, harvested state, crafting and unlocks

Stage 3 Task 3 is implemented (plan `2026-12-02-automata-stage-3-building.md`): picking up loose stones and branches, felling trees, mining rock and wall formations and solid deposits by hand, what stays harvested, crafting by hand and at the team's workbench, the team's unlocks, and in the browser the crosshair, aiming, the gathering progress and the crafting list.

### Done

- **Core** (`automata/core`): `src/rules/reach.ts` (5 m from the eyes to the nearest point of a target; upright cylinders around objects and deposits, boxes around entities), `src/rules/gathering.ts` (target ids, what picking up gives, felling and its yields, mining times per pickaxe level, `gatherPlan` for the item in hand at the team's tier), `src/rules/crafting.ts` (instant crafts, all or nothing, the team's workbench in reach), `src/rules/unlocks.ts` (open tiers, recipe locks, a pickaxe at the team's tier, #141). The raw resources of tiers 2–5 join the item list; the harvest tiers know every tiered ore; deposit ids are parsed like object ids. Protocol 3 gains `Gather` (0x35), `Craft` (0x36), `Unlocks` (0x3C), `GatherProgress` (0x4D), `ObjectHarvested` (0x50) and eight reason codes `gather.*` and `craft.*`. `KEY_ACTIONS` gains `interact` (E).
- **World server**: `world/Gathering.ts` (finding a target near the player, reach with a metre to spare, progress per player), `world/Crafting.ts`; `WorldRuntime` answers `Gather` and `Craft`, runs the held progress every tick, tells a region's listeners about harvested objects, sends the team's unlocks after Welcome and on changes, and limits gathering and crafting to 10 actions a second; `Entities` keeps formations mined in part, stored as state `mined` in `automata_world_objects`; the worker and the Host route the new requests.
- **Frontend**: `input/interaction.ts` (aiming with core's shapes, E and the held left button), `world/unlocks.ts`, `world/gathering.ts`, `ui/{AimHint,GatherProgress,CraftingList}.tsx`; the HUD has a crosshair with the target's name and what the keys do, and the progress bar; the inventory window has the crafting list beside the slots; E on the team's workbench opens it; `EntityState` applies `ObjectHarvested`, so the object layer drops the object at once. Development builds: `automataDebug.aim()`, `lookAt(x, y, z)`, `targetsNear(radius)`, `gather(op)`, `craft(recipe, count)`, `unlocks()`, `gatherProgress()`.

### Checks

- **Gates**: core 47 suites, 1 359 tests, lint and type-check clean; server 21 suites, 444 tests, 45 integration tests, lint and type-check clean; frontend 36 files, 253 tests, lint (the 7 older warnings outside Automata), type-check and build. Prettier clean on the changed source and test files.
- **Browser check** (headless Chromium with WebGPU on SwiftShader, own stack on ports 3100–3103: scratch MongoDB, world server with `MONGODB_URL` and `AUTOMATA_DEV_COMMANDS=1`, backend `start:docker` with the MongoDB login, Vite): `admin` created a public world, `user1` entered it. `user1` walked east of the spawn with the keys, aimed at 8 branches and 5 loose stones and pressed E: each went into the inventory (8 wood, 5 stone) and both clients marked each one harvested at once; the admin's client drew 6 objects fewer within a second. Twice the aim took a tree trunk the player stood against instead of the stone or branch behind it, as it should; from the other side the pick-up worked. The crosshair showed "Branch / E: pick up". In the inventory window the crafting list showed both hand recipes and the note about the workbench; "Craft" made a stone axe and a stone pickaxe, and the unlocks listed both. With the axe selected (3), holding the left mouse button on a tree for 6.6 s felled it: 6 wood, 2 saplings, 1 resin, the bar at 48 % after 3 s, and the tree gone on both clients. With the pickaxe (1) on a rock formation, 15 stone in 30 s, `remaining` counting down from 14, then the formation was gone on both clients. After "Leave world" and entering again, all 15 harvested objects stayed gone for both players and the inventory and unlocks were unchanged; MongoDB held 15 `harvested` records and team 2's progress (`wood`, `stone`, `stoneAxe`, `stonePickaxe`, `sapling`, `resin`). The admin gave themselves 4 resin with the give dialog, placed a workbench (`automataDebug.place`), aimed at it ("Workbench / E: craft") and pressed E: the inventory window opened with the workbench recipes, locked ones greyed with what unlocks them, and Shift-click on Salve made 2 salves. `user1` at the admin's workbench saw "Another team's" and got `craft.station`. `user1` mined a stone deposit by hand: 2 stone in 4 s, `remaining` null, the deposit still there. No console errors; the only warnings were the development build's double connect of the session socket, from before this task.

### Confirmed by the author (2026-12-28)

All as written below, except a step that does not fit the inventory (#240) and the interact key's conflict (#241). The raw resources of tiers 2–5 and the tool in hand were asked separately and kept.

- **Raw resources of tiers 2–5 in the item list**: iron ore, limestone, thrumite, sulfur, pyrelith ore, sand, rimeglass and ice are appended to `ITEM_IDS` (catalogue section 2's tiers, S100), so every solid deposit and wall formation yields an item. The stone pickaxe mines the non-tiered ones (limestone, sulfur, sand, ice) already; they count as obtained, while their recipes wait for their tiers (#64).
- **The tool in hand**: the selected hotbar item is the tool (#112, the held tools of Task 10): the axe fells, a pickaxe mines; with anything else, or nothing, the answer is `gather.tool`. Selecting another slot or moving the tool away while holding the button stops gathering with `gather.tool`.
- **Reach**: 5 m from the eyes (0.2 m below the top of the body, lower while crouched) to the nearest point of the target, exact in integers. Targets are upright cylinders: a tree's trunk (0.4 m, 4 m high at its scale), a loose stone (0.35 m), a branch (0.65 m, it is 1.2 m long), a rock formation (2 m, 2.8 m high at its scale), a wall formation (1 m around its height in the wall), a deposit (1.5 m, from 0.2 m below the ground to 1.3 m above); entities are the box around their colliders. The server checks with a metre to spare, since the pose it holds lags the client's by a move or two; a target whose generation region lies further than reach plus one region from the player is refused (`gather.reach`) before anything is generated for it. The client aims at the nearest target the crosshair's ray meets within 5 m; terrain does not hide targets yet (the reach is short).
- **Gather wire**: `pickUp` takes loose stones and branches only, `start` trees, formations and deposits only, `stop` nothing; a wrong op for a target kind, a non-canonical id or one outside the wire's range (i16 regions, u16 index) fails the guard (`protocol.malformed`). `start` on the target already held keeps the progress; any other `start` drops it, as the refinement entry says, and the server sends a stopped `GatherProgress` for the old target first, so the client's bar ends even if the new target is refused; `stop` is always ok. `GatherProgress` (0x4D) is 16 bytes: flags (bit 0 working), the target as kind (0–4 the object kinds, 5 a deposit), i16 rx, i16 rz, u16 index, then u16 stepMs, u16 elapsedMs, u16 remaining (0xFFFF for a deposit's endless supply), and the reason code as u8, its index in `REASON_CODES`, which makes that list append-only. It goes to the gathering player on start, after the steps a tick completed, and when gathering stops (ok when the target is used up or the button released). Felling is one step of 6 s, so a tree has 1 step remaining.
- **ObjectHarvested at 0x50**: 0x4E and 0x4F are the plan's `ContainerView` (Task 6) and `Health` (Task 8). u8 kind, i16 rx, i16 rz, u16 index; sent to the listeners of the object's generation region; a client applies it only in a region whose snapshot arrived (the snapshot brings it otherwise).
- **Progress on the server**: every tick checks that the target still stands, is in reach and that the item in hand still works on it (a refusal stops gathering with its code), then completes every step that is due, several if a tick came late. A step's yields must all fit, or gathering stops with `inventory.full` and that step's work is lost; `start` already needs room for one step. A formation mined in part is stored as state `mined` with the items taken (`automata_world_objects`, through the batch) and becomes `harvested` at its total; two players mining one formation count down the same remainder.
- **Felling**: 6 wood, 1 sapling and a second one for about half the trees (from a hash of the object id, the same on every server), 1 resin, given at once, so felling needs room for all three.
- **Crafting**: 1–100 crafts per request, all or nothing; the checks in order are `craft.locked`, `craft.station`, `craft.inputs`, `inventory.full`. Workbench recipes need a workbench of the player's own team within reach (protection, #72; the hint says "Another team's" at another team's bench). E on the team's workbench opens the inventory window with the crafting list; a click crafts one, Shift-click as many as the inputs allow. The list shows each input with the count held.
- **Unlocks**: `Unlocks` (control 0x3C) carries the team's tier and the obtained items this catalogue knows, in catalogue order; it follows `InventoryView` after Welcome and goes to every player of the team whenever the team obtains something new. Hand recipes are unlocked from the start (GDD section 8), workbench recipes once the team obtained every input; a recipe above the team's tier stays locked. A pickaxe from a tier above the team's mines like the team's best pickaxe (#141).
- **Action limit**: `Gather` pickUp and start and `Craft` count towards the 10 actions a second of #52 (10 at once, one more every 100 ms per player), answered `rate.limited`; `stop` is never limited. Task 4's building shares the limit.
- **Interact key**: `interact` defaults to E. As with Tab in Task 1, a player who bound E to another action loses their saved settings to the defaults.
- **HUD**: a crosshair dot at the centre; below it the target's name and what E or the held button does, or why it would not (core's rules with the item in hand); the progress bar while gathering; a refusal for 2.5 s.

### Found in the playtest

- **The progress bar never filled**: MUI's determinate bar eases every change over 0.4 s, a fifth of a 2 s step, so it was reset for the next item at about 80 %. The bar has no transition now; in the browser it showed 97–100 % before each new item.
- **Closing the inventory landed in the world menu**: closing it freed the mouse, and a free mouse shows the menu. Closing the inventory or the map with its key or close button now takes the mouse again (`FirstPersonControls.capture`); after Esc a browser may refuse the lock, since Esc is no gesture that allows one, and the menu shows as before.

## 2026-12-18 — Stage 3 Task 4, part 1: placement, costs, protection and limits

The core and server half of Stage 3 Task 4 (plan `2026-12-02-automata-stage-3-building.md`): one placement verdict for the ghost and the server, costs and refunds, dismantle crates, protection of a team's buildings, the building limits, and `Build` place, remove and configure with the action limit. The build mode in the browser follows in a second commit.

### Decided (by the author, 2026-12-18)

- **A minimal dismantle crate now**: crates come with Task 6, but a removal must never be refused for lack of room (#94), so Task 4 brings a crate that is stored, sent and drawn and that its team empties with E; Task 6 adds the container window.
- **Property tests as seeded loops** in plain Jest, without a new dependency: core runs 300 seeded sequences of place, remove and take, the server 12 against a running world.
- **Two commits**: core and server first, then the build mode in the browser.

### Done

- **Core** (`automata/core`): `src/grid/placement.ts` (`placementVerdict`, `footprintBox`, `groundUnder`, `groundLevel`, `groundLevelUnder`, `BUILD_REACH`), `src/rules/costs.ts` (the placeable buildings, tiers, cost per piece or metre, paying all or nothing, refunds, adding what fits), `src/rules/crates.ts`, `src/rules/protection.ts`, `src/rules/limits.ts`. `BUILDING_IDS` gains `dismantleCrate` (1 × 1 × 1, no ports, no cost). Protocol 3 gains the `Build` ops `place`, `remove` and `configure`, `Container` (0x38) with `takeAll`, and 18 reason codes (`build.*`, `protected`, `limit.*`, `container.*`).
- **World server**: `world/Building.ts` (what a place, remove, configure or take may do); `WorldRuntime` pays, places and collects in one step, refunds into the inventory and a crate, empties crates, follows the world's owner and building limits, and counts building towards the 10 actions a second; `Entities` counts entities per builder and per team; the worker passes a lobby change of a loaded world to its runtime (`updateWorld`) and routes `Container`; the Host refuses `Container` outside a world. The reload scenario keeps a crate.
- **Frontend**: the texts of the new reason codes; nothing else changes until part 2.

### Checks

- **Gates**: core 50 suites, 1 429 tests, lint and type-check clean; server 22 suites, 468 tests, 45 integration tests, lint and type-check clean; frontend type-check clean and 36 files, 254 Automata tests. Prettier clean on the changed source and test files.
- **Property tests**: core's 300 sequences placed 5 381 buildings, removed 3 303, left 105 crates (35 of them emptied) and voided 44 stones and branches, with the occupancy and every item accounted for after each step.

### Confirmed by the author (2026-12-18)

All as written below. Asked separately and kept: pieces snap to the ground with no refusal for missing support, the 24 m reach, crates counting towards the limits, the builder's own body blocking, and the protection rules.

- **The verdict's order**: kind (`build.notPlaceable`), an extractor's deposit (`build.deposit`), the world's radius (`build.bounds`), the ground (`build.buried`, `build.slope`), bedrock and the build ceiling (`build.bounds`), reach (`build.reach`), one extractor per deposit (`build.depositTaken`), trees and formations (`build.blocked`), other entities (`build.occupied`), players (`build.player`). The server checks the team's tier (`build.locked`) before the verdict and the limits (`limit.player`, `limit.team`, `limit.world`) and the cost (`build.cost`) after it. A piece that is neither a foundation or ramp nor fully on top of buildings snaps to the ground; there is no refusal for missing support.
- **The ground**: the surface's height (`Terrain.surfaceHeightQ`, the height field with the flat places of deposits and wrecks) at every corner of the footprint's cells. Foundations and ramps stand where asked, need nothing underneath (#59) and are refused only if their top is at or below the lowest corner. Other pieces stand where asked if every cell under the footprint is taken by a building; otherwise on the ground, which may vary by at most 1 m (#58), at the grid level of its lowest corner. Building on cave floors waits for a later stage: the surface lies above a cave, so a cave placement snaps up and fails the reach. Under shallow water as on land (#132).
- **Reach**: 24 m from the eyes to the footprint's box (#52, _starting value_); the server allows a metre more, as for gathering, since the pose it holds lags. Removing and configuring use the same reach to the entity's box, taking from a crate the interaction reach (5 m).
- **Objects**: a generated object is in the footprint when its reach cylinder (`rules/reach.ts`) overlaps the footprint's box, edges not counted; trees, rock and wall formations refuse (#39), loose stones and branches are picked up into the inventory when the building is placed, and what does not fit is lost (#99); the answer counts it (`voided`).
- **Extractors**: the burner extractor snaps its centre onto the solid surface deposit whose centre lies in the footprint asked for (the nearest one if several), and keeps the deposit's id in its configuration (`deposit`); a second extractor on the same deposit is refused. Wells and vents need their own machines (#84, #93).
- **Players**: nothing is placed where a body (0.3 m radius, 1.8 m or crouched 1.2 m high) overlaps the footprint (#104), the builder's own included; standing on top of where it goes does not count.
- **Placeable buildings**: every tier 0–1 building with a cost but the engine link (#230) and the vertical belt, which waits for runs (Task 5); the crate is never placed by players.
- **Costs**: per piece; pieces paid by the metre (vertical belts) times their height. Paying is all or nothing, from the last slots first (`takeItems`); a removal gives the whole cost back (#4).
- **The dismantle crate**: an entity of the kind `dismantleCrate`, appended to `BUILDING_IDS` so the indices on the wire stay, with its items in its configuration (`{ items: [{ item, count }] }`); it stands at the removed building's cell, belongs to the remover's team (#89), blocks like a 1 m box, and counts towards the limits as piles do (#140). Its team, and the world owner, empty it with `Container{takeAll}` (or X on it) as far as the inventory has room (`inventory.full` if nothing moves); an empty crate is removed. Task 6 decides whether crates move into `automata_world_objects` with the piles.
- **Protection**: the own team and the world owner remove and configure (#24, #72); a public container (#133) changes nothing about that; platform admins have no rights in a world from being admins, beyond the development ops (#227). World admins have no rights over other teams' buildings until the ban removal of Task 7 (#82).
- **Configure**: merges the given settings into the entity's configuration; every setting must be one its kind has, and no kind has one before Task 6 (`build.config`); an empty change is answered ok.
- **Limits**: per entity (#167), crates included; the lobby's change reaches a loaded world at once through the worker's `update` op (`WorldRuntime.updateWorld`), and a lower limit refuses new buildings only (#87). The same path carries a new owner.
- **Answers**: `place` answers `Result` data `{ entityId, voided }`, `remove` `{ crateId }` when a crate was left (else `{}`); every `Build` op but the development ones and `Container{takeAll}` count towards the 10 actions a second, shared with gathering and crafting.

## 2026-12-18 — Stage 3 Task 4, part 2: build mode, ghost and build menu

The browser half of Stage 3 Task 4: every player builds with the build menu, the ghost and the remove key; the dismantle crate is drawn and emptied with E.

### Done

- **Keys**: `buildMenu` (Q), `rotate` (R) and `remove` (X) join core's `KEY_ACTIONS` (#113); stored settings without them get the defaults, and the settings dialog lists them. The right mouse button stops building.
- **Build mode** (`frontend/src/automata/build/BuildMode.ts`): every other frame the ray from the eyes steps 0.25 m up to 24 m until it meets the surface or an entity box; the footprint is centred on that point, on top of a building it meets from above, beside one it meets on a side, and otherwise at `groundLevelUnder`. Core's `placementVerdict` judges it with the client's terrain, entities and the bodies of every player in sight, then the team's tier (`build.locked`) and the inventory (`build.cost`); limits only the server knows. The left button sends `Build{place}` for a valid ghost; on an invalid one it does nothing, since the hint already says why. R turns the ghost, and the turn stays when another building is chosen.
- **Ghost** (`render/layers/GhostLayer.ts`, `shaders/ghost.wgsl`): the kind's placeholder boxes, tinted green or red, half lit and 45 % opaque, drawn after water, tested against depth without writing it.
- **Build menu** (`ui/BuildMenu.tsx`): Q opens it and frees the mouse like the inventory; it lists core's `placeableBuildings` with cost and held counts, greyed above the team's tier or when unaffordable, and offers "Stop building". **Build hint** (`ui/BuildHint.tsx`) replaces the aim hint while building: the kind, its cost, the keys or the reason, and how many stones and branches would be lost for want of room (#99).
- **Removing and crates**: X removes the building the crosshair meets within the build reach (24 m, entities only), as the server allows; E on a dismantle crate sends `Container{takeAll}`. Refusals show under the crosshair like gathering's. The aim hint names every building (`building.*` texts for the placeable ones and the crate) and shows "X: remove" for the team's own; crates are drawn orange-brown.
- **Lab sheet**: the build keys and a "Building" section.

### Checks

- **Gates**: frontend lint (no errors; 7 warnings in older files outside Automata), 38 test files with 268 Automata tests, type-check and build; core 50 suites, 1 430 tests, lint and type-check; backend 13 suites, 123 tests (the lab sheet); Prettier clean on the changed source and test files. Not checked live: placing a workbench and crafting at it, a furnace, and a foundation on a slope (the Stage 3 plan's Step 5 lists them; unit tests cover the rules).
- **Browser check** on an own stack (MongoDB 3103 from the integration tests' cached binary, world server 3102 with `AUTOMATA_DEV_COMMANDS=1`, backend 3101 on `start:docker`, Vite 3100), admin and user1 in their solo teams, pointer lock simulated in the page since the browser pane refuses it, the real key and mouse handlers driven by events:
  - the build menu lists 15 buildings with costs and held counts and greys the unaffordable ones;
  - a foundation's ghost is green on flat ground, placing it put it on the ghost's cell and took 4 bricks;
  - a wall's ghost stood on the foundation (y + 1), R turned it, it was placed turned; red ghosts said `build.occupied` and `build.player`;
  - X removed the wall from 7 m and refunded 4 bricks;
  - a burner extractor snapped onto a stone deposit and kept its id; a second one said `build.depositTaken`, one beside it `build.deposit`;
  - 12 quick requests: the 11th and 12th `rate.limited`;
  - user1 saw the buildings; X on the admin's foundation answered "This belongs to another team." (`protected`);
  - the admin with a full inventory removed the extractor: a crate with 8 bricks appeared at its cell, user1's take was `protected`, the admin's E said "Your inventory is full.", and after placing two foundations E moved the 8 bricks and the crate vanished for both players;
  - leaving and entering again kept the buildings and the position; no console errors in either tab.
- **Found and fixed in the check**: X only reached buildings within the 5 m interaction reach (now the 24 m build reach); the crosshair picked a deposit's reach cylinder over a crate or extractor standing in it (a building the ray meets now beats a deposit); a click on an invalid ghost showed its reason twice. In development, a hot reload of the world view puts the player back at the first Welcome's position until the next entry; players never see it.

### Confirmed by the author (2026-12-18)

All as written below. The keys stay for now; the author wants to be asked again at the end of Stage 3 whether to change them (Task 11, Step 5).

- The keys Q, R, X and the right button (#113's proposal), and that the ghost keeps its turn across buildings.
- The ghost's look (green or red, 45 % opaque, half lit) until the team's models (Task 10).
- Crates stand in the removed building's lowest corner cell: under an extractor that is inside the deposit's marker, half hidden. Task 6 decides where crates and piles go when ground piles come.

## 2026-12-28 — Confirmations and belt decisions

Before Stage 3 Task 5 the author went through what was still open: how belts are dragged, turned and removed, the proposals of Stage 3 Tasks 1–3, the older ones of Stages 1 and 2 and of the asset brief, and the two hardening notes from the Stage 1 review. The confirmed proposals are marked in their entries. The Stage 2 review comment turned out to be on issue 443 since 2026-12-17.

### Decided (by the author)

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 236 | Dragging a belt | Click the start, then click the end; the right button cancels. An end that is not in line with the start gives one corner, with an automatic support there; R flips which axis comes first. | Settles the GDD (click, click) against the Stage 3 plan (hold and release). One can look around and walk between the clicks. More corners take more drags. |
| 237 | Height of supports and vertical belts | While a piece of adjustable height is selected in build mode, the mouse wheel changes its height instead of the hotbar slot. | Keys 1–8 still pick slots; no new key. |
| 238 | Removing part of a belt | A tap on X removes the metre under the crosshair, holding X the whole stretch between two anchors. | Completes #75: a metre makes room for a splitter, a stretch clears a line. What is left of a run stays as one or two runs. |
| 239 | Belts without their anchor | Removing a support or a machine leaves its belts where they are; putting it back connects them again. | As foundations, belts need nothing underneath once they stand (#59). The anchors of #60 and #226 are a rule for building a run, not for keeping it. |
| 240 | Gathering with a full inventory | A finished step's yields that do not fit drop into a ground pile at the player's feet instead of being lost, and gathering stops with `inventory.full`. | Changes the 2026-12-18 Task 3 entry. Built with the ground piles in Task 6. Gathering stops so that endless deposits cannot fill a world with piles. Assumed: starting with no room for one step stays refused. |
| 241 | Saved keys and new actions | A player's saved bindings stay when a new action's default key is already taken; the new action gets a free key. | Replaces the reset to the defaults (2026-12-18 Task 1 and Task 3 entries). Two actions saved on one key are still refused. The free key is the first of B, V, N, Z, H, J, K, L, U, I, O, P, Y, G and T that no action uses, by default or by choice; the last two stay free the longest for dropping and the chat (#113). |

- **Hardening from the Stage 1 review**, done before Task 5 as a commit of its own: a session may have 32 lobby requests waiting or running (_starting value_), and further ones are answered `rate.limited` at once; the proxy's upstream socket has ws's `maxPayload` at 64 KiB, so a longer frame closes both sides with 1009 by its announced length instead of being buffered first.
- **Traversal gear (open question 93)** stays open: the author plays with belts, ramps and foundations first and is asked again at the end of Stage 3, before Stage 4 puts the catalogue into code.

## 2026-12-28 — Stage 3 Task 5, part 1: supports, runs and drags

Stage 3 Task 5 in core and on the server, with #236–#239; the browser part follows.

### Done

- **Core**: runs (`grid/runs.ts`), support columns (`grid/supports.ts`) and the drag's plan (`grid/drag.ts`), one function for the ghost and the server as `placementVerdict` is; the entity kind `beltT1`; `Build{drag}` and `Build{remove}` with a `metre`; the codes `build.anchor`, `build.taken`, `build.steep`, `build.short` and `build.long`; run costs and refunds; limits for several pieces at once; vertical belts are placeable.
- **Server**: a drag is paid and placed in one step or refused; a metre is cut out of a run, or the whole stretch removed.
- **Frontend**: the texts of the new codes, belts and vertical belts.

### Checks

- **Gates**: core 52 suites, 1 519 tests; server 22 suites, 480 tests, and 46 integration tests; frontend 268 Automata tests and the build; lint and type-check in all three.
- The seeded property tests now drag and cut belts as well: items are conserved and the occupancy stays the one rebuilt from the entities.
- **Found by the walking test**: a belt's surface at exactly the 0.5 m step height (#216) stops a body, so bodies walk 1/256 m below it, on belts and on support heads.

### Confirmed by the author (2026-12-28)

All as written below.

- **A run's cells**: a run takes the cells strictly between its anchors' cells, so 1–15 m of belt for anchors up to 16 m apart; the support's top cell and the port's cell stay the building's own and cost no belt. A slope takes every cell its belt and the items on it pass through.
- **A run as an entity**: the kind `beltT1`, appended to `BUILDING_IDS`; its rotation is the direction of flow, its cell the lowest corner of the whole run, and its configuration `{ length, rise }`, with `{ from, to }` once it was cut, so a cut slope keeps its exact incline.
- **Connections are not stored**: a run connects to what its ends face, a port of the own team, a support's top cell or another run's end. So putting a support back connects it again (#239), and a missing metre closes with one drag from end to end. A cut end of a slope connects to nothing. Support and port side by side, without belt in between, do not connect.
- **Flow**: from the first click to the second, unless a port or a belt's end says otherwise (an input clicked first): then the belt flows the other way. Two outputs or two inputs are `build.anchor`. A support takes one run in and one out (`build.taken`).
- **Automatic supports**: evenly between the fixed points, at most 16 m apart, on the straight line from start to end; own supports whose top cell lies exactly on the line are used. Where the ground is in the belt's way they rise, as far as 1:2 allows; between two fixed anchors the drag is refused instead (`build.buried`). Above 8 m supports stack. All are wooden supports.
- **Limits of a drag**: 128 m in all (_starting value_), only its end within the build reach, since one may walk between the clicks (#236). A drag is one action of the 10 a second, and every piece counts towards the building limits.
- **Cutting**: the first part keeps the entity's id, the second is a new entity of the same builder and team; a cut is never refused for a limit, as no removal is. A refund that does not fit goes into a crate in the gap.
- **Vertical belts**: placed with `Build{place}` and a height of 1–16 m, on the ground, on buildings or on each other; they only lead up (in at the bottom, out at the top, catalogue section 12).
- **Nothing stands on a belt**; belts and supports are walked on.

## 2026-12-28 — Stage 3 Task 5, part 2: dragging, heights and cutting in the browser

The browser part of Stage 3 Task 5, with #236–#239; Task 5 is finished.

### Done

- **Build mode** (`build/BuildMode.ts`, `build/belts.ts`, `build/aim.ts`): a belt takes two clicks; between them the ghost shows the belt, its supports, its length and the whole cost, and the reason if it cannot be built. R flips the corner, the wheel sets heights, the right button gives up the start first and then stops building.
- **Removing**: a tap on X removes the metre of the belt under the crosshair, holding it the stretch; the hint under the crosshair says so.
- **Models**: belts with an arrow per metre, stepped slopes, cut belts, and port collars as placeholders on every building and its ghost.
- **Build menu**: the belt after the wooden support; belts and vertical belts priced per metre.
- The lab sheet's controls and a part on belts.

### Changed in part 1's plan of a drag

The first belt of the browser check, from an extractor on ground at 8.8 m to a furnace at 6.6 m, was refused as too steep, with supports of 7 m on nearly flat ground. A machine sinks to the grid level below the ground (#58), so its port may lie up to 0.5 m in the ground, and the plan raised supports until even the metre at the port was free. Now:

- Automatic supports are tall enough to bring the belt out of the ground, and between two of them it stays out.
- Next to a fixed anchor (a port, a support that stands, a clicked end) the belt may lie up to 0.5 m in the ground; the next support rises only as far as the ground in between needs.
- A free end on the ground starts at the lowest level that shows the belt (`clearLevel`), for the client's aim and for the plan.

### Checks

- **Gates**: core 53 suites, 1 525 tests; server 22 suites, 480 tests, and 46 integration tests; frontend 285 Automata tests and the build; backend 13 suites, 124 tests; lint and type-check in all four (7 lint warnings in frontend files this task does not touch).
- **New core test**: 400 seeded uneven grounds; more than 95 % of the belts can be built, none with a support over 4 m.
- **Browser check** (headless Chromium, software WebGPU, two users in one world): a belt of 31 m from a burner extractor over two automatic supports to a furnace for 31 copper sheets and 4 wood; a tap on X gave back 1 sheet and left two belts, holding X removed each rest; a new belt between the same two supports cost only its 11 sheets; the corner flipped with R; the wheel raised a belt's end, a support to 4 m and a vertical belt to 6 m, and left the hotbar alone; walked onto a belt on the ground and along it. Both users saw the same entities, without console errors.
- **Found by it**, besides the plan above: arrows floated up to 0.125 m above sloped belts; they lie on the steps now.
- **Not checked**: frame rates with many belts, as the software renderer says nothing about them (Task 11).

### Confirmed by the author (2026-12-28)

All as written below.

- **Aiming**: at a machine, a belt takes the item port nearest to the point aimed at; at a belt, its nearer end; at a support, its head; anywhere else a new support.
- **Wheel**: up raises, 1 m a notch; supports 1–8 m, vertical belts 1–16 m, a belt's free ends up to 16 m (_starting value_) above the lowest level. The height stays for the next piece of the same kind and starts at 1 m for another.
- **Holding X** counts from 0.4 s (_starting value_). The metre is the one under the crosshair when the key went down; freeing the mouse meanwhile removes nothing.
- **After a belt** the build mode keeps the belt chosen, for the next start.
- **Port colours**, as the blockouts have them: blue in, red fuel, orange out, green both; what goes in has a brow, what comes out a lip, so colour is not the only sign. The shared collar models (#218) replace them in Task 11.
- **Belts in the grass**: where a machine sinks into the ground, the belt's last metre at its port may be hidden, as #216 accepts for ports; foundations avoid it.

## 2026-12-28 — Stage 3 Task 6, part 1: containers, ground piles and saplings

Stage 3 Task 6 in core and on the server, with #240; the browser part follows.

### Done

- **Core**: rights and moves of containers (`rules/containers.ts`), where dropped items go (`rules/piles.ts`), growing and planting (`rules/saplings.ts`, `rules/planting.ts`); the entity kinds `groundPile` and `plantedTree`; `Container` with `open`, `close`, `take`, `put`, `takeAll` and `setAccess`, `Inventory{drop}`, `Build{plant}`, `Build{remove}` with `destroy`, and `ContainerView` (0x4E); a planted tree as a gathering target (`planted:<entityId>`); nine reason codes `container.*` and `plant.*`; the key action `drop` (G, #140).
- **Server**: `world/Containers.ts` (contents, who has which container open); drops, planting, growing and felling in `WorldRuntime`; a chest's contents move with its removal (#75); a gathering step's surplus drops into a pile (#240).
- **Frontend**: the texts of the new codes, piles, saplings and the key.

### Checks

- **Gates**: core 57 suites, 1 624 tests; server 23 suites, 520 tests, and 48 integration tests; frontend 285 Automata tests and the build; lint and type-check in all three.
- The seeded property tests now fill chests, drop, put, take, plant and remove, on the server with two teams: every item is accounted for after each step.

### Confirmed by the author (2026-12-28)

All as written below. Asked separately and kept: piles and saplings as entities, a new chest being the team's with only its owner undoing private, and saplings and planted trees counting towards the limits.

- **Everything is an entity**: ground piles, crates and planted saplings stay in `automata_entities` instead of `automata_world_objects`, where the plan and the spec had them (Task 4 left this to Task 6). They take cells, count towards the limits, reach the clients by region and are written with the batch, all of which entities already do.
- **Contents stay on the server**: an entity's configuration goes to everyone near it, so it holds only a chest's access setting and up to six kinds of item a pile shows (_starting value_). What is inside goes as `ContainerView` to those who have the container open, after every change, until they close it, walk out of reach (5 m) or lose the right.
- **A new chest is the team's.** Whoever of its team makes it private is its owner; only they change it back. The world owner may switch another team's chest between team and public, but not make it private, which would take it from the team.
- **Platform admins look into any container**, the team's and crates too, and take, put and change nothing (#31 names private ones).
- **After leaving the team** the owner of a private container takes from it but puts nothing in and cannot change its setting (#93: "to open and empty").
- **Removing someone's private container** (#32) needs a second request that names it (`destroy`); the first is answered `container.confirm` with the owner's display name. A plain member of the team cannot remove it. The chest's own cost still comes back.
- **Engine parts** (#141): a chest that holds some cannot be made public.
- **A pile lies on the ground** in the cell under the player's feet, at the ground's height, not the grid's, and nobody collides with it. A drop falls at most 3 m; a cell taken by a building, or a pile with no room, passes it on to the nearest free cell within 3 m where a player can stand. If there is none, nothing is dropped (`container.noRoom`).
- **Taking from piles and crates** with E takes what fits; X does the same, for the world owner too (#24), so nobody destroys items by removing a pile.
- **Limits**: a pile counts for the player who started it, their team and the world; adding to a pile never counts. A sapling counts as a building too, also once it is a tree.
- **#240 in detail**: what fits goes into the inventory, the rest into the pile, and the step counts for the tree or formation. Where no pile may start (no room, or the building limit), the step is lost and gathering stops with that reason.
- **Saplings**: planted within 5 m, on ground above water that varies by at most 1 m, never on foundations or ramps; a sapling takes the 1 × 1 × 4 m of its trunk from the start, so it can always grow. One walks through it until it is a tree; it waits with growing while someone stands in it. Loose stones and branches under it are collected, as under buildings.
- **A sapling is dug up** with X and comes back as an item; a grown tree is felled with the axe (`plant.grown`), by its team and the world owner. It yields what a generated tree does, its second sapling by its entity id.
- **Crates** stay in the removed building's lowest corner cell, also under an extractor.
- **Actions**: every container request but closing, and dropping, count towards the 10 a second (#52).

## 2026-12-28 — Stage 3 Task 6, part 2: containers, dropping and planting in the browser

The browser part of Stage 3 Task 6; Task 6 is finished.

### Done

- **Container window** (`ui/ContainerWindow.tsx`, `world/container.ts`): the container's slots beside the inventory's, stacks moving both ways, "Take all", and the access setting for those who may change it. The slots and their moves are shared with the inventory window (`ui/ItemSlot.tsx`, `ui/InventorySlots.tsx`, `ui/useSlotMoves.ts`).
- **Dropping** (#140): G for the stack in hand, and dragging a stack out of the inventory or container window.
- **Planting** (`input/planting.ts`, `ui/PlantHint.tsx`): with a sapling in hand, the hint under the crosshair says whether the ground takes it, by the verdict the server runs.
- **Removing someone's private container** asks first and names its owner (#32).
- **Models**: a ground pile is a small cube per kind of item it shows, a sapling the tree's placeholder at 15 % of its size.
- The lab sheet's controls and a part on chests, piles and saplings.

### Checks

- **Gates**: core 57 suites, 1 624 tests; server 23 suites, 520 tests, and 48 integration tests; frontend 314 Automata tests and the build; backend 13 suites, 124 tests; lint and type-check in all four (7 lint warnings in frontend files this task does not touch).
- **Browser check** (headless Chromium, software WebGPU; the world's owner, a second player and a platform admin, each in their own team): the admin dropped five stacks with G into one pile, its engine parts were refused, and the owner took the pile with E. The owner filled a chest by dragging, half a stack with Shift, and made it public; the second player opened it, took a stack with a double-click and put half back, and the owner's window showed each change. Made private, it closed in the second player's window and refused them; the admin could look, with the owner's name, and take nothing. The second player's own private chest refused the world owner, whose X asked first, kept the chest on Cancel, and on Confirm gave back its 8 wood and destroyed its contents. Mining a rock with room for two stones left the third in a pile and stopped (#240); E on that pile with a full inventory opened its window.
- **Saplings**, in the same check: one was planted with the right button, and the second player could walk through it but not dig it up. It grew while nobody was in the world. Its trunk then blocked the second player, X answered that it has to be felled, and the axe gave the owner 6 wood, 2 saplings and 1 resin after 6 s. A second one, watched by both players, became a tree 10 minutes after planting, with the hint under the crosshair changing along.
- No console errors in any of the three browsers.
- **Changed after the browser check**, with a test: a chest that refuses late no longer closes another one opened meanwhile.
- **Not checked**: frame rates with many piles (Task 11), and a platform admin in a team's chest or a crate, which server tests cover.

### Confirmed by the author (2026-12-28)

All as written below. Asked separately and kept: E takes everything that fits.

- **E on a pile or crate** takes everything that fits at once; the window opens only when something stays.
- **Closing**: the inventory key, E, Esc or a click outside closes the window. It also closes when the container is emptied away, removed or no longer the player's to open, and the game goes on.
- **Moving**: a double-click moves a stack to the other side, wherever it fits. Stacks do not move from slot to slot inside a container, nor from it straight onto the ground.
- **Dropping by clicking**: with a stack picked, a click outside the window drops it, as dragging does; Shift drops half.
- **G drops the whole stack** in hand, also in the build mode.
- **The right mouse button plants** a sapling in hand; in the build mode it still stops building.
- **Hints**: a chest shows whether it is private or public to those who may try it; to other teams a private or team chest is just "Another team's".

## 2026-12-28 — Stage 3 Task 7, part 1: teams in core and on the server

Stage 3 Task 7 in core and on the server; the browser part follows.

### Decided (by the author)

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 242 | How a shared team starts | From a solo team: its player invites someone, and when the first player accepts, the solo team becomes the shared team, with its buildings, unlocks and name. The inviter gets a new, empty solo team for later. | No "create team" step; the plan's `Team{create}` is gone. If the inviter leaves, what they built before stays with the team as well (#86); if the team is disbanded, they get back what they built (#37). |
| 243 | Inviting a player of another shared team | They leave their team first; until then the invitation is refused. | Each dialog explains one change. A player accepts from their solo team only, and joining ends their other invitations. |
| 244 | Answering an invitation while playing | A banner names the team, who invited and the time left; Esc frees the mouse, and the banner then has Accept and Decline. Accept first says what stays behind (#68). | No new key. |
| 245 | Removing what a banned player built (#82) | Everything they built for their solo team, chests with their contents, belts, saplings and ground piles included, but not a chest that another player keeps private. | Such a chest can end up there when a team is disbanded and its buildings return to their builders. |

### Done

- **Core**: what joining, leaving, removal and disbanding change (`rules/teamChanges.ts`), with the previews for the dialogs; what each role may do (`rules/teams.ts`); `Team` (0x39) with `rename`, `invite`, `accept`, `decline`, `leave`, `remove` and `setRole`; `TeamView` (0x3D); the lobby request `RemoveBuildings` (0x27); 13 reason codes `team.*`.
- **Server**: `world/Teams.ts` keeps solo and shared teams, `world/TeamInvites.ts` the open invitations; `WorldRuntime` answers the requests, moves a disbanded team's buildings and applies bans and removals; the lobby writes both into the world's metadata.
- **Frontend**: the texts of the new codes.

### Checks

- **Gates**: core 59 suites, 1 701 tests; server 24 suites, 569 tests, and 51 integration tests; lint and type-check in both; the frontend's type-check.
- An integration test with MongoDB takes a shared team, its name and its buildings through a reload, and what disbanding it moved through another.
- Disbanding a team with 6 084 buildings takes 54 ms once, about one tick; the preview for its leave dialog 2 ms.

### Confirmed by the author (2026-12-28)

All as written below. The last two, asking first and the action limit, are implementation details that were not asked.

- **A solo team is for life**: every player keeps theirs while they are in a shared team, which counts meanwhile. A shared team stays one when its other members leave; its owner returns to their solo team by leaving it, which disbands it.
- **Rights**: only the team's owner renames it and appoints admins; the owner and admins invite. Ownership changes only when the owner leaves (#33).
- **Invitations** are kept in memory, one per team and player; inviting again renews it. One ends early when either player leaves the world, when its sender may no longer invite, or when the invited player joins a team. A declined one just disappears from the team's list.
- **Disbanding**: buildings of members who left before go to their solo teams too. A chest keeps its contents and its access setting; a private one goes to its builder's solo team and stays its owner's to open and empty. The refund of a second engine link (#86) goes into its builder's inventory if they are in the world, else into a crate of theirs at the spot.
- **Completed phases with a gap**: a player can bring home a phase whose predecessors their solo team has not completed (#81). It is kept, and counts for the tier once those are complete.
- **Bans and removals** are part of the world's metadata, so they also work in a world nobody is in: its worker applies them when it next loads. A ban takes players out of teams they joined before it, not after (platform admins may enter despite one, #184).
- **Member names**: a team's record keeps each member's display name from their last visit, so the others see who is away; clients get a number per member, never the user id (#108).
- **Not told**: a member who is away when they are removed or the team is disbanded finds themselves in their solo team, without a message.
- **Team size**: at most 256 members, so that `TeamView` fits one frame; below that only the world's maximum players counts (#139).
- **Asking first**: accepting and leaving are answered `team.confirm` with what stays behind, counted by the server, until the request confirms it, as removing someone's private container is.
- **Actions**: every team request counts towards the 10 a second (#52).

## 2026-12-28 — Stage 3 Task 7, part 2: teams in the browser

The browser part of Stage 3 Task 7; Task 7 is finished.

### Done

- **Team dialog** (`ui/TeamDialog.tsx`, `world/team.ts`), from **Team** in the world menu: members with their roles and who is away, renaming, appointing admins, removing, inviting players who are in the world, and leaving. The leave dialog lists what stays behind (#68) and asks an owner for a successor (#33).
- **Invitation** (`ui/TeamInvite.tsx`, #244): the banner with team, sender and time left, answered after Esc; Accept lists what stays behind before the player joins. The team's news shows in the same place.
- **The own team changes during a stay**: hints, the workbench, the container window and belts follow the team the server last sent, not Welcome's.
- **Members dialog**: after a ban it offers to remove what the player built for their solo team (#82, #245); later the banned player's entry does.
- The lab sheet has a section on teams.

### Checks

- **Gates**: core 59 suites, 1 701 tests; server 24 suites, 569 tests, and 51 integration tests; frontend 44 files, 342 tests, and the build; backend 13 suites, 124 tests; lint and type-check in all four (7 lint warnings in frontend files this task does not touch).
- **Browser check** (headless Chromium, software WebGPU; the world's owner, who is a platform admin, and two players): Bob invited Carol from his solo team. Her banner asked for Esc, then had the buttons, and the join dialog named her one building that stays. As a member she opened Bob's chest with E, while her own solo chest answered "This belongs to another team."; Bob could remove what she had built. She left: her support stayed with the team and was closed to her, her solo chest was open to her again. She joined again, became an admin and, when Bob left and chose her, the owner.
- Bob's private chest in the team he had left still opened with E, to take from only (#93). When Carol left without an admin, the dialog counted 2 buildings for her and 3 for others, and both browsers showed each building with its builder's solo team.
- An invitation to a member of another team was refused (#243), a removed player was told so, and a declined invitation disappeared on both sides. The ban took Carol out of the world, and the removal took her two buildings but not the chest Bob keeps private in her solo team.
- After a restart of the world server the shared team, its members and the buildings were as before.
- No errors in the browsers' consoles.
- **Changed after the browser check**: the titles of the join and leave dialogs say "the team", since a team is often named after its player.
- **Not checked in the browser**: an invitation running out and a ban in a world nobody is in, which server tests cover, and the news to a member who takes over from an owner who chose nobody.

### Confirmed by the author (2026-12-28)

- **No key** for the team dialog; it opens from the world menu.
- **The banner** shows the three newest invitations; older ones follow once those are answered.
- **News** (who joined or left, a new owner, a removal, a disbanded team) shows for 8 s, also while playing.
- **A leaving owner** finds "A random admin" preselected.
- **Another team's private chest** says "Another team's · E: open, if it is yours", since clients are not told whose it is.
- **After a ban** the removal is offered at once and stays in the member list until it is done; then the list says "Buildings removed".

## 2026-12-28 — Stage 3 Task 8, part 1: health and death in core and on the server

Stage 3 Task 8 in core and on the server; the browser part follows.

### Decided (by the author)

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 246 | Coming back after death | By itself, 5 s after dying (#146): the player then stands at the spawn and plays on, with the mouse still captured. | The plan's `Player{respawn}` is gone for now; a request comes with the choice of a teleport beacon (tier 3, #105). |
| 247 | Using a healing item | One press of the right mouse button starts it, and after 1 s it heals (#144). The player can keep walking. Another item in hand, or death, stops it without using it up; at full health it is refused. | The request is answered once the second is over, as ReturnToSpawn is. |
| 248 | Who empties a death crate | Its team and the world's owner, as with dismantle crates (#24, #89), and the player who died, whatever team they are in by then. | The crate stays on their map after they changed teams, as they keep a private chest in a former team (#93). |
| 249 | Water that breaks a fall | From 0.5 m deep, where wading starts (#143). | The movement check reports no fall there; a puddle counts as ground. |

### Done

- **Core**: `rules/health.ts` (falls, hazard zones, suits, regeneration, healing), `rules/death.ts` (what goes into the crate, and where it stands), the new building kind `deathCrate`, and `physics/spots.ts` (where a body fits near a point). `Player` (0x3B) with `useItem`, `Health` (0x4F), the player's death crates in `MapMarkers`, and five reason codes.
- **Server**: `WorldRuntime` keeps each player's health: falls from the movement check, hazard zones, regeneration and healing with the tick, then death, the crate or everything kept by the world's setting, and the way back. The setting can change while the world runs (#149).
- **Frontend**: the texts of the new codes and the crate's name.

### Checks

- **Gates**: core 62 suites, 1 784 tests; server 25 suites, 594 tests, and 52 integration tests; lint and type-check in both; the frontend's type-check.
- An integration test with MongoDB kills a player with a fall, reloads the world while they are dead, and finds them at the spawn with full health and their items in the crate.

### Confirmed by the author (2026-12-28)

- **Coming back**: with full health. Who leaves the world while dead is at the spawn with full health on their next visit.
- **The spawn** can be built on: whoever comes back, returns or enters there stands beside or on top of what is in the way, up to 5 m from it.
- **The height of a fall** counts from its highest point, so a jump off an edge adds up to 1.25 m. Who leaves the world in the middle of a fall starts it again from there on the next visit.
- **The death crate** stands at the player's feet, or in the next free cell up to 3 m away; for a death in the air it drops up to 64 m. Bodies pass through it, so it traps nobody. It counts towards the player's building limit but is never refused for it. Where no crate can stand, the player keeps everything.
- **On the map** only the player who died sees their crates, the newest 32.
- **While dead** a player is invisible to others, nobody is blocked by them, and all they can do is change map markers and their team.
- **Platform admins** take no damage from hazard zones while they fly; a fall counts from where they stop flying.

## 2026-12-28 — Stage 3 Task 8, part 2: health and death in the browser

The browser part of Stage 3 Task 8; Task 8 is finished.

### Done

- **HUD**: the health bar above the hotbar (`ui/HealthBar.tsx`, `world/health.ts`), the warning in a hazard zone (`ui/HazardWarning.tsx`), and with a salve in hand how to use it and the bar while it works (`ui/HealHint.tsx`, `input/healing.ts`; right mouse button, #247).
- **Death screen** (`ui/DeathScreen.tsx`): what killed the player, what became of their items, and the countdown to the spawn (#246). Meanwhile they look around, but nothing else works; windows and the build mode close.
- **Death crates**: a model of their own, "Your death crate" under the crosshair for the player who died, in whatever team they are (#248), and a mark on the map, the minimap and in the list beside the map.
- **Sounds**: `HealthState.onCue` gives the cues for the hurt and heal sounds (#147); nothing plays them until the sounds exist.
- The lab sheet has a section on health.

### Checks

- **Gates**: core 62 suites, 1 788 tests; server 25 suites, 594 tests, and 52 integration tests; frontend 47 files, 364 tests, and the build; backend 13 suites, 124 tests; lint and type-check in all four (7 lint warnings in frontend files this task does not touch).
- **Browser check** (headless Chromium, software WebGPU; the world's owner, who is a platform admin, and a player): Ada stepped off stairs 9.9 m up and had 52 HP left; a salve brought her to 92, and a second one stopped, unused, when she took her axe in hand. From 20 m up she died: the screen counted down, W, Tab, Q and 3 did nothing, and the owner no longer saw her. After 5.0 s she was at the spawn with full health, her hotbar and a captured mouse. She walked to the crate marked on her map and took her three stacks back with E; crate and mark were gone.
- The owner flew into a cold cave at y −99 unharmed. On foot they lost 5 HP a second and saw the warning, also above the inventory; the cold suit said that it needs tier 5. They died there, and the crate stayed in the cave, 1.1 km away, marked on their map.
- With *keep everything* set in the world settings, Ada died again and kept all her items. She left the world while dead and entered at the spawn with full health.
- No errors in the browsers' consoles. Looking up a hazard zone takes 0.2 µs per player and tick.
- **Changed after the browser check**: three texts, for the fall, for a suit of a locked tier and for one that protects.
- **Not checked in the browser**: a suit that protects (tier 4 cannot be reached yet), falling into water, and a teammate or a former member emptying the crate; core and server tests cover them.

### Found in the browser check

- **A jump after standing still was often pulled back**, since Stage 2 Task 6: the movement check counted the pause as time in the air. Of a pause on the ground, at most 0.1 s counts now (own commit, as the author chose).

### Confirmed by the author (2026-12-28)

- **The health bar** has a heart and the number, and turns red at 30 HP.
- **The hazard warning** sits at the top centre, with a flame or a snowflake, and stays visible over open windows.
- **The hint for the salve** shows while health is missing, below that of what the player aims at, but not in the build mode.
- **On the map** a death crate is a crossed orange square, where markers are round dots.
- **The hurt sound** is cued at most once a second in a hazard zone.
- **A window open at death** closes, but the browser keeps the mouse free; one click plays on.

## 2026-12-29 — Stage 3 Task 9, part 1: chat, pings and going to a player in core and on the server

Stage 3 Task 9 in core and on the server; the browser part follows.

### Decided (by the author)

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 250 | What a mute covers, and how long (#107) | World chat, team chat and pings; the player still reads everything. It lasts until a world admin, the owner or a platform admin lifts it, and is stored with the world like a ban. | Mute and Unmute are requests to the lobby with the ranks of kick and ban (#185), in the members dialog, and also work while the player is away. |
| 251 | Who reads the last 100 messages (#107) | Everyone their own channels: whoever enters sees the world chat and their own team's messages among the last 100. | Moderators read the world chat like everyone else; another team's chat stays private, also from the world's owner, world admins and platform admins. |
| 252 | Setting a ping (#107) | While playing, V pings the spot under the crosshair, up to the view distance; on the map, the form that a click opens gets a Ping button beside Add marker. | V is a key action like the others and can be changed. The team sees a ping for 10 s in the world, on the map and on the minimap, with the sender's name and the distance. |
| 253 | The chat window (#113) | One list at the bottom left for both channels, told apart by colour and a [Team] or [World] in front. Tab switches the channel of the line being typed; it starts with the team in a shared team and with the world otherwise, then stays at the last choice. Enter sends and goes back to the game, Esc closes without sending. | While playing, new messages show for 10 s and then fade. |

### Done

- **Core**: `world/chat.ts` (what counts as a message); `Chat` (0x3A) with `say` and `ping`, `ChatMessage` (0x3E), `Ping` (0x51), `Player{goTo}`, the lobby requests `Mute` (0x28) and `Unmute` (0x29), the world setting `worldChat`, and four reason codes. `physics/spots.ts` finds the spot beside a player.
- **Server**: `world/Chat.ts` keeps the last 100 messages, the mutes, the owner's switch and the rates; `WorldRuntime` delivers messages and pings and puts platform admins beside a player; the lobby writes mutes and the switch into the world's metadata, and the running world applies them at once.
- **Frontend**: the texts of the new codes.
- 0x3F is the last free tag for in-world control messages. `Ping` is therefore a binary message, although pings are rare.

### Checks

- **Gates**: core 65 suites, 1 876 tests; server 26 suites, 623 tests, and 53 integration tests; lint and type-check in both; the frontend's type-check.
- A server test puts a platform admin beside a player on a cave floor of the test world; the moves after it are accepted.

### Confirmed by the author (2026-12-29)

- **A message** is one line of at most 200 code points. Line breaks become spaces; control characters, and those that turn the writing direction around, are removed.
- **The last 100** count both channels together, so a busy team pushes out older world messages. A message belongs to the team its sender was in; whoever joins a team reads its earlier messages the next time they enter the world.
- **World chat off** holds for everyone, the owner too. Whoever enters meanwhile does not get the earlier world messages either.
- **A mute** goes by user, so it stays when a player quits the world and joins again. Nobody lifts their own. The player is not told; they learn it when they write or ping.
- **Dead players** write and ping too.
- **A ping** reaches the team's players wherever they are in the world.
- **Going to a player** ends on the nearest free spot 1 to 3 m from them, in the same room or cave, or in their own place where nothing beside them is free, since players do not collide. It is refused while they are high in the air. A flying platform admin keeps flying. The player is not told.
- **Rates**: messages and pings have their own (2026-12-10 refinement entry) and do not count towards the 10 actions a second; going to a player does.

## 2026-12-29 — Stage 3 Task 9, part 2: chat, pings and going to a player in the browser

The browser part of Stage 3 Task 9; Task 9 is finished.

### Done

- **Chat** (`ui/ChatPanel.tsx`, `world/chat.ts`, #253): T opens it and frees the mouse; Enter and Esc take the mouse again. The HUD stays, the world menu hides. A refused line stays, with the reason below it.
- **Pings** (`input/pinging.ts`, `world/pings.ts`, `render/labels.ts`, #252): V, a Ping button in the map's form, a label in the world, and a ring on the map and the minimap.
- **Players** (`ui/PlayersDialog.tsx`): a button in the world menu that shows who is in the world; platform admins go to a player from there (#228).
- **Moderation**: Mute and Unmute in the members dialog with a "Muted" mark, and the world chat among the owner's world settings.
- **Keys**: T and V are key actions like the others and can be changed.
- The lab sheet has a section on chat and pings.

### Checks

- **Gates**: core 65 suites, 1 877 tests; server 26 suites, 623 tests, and 53 integration tests; frontend 54 files, 397 tests, and the build; backend 13 suites, 124 tests; lint and type-check in all four (7 lint warnings in frontend files this task does not touch).
- **Open: one server test run failed.** In the first run of the gates, with all four workspaces at once, the server's unit tests ended with an error. The output was cut off, so which test failed is unknown. Nine runs after it passed, eight of them under similar load. If it comes back, keep the whole output.
- **Browser check** (headless Chromium, software WebGPU; the world's owner Ada, Bob in her team, and a platform admin outside it): a line to the world reached all three, a line to the team only Ada and Bob. Tab switched the channel, Esc sent nothing, W typed a letter and did not walk, and lines were gone 11.5 s later. `<b>` in a message stayed text.
- Ada pinged a spot 45 m away with V. Bob saw it in the world and on the minimap with her name, the platform admin did not, and it was gone after 10 s. Bob pinged a spot 318 m away on the map; it lay on the ground there.
- Ada muted Bob: both channels and V were refused with the reason, he still read, and it held after he left and entered again. After Unmute he wrote again. With the world chat off neither of them could write to the world, but Bob could to the team.
- The platform admin went to Bob in a cave 39 m below the ground and stood 1 m beside him; that was the only correction, also after walking on. A ping in the cave stayed in it. Ada, the world's owner, had no Go to, and the server refused her request.
- Finding the spot for a ping took 4 ms on the ground and 6 ms into the sky, once per press.
- No errors in the browsers' consoles.
- **Changed after the check of the chat and the pings**: the channels' colours, the chat's width beside the hotbar, and the arrow below a ping's label; the later screenshots show them.
- **Not checked in the browser**: writing and pinging while dead, going to a flying player or while flying, muting a player who is away, changed keys for T and V, and the chat above a minimap at the bottom left or in a narrow window. Core and server tests cover writing while dead, going there while flying, the refusal without room, and the mute that outlasts leaving; the layout has no test.

### Confirmed by the author (2026-12-29)

- **One ping per player**: a new one replaces it.
- **The label in the world** shows through hills and walls. A ping outside the view, or more than 256 m beyond the view distance, shows only on the map and the minimap.
- **V** hits rock, trees, buildings and the water surface; aimed at the sky it does nothing.
- **Players** is open to everyone; only platform admins see Go to.
- **Mute** works at once, without asking first, since it can be lifted the same way.
- **A refused message** stays in the line, so it can be sent again.

## 2026-12-29 — Stage 3 Task 10, part 1: slim pieces and held items in core and on the server

The rules and the protocol behind Stage 3 Task 10; the browser part follows. The plan had this task in the browser only; #254 and #256 need core and the server.

### Decided (by the author)

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 254 | What slim pieces block | Railings, roofs and lanterns block players and catch the crosshair only where one sees them; they still occupy their full cells. Every other piece keeps its full box (#104). | `shapeBoxes` in core gives their boxes to the prediction, the server's movement check and the reach alike. The physics stay our own; whether an engine is worth it is open question 107. |
| 255 | Where a railing stands | On the front edge of its 4 × 1 m strip; R turns it to the side wanted. | On a foundation it is flush with the edge, and the metre behind it stays free to walk on. |
| 256 | Held items (#225) | Others see what a player has in hand, not only the player. | `PlayerStates` carries the item in one byte per player. Decided now, while protocol 3 is open until the end of Stage 3. |
| 257 | What a slot shows (#112) | The icon and the count; the name shows on hover, and above the hotbar for the item in hand. The crafting list and the build menu show the icon beside the name. | Screen readers still get every name. |
| 258 | Lanterns and railings on natural ground (#58) | They stand on the ground's height, as ground piles and saplings do, instead of sinking to the next whole metre; they occupy the same cells. | Built right after Task 10. |
| 259 | Building in caves | Comes with Stage 5, when extractors have to stand on the cave deposits of tier 3 and up. | Until then players use lanterns above ground only; noted in the Stage 5 plan. |

### Open question

107. **A physics engine.** Would an engine such as Jolt be worth it for things that move by themselves: tumbling crates, falling trees, vehicles? v1 has none; only players move, in our own integer physics (about 1 100 lines in `automata/core/src/physics`), which the browser and the server share. An engine would be a WebAssembly dependency on both sides (spec section 24 has none), would need the streamed terrain as collision shapes, and the movement tuned in Stage 2 would have to be redone and tested again. Moving things only for show could also live in the browser alone. Asked again at the end of Stage 3, together with traversal gear (open question 93). *(Answered by #261, #262 and #264: v1 gets one, for players and things.)*

### Done

- **Core**: `shapeBoxes` for railings, lanterns and roofs; `held` in `PlayerState`, one byte, 0 for an empty hand, else the item's index in `ITEM_IDS` plus 1.
- **Server**: each player's `PlayerStates` entry has the item in the selected slot.
- **Frontend**: the presence keeps the item with the latest state.

### Found on the way

- **Players could get trapped beside an edge.** A body lands only on what lies under its middle. One that came down just beside an edge had its side inside the block, where the prediction and the server refused every move, so only Return to spawn helped. In a simulation 97 of 6 400 jumps ended like that at a foundation, and 463 at a slim railing. Fixed in its own commit before this one: the body is moved out sideways, or stands on the edge over a gap narrower than itself. No jump ends like that now, and the server refuses none of the moves.

### Checks

- **Gates**: core 65 suites, 1 887 tests; server 26 suites, 624 tests, and 53 integration tests; lint and type-check in both; the frontend's type-check and tests.

### Confirmed by the author (2026-12-29)

- **The roof** is a flat deck on beams along its four edges. Its top is level with its cells, so what stands on it does not float; the room below gains 0.75 m.
- **The railing** is 1 m high and 0.25 m thick, the lantern's post 0.375 m wide. Movement samples a body at points up to 0.21 m apart, so nothing upright may be thinner than 0.25 m.
- **Beside an edge** a player is moved out by at most 0.3 m, the body's radius.

## 2026-12-29 — Stage 3 Task 10, part 2: models, icons, avatar and cosmetic pieces in the browser

The browser part of Stage 3 Task 10; Task 10 is finished but for #258.

### Done

- **GLB files** (`render/gltf/glb.ts`, `palette.ts`, #174, #221, #222): a reader for static meshes with their nodes' transforms, named moving parts with axis and pivot, palette UVs or vertex colours. The palette's colours go into the vertices when a model is loaded, so the shaders need no texture; tinted and glowing rows become a surface per vertex. `render/models.ts` loads every file of `frontend/src/automata/assets/` once, before a world is drawn.
- **Placeholders** (`buildingPlaceholders.ts`, `itemPlaceholders.ts`, `avatar.ts`, #111): a shape of its own for every tier 0–1 building, all 28 items, the four held tools and the avatar in four poses. The shared collars (`collars.ts`, #218) sit inside the port's cell.
- **Icons** (`render/icons.ts`, #224): drawn in software from the models, 128 × 128, one camera and light, each once when it is first shown. They are in the hotbar, the inventory, the container window, the crafting list and the build menu (#257).
- **Layers**: `ModelBatch.ts` draws entities and players with the objects' shader; `HeldLayer.ts` draws the item in the player's own hand over the world.
- **Light** (`render/lights.ts`, `frame.wgsl`, #136): lanterns light terrain, objects, entities, players and water. Entities and players in caves are dark like the rock (`render/underground.ts`); before, they were lit as if outside.
- **Tests**: the reader against a small GLB exported from Blender 5.3; the asset test of #51 (a model within its measures and budget and an icon of its own for every item and building of tiers 0–1, and only known names in the assets folder); lights, avatars, hand and icons in the interface.
- The asset brief names the files the game loads, and the lab sheet says what others see in a player's hand.

### Checks

- **Gates**: frontend 59 files, 477 tests, lint (7 warnings in files this task does not touch), type-check and the build; backend 13 suites, 124 tests, lint and type-check, for the lab sheet.
- **Browser check** (headless Chromium, software WebGPU; a platform admin and a second user): every tier 0–1 building with its collars, by day and at night; ghosts of a railing and a roof; a belt from a chest to a support; a pile of six kinds of item; the icons in both themes. All 45 icons together took 0.25 s to draw.
- Both players saw each other with what they held, standing and crouched. The axe swung while felling a tree.
- A lantern lit a cave 91 m below the ground, with a chest and a player beside it. The platform admin placed it with the development command, as players cannot build there yet (#259).
- The second player was stopped by the railing on a foundation and jumped over it four times without getting caught; there were no corrections.
- The Blender file in place of the workbench appeared with its palette colours and its glowing part. A cut-off file only logged a warning, and the chest kept its placeholder. Both files are removed again.
- No errors in the browsers' consoles.
- **Changed after a look at it**: the hand is further away and less bright, lantern light spreads wider on the ground, the wall's courses have two shades, and the arrows on splitters and mergers face up.
- **Not checked**: frame rates on a GPU, with 32 lanterns or many models (Task 11); a moving part turning, since machines stay inert until Stage 4; an icon from a PNG file.

### Confirmed by the author (2026-12-29)

- **Collision** stays the full box for every piece but railings, roofs and lanterns, also for open ones such as the wooden support and the workbench.
- **The ghost** is the real model in green or red. A ground pile shows the models of up to six kinds of item.
- **Lanterns** light 14 m around them, always and without power. The nearest 32 give light; farther ones fade out and only glow. There are no shadows, so light passes through walls.
- **By day** lanterns and the player's own light are dimmed to a fifth; the player's light used to bleach everything near in daylight.
- **In hand** shows whatever is in the selected slot, in the own view and on the avatar: axe, pickaxe, scanner and salve with models of their own, everything else as a smaller version of the item. The own hand is hidden in the build mode. The tool swings while gathering, in the own view only.
- **Avatars** wear a work suit and a helmet in the player's colour and have no walking animation.
- **Files**: until the team's PNGs exist, the browser draws the icons from the models. A GLB file replaces its placeholder by its name; one that cannot be read logs a warning and keeps the placeholder. Belts and pieces of adjustable height keep theirs until their parts are loaded one by one (#226).

## 2026-12-29 — Lanterns and railings stand on natural ground (#258)

### Done

- **Core**: the placement verdict tells how far above its cell a lantern or railing stands (`rise`, in 1/256 m, as piles and saplings have it), and `entityOrigin` applies it, so collision, crosshair, reach, drawing and light all follow. On uneven ground it is the middle between the lowest and the highest corner, as for a sapling.
- **Server**: keeps it in the entity's configuration, so it is stored and sent as before; no change to the protocol or the database.
- **Browser**: the ghost shows the height the server will use.

### Details

- On top of buildings they stand on the grid as before.
- If something is already built right above, they stay in their cells instead of reaching into it. Something built there later may overlap them, since they occupy only the cells they would have sunk to.
- Nothing stands on a raised one, as its top is off the grid.
- A player standing on the ground in its way is respected up to its raised top (#104).
- Lanterns and railings placed before this change stay where they are.

### Checks

- **Gates**: core 65 suites, 1 895 tests; server 26 suites, 625 tests, and 53 integration tests; frontend 59 files, 478 tests, and the build; backend 124 tests, for the lab sheet; lint and type-check everywhere.
- **Browser check** (as in Task 10): on a slope a lantern and a railing were placed in the build mode 1.07 m and 1.16 m above their cells, both standing on the grass where the ghost had shown them. The railing stopped a walking player at its front edge without a correction, and X removed it from close up.

## 2026-12-29 — Stage 3 Task 11: verification

All gates pass in the four workspaces. A new integration test restarts the real world server on MongoDB, and the manual check passed every item of the plan with two players in different teams and a platform admin, in headless Chromium (WebGPU on SwiftShader) against an own stack on ports 3100–3103. Stage 3 is finished. The author then answered what the plan left for its end: the build keys, traversal gear (open question 93) and a physics engine (open question 107).

### Checks

- **Gates**: core 65 suites, 1 895 tests; server 26 suites, 625 tests, and 55 integration tests; frontend 59 files, 478 tests, and the build; backend 13 suites, 124 tests; lint and type-check everywhere. With all four workspaces running at once, four frontend tests hit their 5 s limit; on their own all 478 passed, twice.
- **Restart test** (`automata/server/test/integration/restart.test.ts`): starts `src/main.ts` as its own process with MongoDB; two players in their own teams act through the protocol only. One falls and is hurt, picks up a stone, places a chest and a foundation, drags a belt, plants a sapling, fills the chest, makes it private and drops a pile; the other dies and leaves a death crate. After SIGTERM and a new start, entities, harvested objects, inventories, poses, health, crates, access and contents are the same, the cells are taken, the stone stays gone and entity ids go on. A second test kills the server with SIGKILL: everything older than the batch (2 s) is there. Breaking the flush on unload or the writing of harvested objects makes the tests fail.
- **Manual check**, Ada and Ben as students and the teacher as platform admin and owner of the world:
  - Ada and Ben picked up stones and branches, crafted a stone axe and a stone pickaxe, felled seven trees each, and placed a workbench and a chest each, 3 m apart;
  - neither could open or remove the other's chest or workbench, by key or by direct requests (`protected`);
  - Ben made his chest public and Ada took his wood out of it, still unable to remove it; Ada dropped a pile and Ben took it;
  - Ada fell 18 m and died, kept her hotbar, and got the rest back from the death crate her map showed;
  - two saplings planted by hand were trees after 10 minutes, for both players;
  - Ben joined Ada's team: his four things stayed with his solo team, his items with him (#86); he could open Ada's chest and his own private one, Ada could not open his (#28);
  - during a restart both players read that the game server was not available, and reconnected to the main menu by themselves; everything was in place, but for a few more explored cells, which the server reveals on every move (Stage 2 Task 8);
  - without `AUTOMATA_DEV_COMMANDS` the platform admin's menu has no Give items and the development requests answer `permission.denied`; a platform admin can look into a private chest but not take from it (#31).
- No console errors in any tab.

**Numbers:**

| Measure | Value |
|---|---|
| Game socket per client, world with 1 000 buildings, two players standing | in 0.26 KiB/s (10 presence frames/s), out 0; the same as in an empty world |
| The same while both move | in 0.26 KiB/s of presence, out 0.31 KiB/s (15 moves/s); another 0.21 KiB/s of corrections, as the scripted path ran into buildings |
| The same while a third player places and removes 5 buildings a second | in 0.55 KiB/s |
| Subscribing to all 137 regions within 384 m, 1 000 buildings | 27 KiB, complete after 4–6 ms on the same machine |
| Snapshot of the densest region (321 buildings), server | 0.27 ms (p95 0.41 ms), 8.2 KiB |
| Snapshot of one region with 1 000 buildings | server 0.84 ms (p95 1.13 ms), client decoding and adding 1.65 ms (p95 4.0 ms), 25.6 KiB in one part |
| Loading 1 000 buildings with the world | 13 ms |
| Main thread per frame in the browser, no buildings / 1 000 in view | 1.9 / 1.8 ms |
| fps with 1 000 buildings in view on a GPU | not measured, Stage 6 (#266) |

The software renderer's fps say nothing about a GPU, but they show where the work lies: 9.1 fps without buildings, 8.3 with 940 of them, 2.6 once 60 lanterns shine as well, since every pixel adds up the 32 nearest lanterns (`shaders/frame.wgsl`).

For Stage 6: this places 500 foundations with a building on each, 71 of them lanterns, in front of a platform admin on a server with `AUTOMATA_DEV_COMMANDS=1` (browser console, development build); `automataDebug.stats.fps` then has the number, by day and at night (`automataDebug.setDayOffset(ms)`):

```js
const { x, z } = automataDebug.pose();
const tops = ["furnace", "woodenChest", "splitter", "wall", "lantern", "railing", "workbench"];
const placed = [];
for (let i = 0; i < 500; i++) {
  const cx = Math.floor(x) - 55 + (i % 23) * 5, cz = Math.floor(z) + 6 + Math.floor(i / 23) * 5;
  const y = Math.floor(automataDebug.heightAt(cx, cz));
  placed.push(await automataDebug.place("foundation", cx, y, cz), await automataDebug.place(tops[i % 7], cx, y + 1, cz));
}
placed.filter((r) => r.code === "ok").length;
```

### Decided (by the author)

| # | Topic | Decision | Consequences |
|---|---|---|---|
| 260 | Build keys | They stay: Q build menu, R turn, X remove, right mouse button stops building. | Asked again as agreed on 2026-12-18. Q, R and X can be rebound. |
| 261 | A physics engine (open question 107) | v1 gets one, and it is the only collision system: players and loose things live in it. Felled trees topple, crates and dropped items fall and roll, players push and are pushed. | Our own collision code (`automata/core/src/physics`) goes; our movement rules stay and run on the engine's character controller: speeds, jump, edge guard, swimming, flying, falls. The movement check and its tests are rebuilt and the feel (#213) is tuned again. Two systems, ours for players and an engine for things, would have to agree on the terrain and every building shape for good. The factory simulation of Stage 4 is no physics and stays apart, in integers. |
| 262 | Where the engine runs | In the browser and on the server, and the server decides. The browser moves its own player at once and the server checks each move with the same engine and tolerances, as today; loose things are simulated on the server only and drawn smoothly in the browser. | No identical results needed on both sides, since the check accepts moves within tolerances instead of recalculating them. The server needs collision shapes of the terrain around the players; browsers download 2–3 MB more. |
| 263 | Vehicles | v1 gets drivable vehicles, after Stage 5 and before Stage 6. | Lifts #105 for vehicles; trains stay out. Their parts and fuels exist from Stages 4 and 5 on. Their design is open question 108. |
| 264 | When the engine comes | Now, before Stage 4, with a plan of its own, using the time gained (Stage 3 ends 40 days before its target). | The plan starts with a trial on our terrain that compares Jolt and Rapier (speed, memory, size, the feel of walking, a wheeled body for #263). The author agrees to the package (AGENTS.md) and decides from the trial's numbers before anything is replaced. |
| 265 | Slides and boots (open question 93) | Everyone can slide: crouching while sprinting keeps the speed, which fades, and a jump out of a slide carries it into the air, so slides and jumps chain. Boots, as in Satisfactory, make the chains faster and longer, raise the jump and soften landings. | Built once, on the engine (#261). Crouching while sprinting no longer just crouches (#208). The boots join the catalogue in Stage 4 Task 1; their tier, cost, slot and numbers are open question 109. |
| 266 | fps with 1 000 buildings | Measured in Stage 6's performance pass, not now. | Stage 6 Task 5 has it, with the light of lanterns as the first thing to look at. |

### Open

108. **Vehicles.** Which vehicles does v1 get (#263), from which tier, what do they cost and burn, how many seats and slots do they have, who may drive a team's vehicle (#72), and what happens to one left behind or stuck? Asked when their plan is written.

109. **Boots.** From which tier (#265), at what cost, worn in the suit slot (#145) or in one of their own, and how much speed, jump height and fall protection do they add? The slide's own numbers (how fast it fades, how steep a slope keeps it going) come with it. Asked with the engine's plan, before Stage 4 Task 1.

### Confirmed by the author (2026-12-29)

All as written below.

- **Slow frames in a jump:** a frame moves the player by at most 100 ms, while the server counts the real time in the air. From about 5 fps down, or after a stall of more than half a second in mid-jump, the server therefore sets a jumping player back to where they last were (`air`). It does no harm; the engine's movement check (#261) looks at it again.
- **Planted trees count as buildings** in the join dialog's number, as they count towards the building limits.
- **The restart test** starts the real server and makes the server's integration gate about 10 s longer.

## Where things stand (2026-12-29, Stage 3 finished)

The design is complete and the plan is rewritten. Every open question up to 107 is answered; 108 (vehicles) and 109 (boots) are asked when the plans that need them are written. #162–#176 record the technical decisions of the rewrite.

1. **Review the new spec and plans:** [`docs/superpowers/specs/2026-12-02-automata-design.md`](../superpowers/specs/2026-12-02-automata-design.md) and the six `2026-12-02-automata-stage-*.md` plans. The schedule in spec section 22 is a proposal.
2. **Stage 1** (`2026-12-02-automata-stage-1-platform.md`) is finished and reviewed. Tasks 1–7 built the workspaces, protocol in core, game assignment type with loader validation, access check and WebSocket proxy, world server with worker pool, stores and presence, lobby with worlds, invite codes and moderation, frontend with Vitest, string table, connection, main menu and dialogs, presence view with an in-world moderation menu, and lab sheet drawer (#165's check passed; #177, #179–#195); #171 is raised as [issue 457](https://github.com/prona-p4-learning-platform/learn-sdn-hub/issues/457). Task 8 brought CI jobs and path filters for `automata/**`, frontend and all-in-one images from the repository root, the `automata-server` image and compose service, AGENTS.md and README (#196–#199); both workflows ran the new jobs on `2446896` and passed. Task 9 verified it end to end: all gates pass in the four workspaces, the manual check passed every item of the plan, the gap it found is fixed (#201), and README documents the local run. Stage 1's review comment (gates, manual check, screenshots, AI usage) is posted on [issue 443](https://github.com/prona-p4-learning-platform/learn-sdn-hub/issues/443), from the comparison of `ba44ee3` to `3b5e643` (#200); later stages are reviewed the same way, on the feature branch (#202).
3. **Stage 2** (`2026-12-02-automata-stage-2-world.md`, target 2027-01-17) is implemented and verified. Its plan is refined to step level (#176), with the world centre and spawn, position across visits, object collision and the biome distance bound decided (#203–#206), and movement settled (#207–#213: unlimited sprint, crouching with an edge guard, no climbing, return to spawn, hold or toggle, fly mode for platform admins, snappy feel). It is implemented task by task on the feature branch (#202). Done:
   - Tasks 1–4: math, terrain, chunks and meshing, deposits, objects and ruins;
   - Task 5: terrain streaming and rendering in the browser;
   - Task 6: movement, swimming, the server's movement check, stored positions and return to spawn.
   - Walkable cave floors (#214, 2026-12-03 "Walkable cave floors" entry).
   - Fixes after the movement playtest: jumping on slopes, stones and branches lying on slopes, and the cause of the lost mouse movement in Firefox on Wayland (2026-12-03 entry).
   - Mouse look spikes on Windows: raw mouse movement and a filter for single implausible moves (2026-12-04 entry).
   - Task 7a: map, minimap, explored area and markers (2026-12-04 entry).
   - Task 7b: player settings (2026-12-10 entry).
   - Task 8: verification (2026-12-10 entry): all gates pass; two clients agree on 20 chunks and 9 regions, walk into a cave and swim without corrections, and keep pose and explored area across re-entry; chunks take 1.55 ms in Node and 2.7–3.2 ms in the browser's workers (p95 under 4.3 ms); a client receives 0.44 KiB/s.
   Firefox on the desktop gives 180 fps, but its chunk time misses the 5 ms budget (p95 7 ms; the Task 8 entry has the plan, parked for now: a TypeScript rewrite of the mesher first, WebAssembly only if that is not enough).
   The laptop (Ryzen 7 5800H, integrated Radeon) is measured (2026-12-11): 142–144 fps in Firefox and Chromium at 384 m, the display's limit; chunk time p95 5.6 ms in Chromium and 10–14 ms in Firefox, so the mesher rewrite was unparked and done (#231–#233, 2026-12-11 "Chunk time" entry: about 2.6 → 1.3 ms per surface chunk in Node, output bit-identical; Firefox on the laptop standing p95 10 → 4 ms, moving p95 14 → 10 ms). 384 m stays the default view distance (confirmed by the author).
   The Firefox profile traced the rest of the moving p95 to Firefox discarding its workers' compiled code every 5 s; it is accepted until Stage 6's performance pass, and the budget is 5 ms on average in every browser, the p95 in Chromium (#234, #235).
   The stage's review comment is on issue 443 (2026-12-17), and the proposals of its tasks are confirmed (2026-12-28). Traversal gear was decided at the end of Stage 3 (#265).
4. **Stage 3** (`2026-12-02-automata-stage-3-building.md`, target 2027-02-07) is implemented and verified. Its plan is refined to step level (2026-12-10 "Stage 3 plan refinement" entry): vertical slices with a browser check per task (#229), every tier 0–1 building but the engine link placeable while machines stay inert (#230), a give command for platform admins behind `AUTOMATA_DEV_COMMANDS` (#227), and "go to player" for platform admins (#228, answering open question 94). Its in-world requests by subject and its starting values are confirmed (2026-12-28). Done:
   - Task 1: items, inventory, solo teams and the HUD (2026-12-18 entry): protocol 3 with `Inventory` and `InventoryView`, the tier 0–1 catalogue subset in core, teams and their progress in the stores, the batched writer, the give command, hotbar, inventory window and give dialog; browser check passed. Its details are confirmed (2026-12-28), but for saved keys (#241).
   - Task 2: entities, region replication and the entity layer (2026-12-18 entry): the grid, occupancy and building colliders in core, harvested objects, region subscriptions with paced snapshots, presence by region, the development Build ops, and the client's entity store and placeholder layer; browser check passed with two users. Its proposals are confirmed (2026-12-28), loading a world's entities with the world among them.
   - Task 3: gathering, harvested state, crafting and unlocks (2026-12-18 entry): reach, gathering, crafting and unlock rules in core, `Gather`, `Craft`, `Unlocks`, `GatherProgress` and `ObjectHarvested` on the wire, held progress and partly mined formations on the server, the crosshair, aiming, progress bar and crafting list in the browser; browser check passed with two users. Its proposals are confirmed (2026-12-28), but for gathering with a full inventory (#240, built in Task 6).
   - Task 4: placement, costs, protection and limits in core and on the server, and the build mode, ghost and build menu in the browser (2026-12-18 entries, parts 1 and 2); browser check passed with two users. Its proposals are confirmed (2026-12-18); the build keys stay (#260).
   - Task 5: supports, runs and drags in core and on the server, and dragging, heights and cutting in the browser (2026-12-28 entries, parts 1 and 2); browser check passed with two users. Its proposals are confirmed (2026-12-28).
   - Task 6: chests with access settings, ground piles, crates and saplings in core and on the server, with #240, and the container window, dropping and planting in the browser (2026-12-28 entries, parts 1 and 2); browser check passed with two users and a platform admin. Its proposals are confirmed (2026-12-28).
   - Task 7: teams: inviting, joining, leaving, roles, removal, succession and disbanding, and what a ban does, in core and on the server (#242–#245), and the team dialog, the invitation's banner and the removal of a banned player's buildings in the browser (2026-12-28 entries, parts 1 and 2); browser check passed with three users. Its proposals are confirmed (2026-12-28).
   - Task 8: health, falls, hazard zones, healing, death and the death crate in core and on the server (#246–#249), and the health bar, the warnings, the death screen and the crate on the map in the browser (2026-12-28 entries, parts 1 and 2); browser check passed with two users. Its proposals are confirmed (2026-12-28).
   - Task 9: chat, pings, muting and going to a player in core and on the server (#250–#253), and the chat, the pings in the world and on the maps, the players list and the moderation in the browser (2026-12-29 entries, parts 1 and 2); browser check passed with two users and a platform admin. Its proposals are confirmed (2026-12-29).
   - Task 10: slim collision and held items in core and on the server (#254–#256), and the GLB reader, placeholder models, icons, avatars, held tools and the light of lanterns in the browser (2026-12-29 entries, parts 1 and 2); browser check passed with a platform admin and a second user. Its proposals are confirmed (2026-12-29).
   - After Task 10: lanterns and railings stand on natural ground (#258).
   - Task 11: verification (2026-12-29 entry): all gates pass; an integration test restarts the real server on MongoDB, by SIGTERM and by SIGKILL; the manual check passed every item with two teams and a platform admin; 1 000 buildings cost a client nothing beyond their 27 KiB snapshot. The fps with 1 000 buildings on a GPU are measured in Stage 6 (#266).
   The stage's review comment is drafted for the author to post on issue 443.
   **Next: the physics engine** (#261, #262, #264), before Stage 4: a plan of its own, which starts with a trial of Jolt and Rapier on our terrain, then moves players and loose things onto the engine and adds slides (#265). Vehicles follow after Stage 5 (#263).
5. **Art pre-production** can start: the asset brief ([`automata/assets/README.md`](../../automata/assets/README.md)) and the blockouts generated from core's footprints and ports (#215–#226, 2026-12-04 "Asset brief" entry). Its implementation details are confirmed (2026-12-28).
6. **Still open from Stage 1**: when [issue 443](https://github.com/prona-p4-learning-platform/learn-sdn-hub/issues/443), which tracks Automata (#178), closes is proposed in the 2026-12-02 tracking-issue entry. The proposals of its tasks are confirmed (2026-12-28); the two hardening notes of its review are done (2026-12-28 entry).

- **Re-checking numbers:** the reference factories (catalogue section 9) and the belt and pipe tables (section 6) come from a throwaway recipe model outside the repo. When a recipe, a machine rate or a phase quantity changes, re-check them from the recipe tables in section 4; from Stage 4 on, core tests do this (Stage 4 Task 1).
- **Known thin spot:** tier 4's biggest line (256 items/min) is only 7 % above belt T3 (#150), because phase 4's lines grow little; playtests decide whether phase 4 or the belts change.
