# Automata Stage 1 — Platform Implementation Plan

**Goal:** A game assignment appears in the assignment list with a "Play" button and opens a full-area `/game/:assignment` view. The view connects through the backend proxy to a running `automata-server` and shows the main menu: my worlds, public worlds, join with code, create world. Owners and admins manage invite codes, roles, kicks, bans, settings, transfer and deletion. Two players who enter the same world see each other move on a flat placeholder plane. No terrain, building or simulation yet.

**Spec:** [`docs/superpowers/specs/2026-12-02-automata-design.md`](../specs/2026-12-02-automata-design.md), sections 3–8, 17–20.
**Decisions covered:** #21–#23, #26, #42, #44–#46, #48, #82, #108, #135, #162–#166, #171–#173, #175; review findings A1–A4, A6, B5 (stored settings), B8 and the smaller ones (frontend schema, depth texture, AGENTS.md).
**Depends on:** nothing; the WebGPU smoke test (old Task 8 Step 0) is already merged (`75af131`, `73488ed`).
**Target:** 2026-12-20.

## Global constraints

- Branch `feature/lax-trauty-automata`; Conventional Commits; English only.
- `automata/core` imports no Node or DOM API: `tsconfig` `lib: ["ES2020"]`, `types: []`, `isolatedModules: true`, `strict`; it declares no globals (review A3). UTF-8 is encoded in core (`src/util/utf8.ts`), not with `TextEncoder`.
- New dependencies only as listed in spec section 24; ask before adding anything else (AGENTS.md).
- The deploy path of existing assignment types does not change; no reformatting of unrelated files.
- Every UI text goes through the string table (#173); the server sends reason codes, never text (#166).
- Gates at the end of every task that touches a workspace, output quoted in the stage's review comment (#200): backend, core, server: `npm test`, `npm run lint`, `npm run type-check` (server also `npm run test:integration` where it has integration tests); frontend: `npm run lint`, `npm test`, `npm run type-check`, `npm run build`.

## Review focus

- **Who may play:** the proxy admits only users whose filtered assignment list contains the game assignment (A4); pinned by `GameHandler` tests.
- **Identity:** the world server sees only the identity from the verified JWT, never browser input; the internal token never reaches the browser or a log (grep in Task 9).
- **World permissions:** every lobby operation checks the caller's world role (#46, #82); pinned per operation in server tests.
- **Proxy limits (B8):** buffering before upstream open, 64 KiB frame limit, `bufferedAmount` cap.
- **Existing assignments unaffected:** loader count 26 → 27 only through the new assignment; `/api/environment/create` rejects `type: "game"`.

---

### Task 1: Workspaces for `automata/core` and `automata/server`

**Files:**
- Modify: `package.json` (root `workspaces`), `package-lock.json`, `frontend/package.json` (Step 7)
- Create: `automata/core/{package.json,tsconfig.json,eslint.config.mjs,jest.config.cjs,.gitignore}`, `automata/core/src/index.ts`, `automata/core/test/{tsconfig.json,smoke.test.ts}` (the test tsconfig adds jest's types; `src` keeps `types: []`)
- Create: `automata/server/{package.json,tsconfig.json,eslint.config.mjs,jest.config.cjs,.gitignore}`, `automata/server/test/integration/jest.config.cjs`, `automata/server/src/main.ts`
- Test: `automata/server/test/unit/workerRuntime.test.ts`, `automata/server/test/unit/fixtures/coreVersionWorker.ts` (keeps Step 6's worker check in CI)

- [x] **Step 1:** Add `"automata/core"` and `"automata/server"` to the root `workspaces`.
- [x] **Step 2:** Core `package.json`: name `@learn-sdn-hub/automata-core`, `"private": true`, `"main": "src/index.ts"`, `"types": "src/index.ts"`, scripts `test`, `lint`, `type-check` as in `backend/package.json`. `tsconfig.json` per the global constraints, `target ES2020`, `noUnusedLocals`, `noUnusedParameters`. ESLint config copied from the backend's, plus `no-restricted-properties` for `Math.sin`, `Math.cos`, `Math.tan`, `Math.pow`, `Math.exp`, `Math.log`, `Math.random` and `Date.now` in `src/{terrain,gen,grid,sim}/**` (rule active now so later stages inherit it).
- [x] **Step 3:** `src/index.ts` exports `AUTOMATA_PROTOCOL_VERSION = 1`; the smoke test asserts it.
- [x] **Step 4:** Server `package.json`: name `@learn-sdn-hub/automata-server`, deps `ws` and `mongodb` (backend's versions), `"@learn-sdn-hub/automata-core": "file:../core"` (#164; the path is relative to `automata/server`); scripts `start: ts-node src/main.ts`, `dev: nodemon src/main.ts`, `test`, `test:integration`, `lint`, `type-check`.
- [x] **Step 5:** `src/main.ts` logs `automata protocol <version>` from core.
- [x] **Step 6: Verify ts-node with the linked core (#165).** Run `npm install && cd automata/server && npx ts-node src/main.ts`. Expected: `automata protocol 1`. If ts-node skips the core sources as `node_modules`, add `"ts-node": { "ignore": ["/node_modules/(?!@learn-sdn-hub/)"] }` to the server `tsconfig.json` and re-run. Then start a `worker_threads` worker with `execArgv: ["--require", "ts-node/register/transpile-only"]` that imports core and posts the version back; measure its start time. If either check fails, switch to the `tsc -b` fallback before going on, and record the outcome in the PR.
- [x] **Step 7:** Check that the frontend can import core: a temporary `import { AUTOMATA_PROTOCOL_VERSION } from "@learn-sdn-hub/automata-core"` in `Game.tsx` passes `npm run build` (Vite) and `tsc` with the frontend's `isolatedModules`; add `"@learn-sdn-hub/automata-core": "file:../automata/core"` to `frontend/package.json`.
- [x] **Step 8:** Gates in core and server. **Commit** `chore(automata): scaffold core and server workspaces`

### Task 2: Core — framing, control messages, presence protocol

**Files:**
- Create: `automata/core/src/util/utf8.ts`, `automata/core/src/protocol/{framing.ts,control.ts,binary.ts,codes.ts,fields.ts,index.ts}` (`fields.ts`: limits and checks shared by control and binary messages)
- Test: `automata/core/test/protocol/{utf8,framing,control,binary}.test.ts`

**Interfaces:**
- Framing (#166): `encodeFrame(tag, payload)`, `decodeFrame(bytes) → { tag, payload }`; tags `0x00–0x3F` JSON control, `0x40–0xFF` binary; max 64 KiB; `ProtocolError` on unknown tag, truncation, oversize.
- Control messages (JSON, guarded): `Hello{protocolVersion}`; lobby: `ListWorlds{scope: "mine"|"public"}`, `WorldList{requestId, scope, worlds[]}`, `CreateWorld{name, visibility, settings}`, `JoinWithCode{code}`, `EnterWorld{worldId}`, `LeaveWorld`, `UpdateWorldSettings{worldId, changes}`, `CreateInvite{worldId, expiresInHours}`, `RevokeInvite{worldId, code}`, `ListInvites`, `ListMembers`, `SetWorldRole{worldId, memberId, role}`, `Kick`, `Ban`, `Unban`, `TransferOwnership` (members addressed by world-scoped `memberId`, #177), `DeleteWorld{worldId, confirmName}`, `RestoreWorld`, `SetDisplayName{name}`, `Result{requestId, code, data?}`, `Notice{code}`. Every request carries a `requestId`. `isClientMessage` / `isServerMessage` say which side may send a message.
- Binary messages: `Welcome{protocolVersion, worldId, playerId, tick}`, `Move{seq, x, y, z, yaw}` (positions `i32` in 1/256 m, yaw `u16`), `PlayerStates{tick, entries[]}`, `PlayerJoined{playerId, displayName}`, `PlayerLeft{playerId}`.
- `codes.ts`: every reason code as a string constant (e.g. `world.notFound`, `world.full`, `invite.expired`, `permission.denied`, `rate.limited`, `protocol.version`), shared by server and client.

- [x] **Step 1:** Failing tests: UTF-8 round trip incl. multi-byte and invalid sequences; frame round trip and every `ProtocolError` case; for each control message a valid example passes its guard and malformed variants (missing field, wrong type, extra large strings) fail; binary round trips; display names with umlauts.
- [x] **Step 2:** Implement with `DataView`; guards as plain functions returning a typed message or `null`; string length limits in the guards (names ≤ 32, codes ≤ 16).
- [x] **Step 3:** Gates (core). **Commit** `feat(automata): protocol framing, control and presence messages`

### Task 3: Backend — game type and loader validation

**Files:**
- Create: `backend/src/game/validateGameAssignment.ts`
- Modify: `backend/src/Environment.ts` (`EnvironmentType` gains `"game"`), `backend/src/Configuration.ts` (call the validator in `loadAssignmentEnvironments`), `backend/src/database/MongoDBPersister.ts` (call it in `LoadEnvironments` through `environmentsFromDocuments`, which logs and skips an invalid game document; review A6), `backend/src/routes/environment.ts` (`POST /create` returns 400 for `type: "game"`)
- Create: `backend/src/assignments/environments/automata.ts`, `backend/src/assignments/automata.md`
- Create: `backend/test/unit/fixtures/loader/game-*/…` (invalid game fixtures), `backend/test/unit/validateGameAssignment.test.ts`
- Modify: `backend/test/unit/assignment-loader.test.ts` (count 26 → 27, game cases)
- Create: `backend/test/unit/game-assignment-routes.test.ts` (`/create` refuses the game, the lab sheet is served)
- Modify: `frontend/src/hooks.ts` (tolerant type parsing, #163)

- [x] **Step 1:** Failing tests: the valid game fixture loads; a game assignment with `steps`, non-empty `terminals` / `editableFiles` / `stopCommands`, `isExam`, `assignmentLabSheetLocation: "instance"`, `providerImage` or `submissionPrepareCommand` throws with the file name in the message; non-game types are unaffected; the validator rejects an invalid game document in the DB path too.
- [x] **Step 2:** Implement `validateGameAssignment(source: string, env: EnvironmentDescription): void`; call it from both paths.
- [x] **Step 3:** Assignment `Automata` and a short lab sheet (what the game is, controls of Stage 1, supported browsers). Count test 27.
- [x] **Step 4:** `/create` rejects `type: "game"` with 400 and a clear message; covered by a new route test (none existed), still part of the manual check in Task 9.
- [x] **Step 5:** Frontend: parse the type as a string and keep only known types (`normal`, `k8s`, `k8s-vcluster`, `game`), warning once per unknown type in the console. Existing sections keep their filters.
- [x] **Step 6:** Open an issue for #171 (MongoDB-loaded assignments never reach the routes) with the reproduction from the spec; do not fix it here. Opened as [issue 457](https://github.com/prona-p4-learning-platform/learn-sdn-hub/issues/457).
- [x] **Step 7:** Gates (backend; frontend lint and build). **Commit** `feat(backend): game assignment type with loader validation`

### Task 4: Backend — access check and WebSocket proxy

**Files:**
- Create: `backend/src/game/gameAccess.ts`
- Modify: `backend/src/routes/user.ts` (use the extracted `getVisibleAssignments`)
- Create: `backend/src/websocket/GameHandler.ts`
- Modify: `backend/src/websocket/index.ts` (matcher `/ws/game/:assignment`; the setup function takes the auth providers)
- Modify: `backend/src/Server.ts` (`startServer(apiRouter, authProviders)` hands them to the WebSocket setup) and every `backend/src/*Application.ts` that calls `startServer` (pass the providers it already builds for the API router; today the WebSocket setup cannot see them)
- Modify: `README.md` (`AUTOMATA_SERVER_URL`, `AUTOMATA_INTERNAL_TOKEN`; section "Automata game server")
- Test: `backend/test/unit/gameAccess.test.ts`, `backend/test/unit/GameHandler.test.ts`

**Interfaces:**
- `getVisibleAssignments(username, authProviders): Promise<Map<string, EnvironmentDescription>>`, extracted from `GET /api/user/assignments` without behaviour change.
- `canOpenGame(username, assignment, authProviders): Promise<boolean>`: the assignment exists, is `type: "game"` and is visible.
- `GameHandler(ws, user: TokenPayload, assignment, authProviders)`: upstream hello `{ token, user: { id, username, role } }` with the username as id (#179); endpoint, frame types and close codes per #180. The handler takes the auth providers because it listens for browser frames before the access check finishes.

- [x] **Step 1:** Failing tests for `getVisibleAssignments` (same result as the current route for a two-provider chain) and `canOpenGame` (unknown, non-game, filtered out, visible).
- [x] **Step 2:** Failing `GameHandler` tests with a mocked upstream `ws` server: not allowed → close with a reason code and no upstream connection; allowed → hello carries the token and the JWT identity only; frames forwarded byte-identically both ways; frames sent before the upstream opened arrive in order; more than 64 KiB buffered before open, a frame over 64 KiB, or `bufferedAmount` over 1 MiB → both sides closed; either side closing closes the other; upstream unreachable or `AUTOMATA_SERVER_URL` unset → `Notice{code: "server.unavailable"}` and close.
- [x] **Step 3:** Implement. The handler gets the verified `TokenPayload` from `index.ts` (same handshake as the other routes); the JWT is never forwarded.
- [x] **Step 4:** Gates. **Commit** `feat(backend): proxy the automata websocket to the world server`

### Task 5: World server — host, workers, stores, presence

**Files:**
- Create: `automata/server/src/config.ts` (env parsing; fail fast without `AUTOMATA_INTERNAL_TOKEN`)
- Create: `automata/server/src/Host.ts` (connections, hello check, lobby dispatch, routing to workers)
- Create: `automata/server/src/WorkerPool.ts`, `automata/server/src/worker/worldWorker.ts`, `automata/server/src/worker/messages.ts` (main thread ↔ worker messages)
- Create: `automata/server/src/world/WorldRuntime.ts` (presence: players, 20 Hz tick, 10 Hz `PlayerStates`)
- Create: `automata/server/src/store/{Store.ts,MemoryStore.ts,MongoStore.ts}` (`automata_worlds`, `automata_profiles` in this stage), `automata/server/src/store/PortStore.ts` (workers reach the main thread's `MemoryStore` over a port)
- Create: `automata/server/src/http.ts` (`GET /internal/health`, bearer check), `automata/server/src/token.ts` (constant-time token comparison)
- Modify: `automata/server/src/main.ts`, `automata/core/src/protocol/codes.ts` (`session.replaced`, `displayName.required`, `server.busy`; #181–#183), `README.md` (the world server's variables)
- Test: `automata/server/test/unit/{config,Host,WorldRuntime,WorkerPool,http,MemoryStore}.test.ts`, `automata/server/test/unit/helpers/{sockets,inProcessWorkers}.ts`, `automata/server/test/storeContract.ts` (shared by both store tests), `automata/server/test/integration/{MongoStore,WorkerPool}.test.ts`

- [x] **Step 1:** Failing tests: config rejects a missing token; a wrong token closes the WS with 4401 and answers HTTP 401; protocol version mismatch → `Notice{protocol.version}` and close; two sessions entering the same world land in one runtime and receive each other's `PlayerJoined` and `PlayerStates`; different worlds are isolated; a world unloads after the idle timeout (fake timers) and its metadata records `lastActiveAt`; one test runs a real `WorkerPool` with one worker to cover `MessagePort` routing (#175: the worker owns writes for its loaded world).
- [x] **Step 2:** Implement. Unit tests run `WorldRuntime` in-process.
- [x] **Step 3:** `MongoStore` integration test with `@shelf/jest-mongodb` (config as in the backend's integration tests).
- [x] **Step 4:** Gates incl. `test:integration`. **Commit** `feat(automata): world server with worker pool and presence`

### Task 6: World server — lobby, worlds and moderation

**Files:**
- Create: `automata/core/src/world/{settings.ts,presets.ts}` (settings of #45 as bounded integers, presets Standard, Scarce, Plentiful, `GENERATOR_VERSION = 1`), `automata/core/src/world/{names.ts,index.ts}` (name rules, #190), `automata/core/src/protocol/lobbyData.ts` (Result data of the lobby requests and their guards)
- Modify: `automata/core/src/protocol/{control.ts,framing.ts,index.ts,codes.ts}` (typed `CreateWorld.settings`, `QuitWorld` #186, `GetWorld`, `ListMembers.offset` #191, `WorldSummary.purgeAt` #188, the lobby's reason codes), `automata/core/src/index.ts`
- Create: `automata/server/src/lobby/{Lobby.ts,permissions.ts,invites.ts,rateLimit.ts}`, `automata/server/src/lobby/{ids.ts,serial.ts}` (CSPRNG ids; one request per world at a time)
- Modify: `automata/server/src/store/*` (members, roles, invites, bans, deletion state, display names; `PortStore` gains every new method)
- Modify: `automata/server/src/{Host.ts,WorkerPool.ts,config.ts,main.ts}`, `automata/server/src/worker/{messages.ts,worldWorker.ts}` (`update`/`updated` for changes of a loaded world, #175), `README.md` (the lobby's variables)
- Create: `automata/server/src/jobs/purgeDeleted.ts` (daily; worlds past `AUTOMATA_DELETE_GRACE_DAYS`)
- Test: `automata/core/test/world/{settings,presets,names}.test.ts`, `automata/core/test/protocol/lobbyData.test.ts`, `automata/server/test/unit/lobby/{Lobby,permissions,invites,rateLimit,serial}.test.ts`, `automata/server/test/unit/jobs/purgeDeleted.test.ts`, `automata/server/test/unit/PortStore.test.ts`, `automata/server/test/fixtures.ts`; modified: `control.test.ts`, `storeContract.ts`, `Host`, `WorkerPool`, `config` and the integration tests

Rules to implement and test, each with an allowed and a refused case:

- [x] **Step 1 — Creating (#23, #44, #45, B5):** settings validated within bounds and server caps (`AUTOMATA_MAX_WORLD_RADIUS`); empty seed → random; text seed hashed in core; settings and `generatorVersion` stored and never changed; at most `AUTOMATA_MAX_WORLDS_PER_USER` owned worlds; ids generated (≥ 64 bits, CSPRNG).
- [x] **Step 2 — Lists (#42):** "mine" = owned and joined; "public" = public worlds with name, player count and preset, no usernames; private worlds never listed for non-members.
- [x] **Step 3 — Invite codes (#22, #26, #46):** created by owner and world admins; reusable until expiry or revocation; unguessable; redemption rate-limited per user; a redeemer stays a member; banned users are refused.
- [x] **Step 4 — Entering:** members only (platform admins always, GDD section 4); entering a public world makes the user a member (#184); `world.full` at max players; bans refuse.
- [x] **Step 5 — Roles, kick, ban (#46, #82, #177):** each member gets a world-scoped `memberId` (CSPRNG) that the protocol uses instead of the user id; world admins act against players, the owner against admins, platform admins against the owner; kick removes membership, ban also blocks codes and stores the user id (#108); unban. (Team effects of a ban follow in Stage 3; record the ban now.)
- [x] **Step 6 — Settings changes (#87, #139, #146):** name, visibility, max players, building limits, items on death; only the owner; within server caps.
- [x] **Step 7 — Transfer and deletion (#44, #82):** transfer to a world admin; the owner cannot leave without transferring (`QuitWorld`, #186); deletion needs the typed world name, keeps the world for the grace period, notifies members on their next lobby visit, restore by the owner; the purge job deletes after the grace period (fake timers).
- [x] **Step 8 — Display names (#108):** chosen at the first start (username suggested); length and character rules; other players only ever receive display names; usernames go only to the owner and admins of private worlds and to platform admins.
- [x] **Step 9:** Gates (core, server incl. integration). **Commit** `feat(automata): lobby with worlds, invite codes and moderation`

### Task 7: Frontend — main menu, connection, presence view

**Files:**
- Modify: `frontend/package.json` (dev deps `vitest`, `@testing-library/react`, `@testing-library/dom` (#194), `jsdom`; script `"test": "vitest run"`), `package-lock.json`, create `frontend/vitest.config.ts` and `frontend/src/test/setup.ts` (Testing Library cleanup; Vitest runs without globals); modify `frontend/tsconfig.node.json` and `frontend/eslint.config.mjs` (the Vitest config is treated like `vite.config.ts`)
- Create: `frontend/src/automata/i18n/{en.ts,t.ts}`, test `frontend/src/automata/i18n/__tests__/strings.test.ts`
- Create: `frontend/src/components/assignments/GameAssignments.tsx`; modify `frontend/src/views/Assignments.tsx`
- Create: `frontend/src/automata/net/GameConnection.ts` (handshake, framing, request/response by `requestId`, reconnect with backoff), `net/lobby.ts` (typed lobby requests, Result data checked with core's guards), `net/useGameSession.ts` (the view's connection, phase and notices); tests `net/__tests__/{GameConnection.test.ts,fakeSocket.ts}`
- Create: `frontend/src/automata/ui/{MainMenu.tsx,CreateWorldDialog.tsx,JoinWithCodeDialog.tsx,WorldSettingsDialog.tsx,MembersDialog.tsx,InvitesDialog.tsx,DisplayNameDialog.tsx,LabSheetDrawer.tsx}`, `ui/{ConnectionStatus.tsx,ConfirmDialog.tsx,WorldView.tsx,WorldMenu.tsx,roles.ts}` (roles: the server's rank rules and each world's actions, for what the menus offer; WorldMenu: the in-world menu, #195) and tests under `ui/__tests__/` (one per dialog, `MainMenu`, `WorldMenu`, the game view, `fakeLobby.ts`)
- Create: `frontend/src/automata/world/presence.ts` (other players: join, leave, interpolation; wire conventions), test `world/__tests__/presence.test.ts`
- Create: `frontend/src/automata/render/{camera.ts,math.ts,depth.ts,labels.ts}`, `render/layers/{GroundLayer.ts,PresenceLayer.ts}`, `render/shaders/{ground,presence}.wgsl`, test `render/__tests__/camera.test.ts`; delete `render/layers/TriangleLayer.ts` and `shaders/triangle.wgsl`
- Create: `frontend/src/automata/input/FirstPersonControls.ts`, test `input/__tests__/FirstPersonControls.test.ts`
- Modify: `frontend/src/views/Game.tsx`, `frontend/src/automata/render/Renderer.ts` (depth attachment, recreated on resize), `render/gpu.ts` and `ui/NoWebGpu.tsx` (texts through the string table)
- Modify: `backend/src/assignments/automata.md` (the lab sheet: world menu after Esc, sprinting, the main menu without WebGPU, a hint for mice with very high polling rates)

- [x] **Step 1:** Vitest with jsdom; failing tests: the string table has an English text for every reason code in core's `codes.ts`; the main menu shows the four entries, lists worlds with name, players and preset, and calls `onEnter`; the create dialog applies presets and validates the advanced settings against core's bounds; join with code shows `invite.expired` and `invite.invalid` texts; `server.unavailable` shows an explanation; `navigator.gpu` missing → `NoWebGpu`.
- [x] **Step 2:** Implement UI and connection; the renderer sits behind a canvas ref and is not rendered in tests. Owners and admins see settings, members and invites dialogs according to their role. Without WebGPU the menu works and Enter is disabled (#193). Inside a world the same dialogs open from a menu shown after Esc (#195).
- [x] **Step 3:** Presence view: a flat ground plane, one box per other player with their display name, first-person controls (pointer lock, WASD, mouse look), `Move` at 20 Hz, interpolation of `PlayerStates`.
- [x] **Step 4:** Lab sheet drawer through `GET /api/environment/:environment/assignment`, rendered with `react-markdown` and `mermaid` the way `Environment.tsx` does it (#192; the environment view exports no component to import).
- [x] **Step 5:** Gates (frontend). **Commit** `feat(frontend): automata main menu and presence view`

### Task 8: CI, images and repository docs

**Files:**
- Modify: `.github/workflows/ci-checks.yaml` (filter `automata: 'automata/**'`; job "Automata checks": install, core and server `npm test`, `lint`, `type-check`, server `test:integration`; frontend job also on `automata/core/**`)
- Modify: `.github/workflows/build-push-images.yaml` (same filters; frontend build context `.`; new `check-automata` job and `automata-server` image, pushed only for release tags like the others, #198)
- Modify: `frontend/Dockerfile` (root context: copy root `package.json`, `package-lock.json`, `frontend/`, `automata/core/`; `npm ci --workspace frontend`), `Dockerfile` (also copy `automata/core`), `.dockerignore` (the automata workspaces' `node_modules`)
- Create: `automata/server/Dockerfile` (root context; `npm ci --workspace automata/server`; non-root user; starts ts-node directly, not through npm, so `docker stop` reaches the server's shutdown, #196)
- Modify: `docker-compose.yml`, `docker-compose-build.yml` (service `automata-server`, internal port 3002, not published; backend gets `AUTOMATA_SERVER_URL`, `AUTOMATA_INTERNAL_TOKEN` from the environment)
- Modify: `AGENTS.md` (architecture map gains `automata/core`, `automata/server`, `automata/assets` (not created yet, #197); the `ci-checks.yaml` sentence no longer says "planned"; setup gains `start` of the world server; the quality gates follow CI, #199), `README.md` (section "Automata game server": the image's root context and the compose service, #199)

- [x] **Step 1:** Build all three images locally from the repo root; confirm none of them resolves `@learn-sdn-hub/automata-core` from the registry (`npm ls @learn-sdn-hub/automata-core` inside the build shows a link). All three show `-> ./automata/core`; the server image also entered a world through its internal endpoint and, under `docker-compose.yml`, through the all-in-one backend's proxy, and stops with its shutdown (#196).
- [x] **Step 2:** Push the branch and check that both workflows run the new jobs on a change under `automata/`. Needs Step 3's commit; the push builds the images but pushes none (#198). On `2446896` both passed: "CI Checks" ran Automata checks (with integration tests) and the frontend checks; "Build and Push Docker Frontend and Backend Image" ran check-frontend and check-automata and built the frontend and `automata-server` images for amd64 and arm64. The frontend image job, which had failed on `3e1a765`, now builds.
- [x] **Step 3: Commit** `ci(automata): checks, images and compose service for the world server`

### Task 9: End-to-end verification

**Files:**
- Modify: `README.md` (section "Running Automata locally": the three processes, a user without the game, an SSH host for a normal lab), `docs/automata/decisions.md` (#200, open question 91, #201, #202), spec sections 18, 20, 22, 23 and 25 (#200, #202), the Stage 2, 4, 5 and 6 plans ("review comment" instead of "PR", #202), this plan
- Modify: `frontend/src/automata/ui/{WorldMenu.tsx,WorldView.tsx}` (the in-world menu reads the role again when the mouse is freed, #201), test `ui/__tests__/WorldMenu.test.tsx`

- [x] **Step 1:** Start the world server (`AUTOMATA_INTERNAL_TOKEN=dev npm run dev` in `automata/server`), the backend (`AUTOMATA_SERVER_URL=http://localhost:3002 AUTOMATA_INTERNAL_TOKEN=dev …`) and the frontend. Ran on ports 3100–3102 beside the author's stack, with a random token instead of `dev` so that Step 3's grep cannot match ordinary words; backend `start:localmultiuservm` with four users, the fourth restricted by `BACKEND_USER_ALLOWED_ASSIGNMENTS`.
- [x] **Step 2:** Two users in two browsers: both see "Automata" with "Play"; user A creates a private world and an invite code; user B joins with it, both enter and see each other move; A makes B a world admin, B creates a code; A kicks and bans a third user, whose code then fails; a public world appears in B's public list without usernames; deleting asks for the name and restore works; `/api/environment/create` with `Automata` returns 400; a normal lab deploys while playing; a user whose assignment list lacks `Automata` is refused at the proxy. Every item passed, in headless Chromium with WebGPU (one browser context per user); the normal lab (System-Detective) ran on a local SSH host container while both game sockets stayed open. Found: a role change during a stay reached the in-world menu only after a dialog closed (open question 91); fixed in Stage 1 (#201) and checked again in the browser: the new admin's menu shows Members and Invite codes at the next Esc.
- [x] **Step 3:** `grep -rn "AUTOMATA_INTERNAL_TOKEN" frontend/` has no hits; backend and server logs contain no token. Neither does the frontend build; a wrong token sent to the world server is not logged either.
- [x] **Step 4:** All gates in all four workspaces; PR description with gate output, screenshots and the AI-usage note (spec section 25). Stage 1 has no PR (#200): the description becomes a comment on issue 443.
- [x] **Step 5: Commit** `chore(automata): local run documentation` (if docs changed)

## Acceptance criteria

- All gates green in backend, core, server and frontend; both CI workflows run the automata jobs.
- The manual two-user check of Task 9 passes and is documented.
- Existing assignments and their deploy path behave unchanged.
