# Issue #132 — See lab sheet together with terminals — Implementation Plan

> Status: DRAFT for review — no code changes yet.
> Branch: `feature/132-labsheet-terminals` (user-managed; no git actions by agent)
> Issue: #132 “Possibility to see lab sheet together with terminals”

## 1. Goal and acceptance criteria

Goal: a student can follow the lab sheet while working in a terminal, without
losing terminal, editor, check-step, or submission behaviour.

Acceptance criteria for the recommended Phase 1:

- [ ] Lab sheet and terminals are visible at the same time by default.
- [ ] Editor remains usable in every layout preset; no panel is mounted twice.
- [ ] Switching between lab sheet and terminals does not unmount the terminal
      WebSocket in the default layout.
- [ ] Existing flows still work: check steps, Finish & Submit, restart dialog,
      exam timer, instance status, admin `groupNumber` handling.
- [ ] Layout choice survives reload (persisted locally) and a legacy tabbed
      layout remains selectable.
- [ ] No new runtime dependency; no backend change in Phase 1.
- [ ] `npm run lint`, `npm run build`, and `npm test` pass in `frontend/`
      (actual output quoted at handoff).

## 2. Current architecture (inspected on `origin/master`)

```mermaid
flowchart LR
  A[Environment view] --> B[Assignment tab]
  A --> C[Terminals tab]
  A --> D[FileEditor right half]
  B --> E[ReactMarkdown lab sheet]
  C --> F[TerminalTabs]
  F --> G[Shell or DockerShell or Desktop or WebApp]
  D --> H[Monaco editor]
```

- [`frontend/src/views/Environment.tsx`](frontend/src/views/Environment.tsx:594):
  two-column MUI `Grid` (`xs={6}` / `xs={6}`). Left column is
  [`TabControl`](frontend/src/components/TabControl.tsx:51) with tabs
  `Assignment` and `Terminals`; right column is always-mounted
  [`FileEditor`](frontend/src/components/FileEditor.tsx:148).
  Lab-sheet content, stepper, submit button, terminal construction, labsheet
  WebSocket, and Mermaid rendering all live in this one view component.
- [`frontend/src/components/TabControl.tsx`](frontend/src/components/TabControl.tsx:20)
  and [`frontend/src/components/TerminalTabs.tsx`](frontend/src/components/TerminalTabs.tsx:14):
  a panel renders `children` only when `value === index`. Switching
  Assignment ↔ Terminals therefore unmounts the whole terminal subtree, and
  switching terminal tabs unmounts the inactive terminal.
- [`frontend/src/components/Terminal.tsx`](frontend/src/components/Terminal.tsx:48):
  on unmount it serializes the xterm buffer via
  [`SerializeAddon`](frontend/src/components/Terminal.tsx:119), calls
  `onTerminalUnmount`, and closes the WebSocket; on mount it writes the saved
  state back and reopens the socket. Persistence today is
  serialize-and-restore, not keep-alive. Note the effect has no dependency
  array — treat lifecycle changes here as high-risk and minimal.
- [`frontend/src/components/XTerm.tsx`](frontend/src/components/XTerm.tsx:107):
  creates and disposes a fresh xterm `Terminal` in a layout effect.
- [`frontend/src/index.css`](frontend/src/index.css:20): panel sizes are
  hard-coded to the 50vw two-column layout — `.myMarkdownContainer`,
  `.myTerminalTab`, and `.myMonacoClass` all use `calc(50vw - 20px)` and
  `calc(100vh - …)`. Any three-pane layout must replace these with
  `height: 100%`, `minHeight: 0`, and flex/grid sizing, or panes will overflow.
- [`frontend/src/components/FileEditor.tsx`](frontend/src/components/FileEditor.tsx:934):
  class component; Monaco `automaticLayout: true`; collaboration (Yjs) and
  language-client WebSockets start in `editorWillMount` and stop on unmount
  or file change. Mounting it twice (e.g. once in a tab and once in the right
  column) would duplicate Monaco services and providers — panels must be
  moved, never duplicated.
- [`frontend/src/components/GuacamoleClient.tsx`](frontend/src/components/GuacamoleClient.tsx:29):
  uses global element IDs (`guacContainer`, `guacInput`, …) and appends to
  `document.getElementById(...)`. Only one Desktop instance can exist per
  document; moving it via a portal or duplicating it will break.
  [`frontend/src/components/WebFrame.tsx`](frontend/src/components/WebFrame.tsx:28)
  is a plain iframe and is trivially movable.
