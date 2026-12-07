# ADLC Evaluation Harness — Thread menu first open

Deterministic only. No model calls, no probabilistic scenarios.

## Where tests run

- Runner: vitest. `bun run test:desktop` runs **both** projects; the mobile files land in the `node` project.
- Collected files: `apps/mobile/src/**/*.test.ts` (`vitest.config.ts:32`).
- **No path alias in vitest** (`vitest.config.ts` has no `resolve.alias`), while app source imports `@/…`. Tests must use relative imports, or they fail at collection.
- Not available: `*.test.tsx` under `apps/mobile` (no project includes them, no RN renderer). Component facts are covered by the manual procedure below, not by unit tests.

## 1. Red tests (must fail on `9dc80845b2`)

| ID | File | Asserts | Why it fails today |
| --- | --- | --- | --- |
| R1 | `apps/mobile/src/shared/components/menu-placement.test.ts` | `createPlacementStore()`: `measure(inputs)` records a placement with its inputs; `resolve(inputs)` returns a placement only for the inputs it was measured for; `invalidate(reason)` clears it; a missing measurement resolves to the documented default (below, clamped height). The store exposes **no** second accessor that could bypass `resolve` | module does not exist |
| R2 | same | **staleness:** a placement measured before a dimension or safe-area change is never returned — `resolve(newInputs)` computes from the new inputs and the store records the invalidation reason. This is the contract the fix relies on, not a restatement of determinism | module does not exist |
| R3 | `apps/mobile/src/features/chat/model/thread-menu-actions.test.ts` | `buildThreadMenuActions()` returns ordered rows with unread markers and word-boundary truncation capped at 34 characters + `…`, for 0, 1, and 20+ tasks. It is a pure builder: no open state, no snapshot behaviour | logic lives inside the hook; no pure function exists |
| R4 | `apps/mobile/src/shared/components/premount-state.test.ts` | state machine `closed-premounted → opening → open → closing`; `show()` while open is a no-op; a second `show()` during opening measures once; the action snapshot is taken at open, stays reference-equal until close, and is re-taken on the next open | module does not exist |
| R5 | `apps/mobile/src/features/chat/components/chat-thread-menu-wiring.test.ts` | `chat-header.tsx` imports the chat-scoped wrapper and the Android wrapper forwards `premount` plus the open/close callbacks. It does **not** assert that `MenuView` disappears: the header keeps two other `MenuView` uses (more button, actions menu), so that assertion would be unsatisfiable | today the header imports only the shared `MenuView` |

Red is proven by running the suite before implementation and pasting the failing output into the MR.

## 2. Regression tests (must stay green)

| ID | Asserts |
| --- | --- |
| G1 | `buildThreadMenuActions()` fixture for a fixed task set matches the current menu rows (order, labels, icons, dividers) |
| G2 | `createPlacementStore()` returns the same placement for the same inputs twice in a row (no accidental state leak between chats) |

Every other former "regression test" (single press opens once, back closes, 20+ rows render) is a **component fact** and moves to the manual procedure, because no unit runner can execute it here.

## 3. Manual procedure (physical device)

Setup: release build installed, `adb` access, one chat with several threads and one with 20+.

| Step | Check |
| --- | --- |
| M1 | Single tap opens the menu once; no second tap; no double-open on rapid double tap |
| M2 | 20+ threads: every row present with title and unread marker |
| M3 | Back closes the menu and does not navigate; repeat 50 times, then confirm the menu still opens and back still works |
| M4 | **P9 closed state** — with the menu closed: `adb shell uiautomator dump /sdcard/ui.xml && adb exec-out cat /sdcard/ui.xml`, then **diff that dump against the same screen on a build without `premount`** (or before the change). Compare **text nodes and content descriptions only**; ignore timestamps, view ids, and empty container nodes that the pre-mounted `Menu` wrapper adds. Do not assert "no thread title": the header legitimately shows the active thread's name, and inside a thread that name is also a menu row. Without a baseline build, use the secondary check instead: titles of threads other than the active one must be absent, and menu-only labels (new thread, all threads, agent info) must be absent. Record that run as secondary evidence and state whether it was taken in the main chat or inside a thread. |
| M5 | **P9 portal cost** — dev build with a temporary `__DEV__` render counter around the `Menu.Content` children. With the menu closed, **force a header re-render** (toggle a read state, or wait for one refetch), then assert the counter did not increase; log the counter on unmount to prove the children were released. Record the numbers around one open/close. If the counter increases while closed, the design is rejected. Remove the counter (or keep it `__DEV__`-guarded) before merge. |
| M6 | Timing runs per §4, 20 runs per case |

## 4. Timing protocol

- Device: the slowest supported Android phone the owner has. Record model, Android version, refresh rate, charging state.
- Build: release build from source at the commit under test. No dev build, no Metro, no emulator.
- Runs: 20 per case, first run after install discarded.
- Cases: first open, subsequent open, 20+ threads, chat open, memory after 50 cycles, long-list memory (task list with 50 rows).
- Source: #71 `thread_menu_opened` when available; otherwise Perfetto frame traces. State which source was used.

## 5. Pass / fail

| ID | Check | Pass condition |
| --- | --- | --- |
| P1 | first open | p95 < 100 ms |
| P2 | subsequent open | p95 < 50 ms (absolute) |
| P3 | first vs subsequent gap | ≤ 30 ms (reported in addition, never instead) |
| P4 | 20+ threads | P1 budget met, every row present |
| P5 | chat open | p95 ≤ baseline p95 + max(16 ms, 5 %) |
| P6 | memory, chat | no growth beyond one mounted menu after 50 cycles |
| P7 | memory, long list | over three runs, no run exceeds the baseline by more than 5 MB (proposed threshold; confirm against the first three baseline runs and record the number in the sheet) |
| P8 | appearance | identical rows, order, icons, dividers (G1 + screenshots) |
| P9 | closed pre-mounted menu | no portal children while closed (M5), and the closed dump matches the `premount`-off baseline apart from timestamps, view ids, and empty containers; without a baseline, no title of a thread other than the active one and no menu-only label (M4, secondary evidence) |
| P10 | accessibility labels | folded into the M4 diff: labels and content descriptions appear as text and content-desc entries, so a changed label shows up as a diff line against the baseline build |

P5, P7, and P9 are hard gates: failing any blocks merge even if P1–P3 pass. A P9 failure rejects the design rather than patching it.

## 6. Evidence to keep
Filled sheet for both builds, failing-then-passing test output, the M4 closed-dump diff, the M5 render-counter numbers, trace file names and commands, screenshot pair, resolved `heroui-native` version.

## 7. Runner note
No `adlc` CLI exists in this environment, so the harness runs manually: the engineer runs the commands, records numbers in `docs/perf/thread-menu.md`, and the MR reviewer checks every row is filled.
