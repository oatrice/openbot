# ADLC Context Layer — Thread menu first open

## Tool inventory and permissions

| Tool | Permission | Why |
| --- | --- | --- |
| Read repository files | allowed | verify anchors before and during implementation |
| `git worktree add/remove` | allowed | isolate this branch from the main working tree |
| `git commit` on `adlc/70-thread-menu` | allowed | the branch carries docs only |
| Write `apps/mobile/**` | **not this agent** | code is owned by the Head of Engineering |
| Push to `nightly-labs/openbot` | forbidden | upstream changes go through #75 and a signed CLA |
| Install a dependency | forbidden | the plan avoids new dependencies by extracting pure logic |
| Read the owner's phone or device | forbidden | measurement is run by the owner |

## Verified code facts (at `9dc80845b2`)

- `apps/mobile/src/shared/components/menu-view.android.tsx` — `MenuView` holds `mounted` (211) and `pendingOpen` (212); `open()` (213-220) sets `pendingOpen` then `setMounted(true)`; `OpenedMenu.open()` (307-319) calls `anchor.current.measureInWindow(...)` (313) and only then `trigger.current?.open()` (317); `room` is component state (293) set only inside `open()` (316) and read at 358; `MenuItem` renders one icon (190). **38 `<MenuView>` instantiations across 45 importing files**, including `features/servers/components/task-list-row.tsx:134` and `features/chat/components/chat-message-list.tsx:1495`.
- `apps/mobile/src/shared/components/menu-view.tsx:1` — verbatim re-export of `@expo/ui/community/menu`. This is the iOS/web path and the reason a new prop cannot be added to the public type.
- `apps/mobile/src/features/chat/components/chat-header.tsx:284-304` — the title pill wraps `{identity}` in `MenuView`.
- `apps/mobile/src/features/chat/components/chat-thread-menu.ts` — `useChatThreadMenu` emits one row per open task (`tasks.map`, 84-91); titles are truncated at a word boundary capped at 34 characters plus `…` (`MENU_TITLE_LENGTH`, 16-23).
- `apps/mobile/src/features/chat/components/use-open-agent-tasks.ts:22-29` — React Query; returns the shared `NO_TASKS` constant when `data` is undefined, so a failed refetch collapses the list to zero rows.
- `apps/mobile/src/features/chat/components/use-agent-thread-reads.ts:26-33` — `staleTime: 0`, and a fresh `Map` per data change, so `actions` identity churns.
- Upstream origin of the lazy mount: `7614669c90 Make the mobile app faster and keep it connected on Android; fix the iOS build (#2948)`; its body includes "Mount the Android menu only when it first opens."
- Method precedent: `apps/mobile/CAMERA-PERFORMANCE.md`.
- Measurement sheet: `docs/perf/thread-menu.md` lives on branch `perf/70-thread-menu-first-open` (MR !51), commit `78b6cfa989`. **It is not on this branch** and must be merged before Phase 4; until then this plan describes the protocol itself.

## Test infrastructure facts (drive the plan)

- `vitest.config.ts` defines two projects. The `node` project (`environment: "node"`) includes `apps/mobile/src/**/*.test.ts` (line 32). The `renderer` project includes only `src/renderer/**/*.test.tsx` and `**/*.dom.test.ts`.
- No vitest project collects `apps/mobile/**/*.test.tsx`.
- No React Native renderer or Testing Library exists in the workspace; `intent.md` forbids adding one.
- Consequence: every Red test in this plan must be a pure `.ts` module test under `apps/mobile/src/**`, next to existing examples such as `apps/mobile/src/features/chat/model/composer-drafts.test.ts`.
- `vitest.config.ts` defines **no** `resolve.alias`, so a test cannot import through the app's `@/…` alias; test files must use relative imports.
- Platform resolution: Metro picks `*.android.tsx` at bundle time, while `tsc` resolves the base `.tsx` file (no `moduleSuffixes` in `apps/mobile/tsconfig.json`). Any platform pair must export an identical props type.

## Quality gates that actually cover this change

| Gate | Command | Covers |
| --- | --- | --- |
| Types | `bun run mobile:typecheck` (→ `typecheck:mobile`) | the mobile package |
| Lint | `bun run mobile:lint` | the mobile package |
| Unit tests | `bun run test:desktop` (vitest, both projects; the mobile files run in the `node` project) | every `apps/mobile/src/**/*.test.ts` |
| Repository check | `bun run check` | desktop/API only — **does not typecheck mobile** |
| Delivery | `bun run mobile:ota:rollout -- --platform android --rollout <1-100>` / `bun run mobile:ota:rollback -- --platform android` | staged rollout and rollback (`dispatch` requires `--platform ios\|android\|all`) |

## Dependency pinning

`heroui-native` is declared as `^1.0.11` (`apps/mobile/package.json:98`). The resolved version in the lockfile must be recorded in the implementation MR, because closed-portal rendering and accessibility behaviour are assumptions about that library and can change inside the caret range.

## Drift rules

- Anchors above are valid for 7 days. Re-read the file before editing.
- If `menu-view.android.tsx` changes lifecycle shape or the menu library changes, stop and re-open the design instead of patching around it.
- If #71 lands first, take measurement from `thread_menu_opened`; state the source in the report.

## Budgets

- No model tokens in the hot path; the change is deterministic.
- Measurement cost: 20 runs per case, one device, one build mode. No cloud device spend without an approved cost gate.
- Docs phase (this branch): one working session.