- Auth is persisted to `localStorage` via zustand in
  [`frontend/src/stores/authStore.ts`](frontend/src/stores/authStore.ts:28)
  and [`frontend/src/stores/persister.ts`](frontend/src/stores/persister.ts:18),
  so a same-origin detached window can authenticate its own WebSockets.
- Backend terminal fan-out: [`backend/src/websocket/ConsoleHandler.ts`](backend/src/websocket/ConsoleHandler.ts:23)
  sends the server-side buffered output to each new WebSocket and attaches a
  per-socket `data` listener. Two sockets on the same console both receive
  output, both can write, and resize is last-writer-wins. A detached terminal
  must therefore replace — not duplicate — the main-window terminal.
- Prior Copilot PRs #329 / #332 (detachable panels) are not present in
  `origin/master`: no detach, portal, or `BroadcastChannel` code exists in
  `frontend/src` today; the only `window.open` is for a full environment in
  [`frontend/src/components/ActiveEnvironmentsOverview.tsx`](frontend/src/components/ActiveEnvironmentsOverview.tsx:243).
  Assumption: design fresh against current architecture instead of porting
  those PRs blindly. Flagged for reviewer confirmation.
- Existing in-repo resizer pattern to copy (no new dependency, per
  `AGENTS.md` “no new runtime dependencies without agreement”):
  [`frontend/src/components/SplitEditor.tsx`](frontend/src/components/SplitEditor.tsx:26)
  hand-rolls mouse-drag resizing with `mousemove`/`mouseup` listeners.
  [`frontend/package.json`](frontend/package.json:19) has MUI, xterm, Monaco,
  `react-router` 7, and zustand — no split/docking library.

## 3. Options compared

### Option A — Flexible in-page split layout only

Replace the tabbed left column with simultaneously visible panes plus layout
presets and drag resizers. Panels are single-mounted React nodes whose
position is driven by layout state.

- Pros: directly satisfies “lab sheet together with terminals”; no popup
  blockers; no duplicate WebSockets; stepper/submit/terminal-state stay in one
  component; works on one monitor; small, reviewable diff.
- Cons: still one browser window; on small screens panes get narrow
  (mitigated by the legacy tabbed preset and collapsible panes).

### Option B — Detachable windows only

Open lab sheet and/or terminals in separate browser windows (new routes under
`/environment/:environmentName/...`, opened with `window.open` from a click
handler), each loading its own config/assignment and WebSockets.

- Pros: true free arrangement across monitors, as requested as the
  “optionally/alternatively” path in #132.
- Cons: duplicate config fetches and labsheet sockets; Mermaid must render in
  the detached window; detached terminal state is not in the main window’s
  `terminalState` store used by check/submit (needs `BroadcastChannel` or
  `postMessage` sync-back); main panel must unmount to avoid duplicate
  console sockets and resize fights; popup blockers if not opened from a
  direct click; Desktop (global IDs) and Editor (Monaco/Yjs/LSP) are poor
  detach candidates; closing the popup must reliably restore the panel.

### Option C — Combined, phased (recommended)

Phase 1 = Option A in this PR. Phase 2 = Option B as a follow-up PR for
Assignment and Shell/DockerShell/WebApp terminals only, reusing the panel
components extracted in Phase 1.

- Pros: ships the core #132 win at low risk now; Phase 1 extraction makes
  Phase 2 cheap; respects “one goal per PR” from `AGENTS.md`.
- Cons: detachable windows are not in the first PR — needs explicit agreement
  that Phase 1 alone closes the core complaint.

## 4. Recommended Phase 1 design (Option A, detailed)

```mermaid
flowchart TB
  A[Environment view state] --> B[Assignment panel]
  A --> C[Terminals panel]
  A --> D[Editor panel]
  A --> E[Layout preset selector]
  A --> F[Persisted split sizes]
  B --> G[Sheet top left in default preset]
  C --> H[Terminals bottom left in default preset]
  D --> I[Editor right in default preset]
```

1. Extract three single-mounted panel nodes inside
   [`frontend/src/views/Environment.tsx`](frontend/src/views/Environment.tsx:592)
   (variables, not duplicated JSX): assignment panel (markdown + stepper +
   submit), terminals panel (existing terminal construction +
   [`TerminalTabs`](frontend/src/components/TerminalTabs.tsx:42)), editor
   panel (existing [`FileEditor`](frontend/src/components/FileEditor.tsx:148)
   usage). Keep all state, effects, dialogs, and the labsheet WebSocket where
   they are.
2. Add layout state: `preset` plus split percentages, persisted to
   `localStorage` (small dedicated key, validated on read; fall back to
   defaults on parse failure). Presets:
   - `sheet-over-terminals` (new default): left column split horizontally —
     Assignment top, Terminals bottom, drag handle between them; Editor right.
   - `terminals-right`: Assignment left; right column split horizontally —
     Terminals top, Editor bottom (the “terminals to the right” variant from
     #132).
   - `legacy-tabs`: current behaviour — Assignment/Terminals tabs left,
     Editor right — kept via the existing
     [`TabControl`](frontend/src/components/TabControl.tsx:51) so nothing is
     lost for small screens or muscle memory.
3. Implement one reusable drag-resizer following the
   [`SplitEditor`](frontend/src/components/SplitEditor.tsx:47) pattern
   (pointer/mouse events, `userSelect`/`cursor` cleanup, min/max clamps so a
   pane cannot be dragged to zero). No new dependency.
4. Fix sizing in [`frontend/src/index.css`](frontend/src/index.css:20):
   panes become `height: 100%` / `min-height: 0` flex children with internal
   scroll; remove the fixed `50vw` widths from `.myMarkdownContainer`,
   `.myTerminalTab`, `.myMonacoClass` (keep class names to limit churn).
   Replace the `window.innerHeight - 120` inline height in
   [`TabPanel`](frontend/src/components/TabControl.tsx:28) only if needed for
   the legacy preset — otherwise leave `TabControl` untouched.
5. Header controls: preset selector (segmented buttons or menu) placed next
   to the existing status/restart/timer row in
   [`TabControl`](frontend/src/components/TabControl.tsx:64) area or above the
   grid in `Environment` — decide during implementation to avoid breaking the
   exam timer layout. Collapse toggles per pane are optional stretch; presets
   plus resizers are the committed scope.
6. Explicitly unchanged: terminal-tab switching still unmounts inactive
   terminals with serialize/restore (existing behaviour); Mermaid effects,
   labsheet WebSocket, `checkStepTest`, `submitAssignment`, restart flow,
   `BackendTimer`, and admin `groupNumber` logic are not modified.

## 5. Phase 2 sketch (separate PR, only if approved)

- New routes for detached Assignment and Terminals panels; `window.open`
  from click handlers only; main window unmounts the detached panel and
  polls `window.closed` (or listens for a `BroadcastChannel` goodbye) to
  restore it.
- Detached terminal posts serialized state back on unmount/interval so
  check/submit in the main window stay correct; Desktop and Editor excluded
  initially, with the reason documented in the UI.
- Reuse the Phase 1 panel components; no backend change expected, but verify
  concurrent-socket behaviour against
  [`backend/src/websocket/ConsoleHandler.ts`](backend/src/websocket/ConsoleHandler.ts:29)
  before allowing detach.

## 6. Risks and edge cases

- Monaco/Yjs/LSP duplication if any panel is rendered twice — guard by
  construction (single node variables) and code review.
- xterm resize: [`FitAddon`](frontend/src/components/Terminal.tsx:97) polls
  every second and Monaco uses `automaticLayout`, so drag-resizing should
  settle; verify no clipped terminal after preset switches.
- Mermaid global `document.querySelectorAll` effects in
  [`frontend/src/views/Environment.tsx`](frontend/src/views/Environment.tsx:545)
  assume one lab sheet in the document — true in Phase 1, must be revisited
  in Phase 2.
- Small screens: presets assume a wide viewport; legacy-tabs preset is the
  fallback. No mobile-specific layout in scope.
- Persisted layout from an older version must fail safe to defaults.

## 7. Verification (Phase 1, in `frontend/`)

- `npm run lint`
- `npm run build`
- `npm test` (Vitest; add a small unit test for layout-preset/persistence
  parsing if a pure helper is extracted — jsdom cannot render xterm/Monaco,
  so keep tests to pure logic per `AGENTS.md`)
- Manual check in running frontend: default preset shows sheet + terminal +
  editor together; drag resizer; switch presets; run a check step; submit;
  restart dialog; exam timer still visible when `isExam` is set.

## 8. Out of scope

- Backend changes, new dependencies, full docking/window-manager library.
- Detaching Editor or Desktop panels.
- Changing terminal keep-alive semantics or the no-deps effects in
  [`frontend/src/components/Terminal.tsx`](frontend/src/components/Terminal.tsx:48)
  / [`frontend/src/components/XTerm.tsx`](frontend/src/components/XTerm.tsx:107).
- Any git operations (user-managed branch `feature/132-labsheet-terminals`).
