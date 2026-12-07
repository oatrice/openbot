# ADLC Plan — Thread menu first open (#70)

**Gate:** Checkpoint 1 must be re-signed after this revision. The owner chose C+A: the fix may be written in parallel, but merge requires real-device before/after numbers.

**Reviewed:** five adversarial rounds — A-01…A-17, N1–N2, C-01…C-08, D-01…D-04, E-01…E-04. Every item is answered in `revision-notes.md`; the verdict is in `review.md`.

## Phase 0 — Plumbing
- [ ] 0.1 Merge the measurement sheet branch `perf/70-thread-menu-first-open` (MR !51) or re-cite it, so Phase 4 writes to a file that exists on the base.
- [ ] 0.2 Land #71 first if ready (`thread_menu_opened`, `duration_ms`, `opened: first|repeat`, bucketed `threads`). Record the event name and fields in the sheet.
- [ ] 0.3 Record the resolved `heroui-native` version from the lockfile in the implementation MR.

## Phase 1 — TDD Red (pure logic, node project, must fail today)

All tests are `.ts` under `apps/mobile/src/**` so the existing node project collects them. Each item names the module it will create; on today's code the import fails, which is the Red state.

- [ ] 1.1 `shared/components/menu-placement.ts` — pure function `menuRoom({windowHeight, safeAreaTop, safeAreaBottom, anchorY, anchorHeight})` returns `{placement, maxHeight}`. Tests: flips bottom when there is more room below, top when above, clamps to the screen, and returns the documented default when an input is missing.
- [ ] 1.2 Same module — **staleness**: `createPlacementStore()` stores a placement with its inputs; `resolve(newInputs)` must never return a placement measured for other inputs. A rotation or safe-area change between mount and open returns the placement computed from the new inputs and records the invalidation reason. This is the contract the fix relies on, not a restatement of determinism.
- [ ] 1.3 `features/chat/model/thread-menu-actions.ts` — pure `buildThreadMenuActions({tasks, reads, activeId, labels, agentColor})` returns the ordered rows with unread markers and word-boundary truncation capped at 34 characters plus `…`. Tests: 0, 1, 20+ tasks; unread vs read; active vs inactive.
- [ ] 1.4 `shared/components/premount-state.ts` — pure state machine for the header menu: `closed-premounted → opening → open → closing`; `show()` while `open` is a no-op; a second `show()` during `opening` does not measure twice; `snapshot(actions)` is taken on open and released on close.
- [ ] 1.5 Add the wiring test: `chat-header.tsx` imports the chat-scoped wrapper, and the Android wrapper forwards `premount` plus the open/close callbacks. Do **not** assert that `MenuView` disappears — the header keeps two other `MenuView` uses (more button, actions menu).
- [ ] 1.6 Note in each test file that imports must be **relative**, because vitest has no `@/` alias resolver.
- [ ] 1.7 Watcher: confirm every new test fails before implementation and passes without editing the test afterwards.

Regression tests (must stay green, separate table in `eval_harness.md`): row fixture for a fixed task set, and placement-store determinism.

## Phase 2 — Core Green

**Status: complete on `117caf1f2e` (MR !58), local gates only; device gates remain in Phase 3/4.**

- [x] 2.1 Add `premount?: boolean` (default `false`) to `menu-view.android.tsx` only. Do not touch `menu-view.tsx`.
- [x] 2.2 Create the chat-scoped wrappers: `chat-thread-menu-view.tsx` (iOS/web, plain `@expo/ui`) and `chat-thread-menu-view.android.tsx` (forwards `premount`, and passes `onOpenMenu`/`onCloseMenu` through). Both files must export the **same props type**: Metro picks the `.android` file at bundle time, while `tsc` resolves the base file, so a type mismatch passes CI and fails on device.
- [x] 2.3 Use the wrapper in `chat-header.tsx` only. Verify the other 37 call sites still receive `premount` unset.
- [x] 2.4 Pre-mount the tree when the header lays out (or after the chat becomes interactive) when `premount` is on.
- [x] 2.5 Move measurement off the tap path: derive placement from the pure function on layout and dimension changes. No tap-time `measureInWindow`. Missing measurement opens with the default placement and corrects on the next layout.
- [x] 2.6 Freeze the action snapshot at open; render it unchanged until close.
- [x] 2.7 Guard `show()` with the state machine from 1.4.
- [x] 2.8 Release the mounted tree when the chat leaves the screen.

### Phase 2 evidence

- Branch `perf/70-thread-menu-premount`, commits `f34f551c2d` (Red) → `912a9074f1` (implementation) → `99f2a0c0c0` (freeze fix) → `117caf1f2e` (state driven from the view).
- Targeted vitest: 6 files / 25 tests pass; `bun run typecheck:mobile` exit 0; Biome on the 15 changed/new files: zero diagnostics, warnings included.
- `premount` default false; only `chat-header.tsx` passes it. Placement is measured on mount/layout for the premounted path; the other call sites keep measure-on-open.
- Known limitation (accepted by the Advisor): the wiring assertion checks that `premountState.open(`, `.close(` and `.settled(` appear in the view, not their order relative to `trigger.open` or the branch.

## Phase 3 — Behaviour guard

- [ ] 3.1 Screenshot comparison of the open menu before/after: same rows, order, icons, dividers.
- [ ] 3.2 Placement still flips above/below; rotation between mount and open matches a fresh measure.
- [ ] 3.3 Closed pre-mounted menu: run the P9 procedure in `eval_harness.md` §3 — M4 dumps the closed screen and diffs it against a `premount`-off build (the active thread title is legitimate; only other threads' titles and menu-only labels must be absent), and M5 uses the `__DEV__` render counter with a forced header re-render while closed. Record both as evidence. If either fails, stop: the design is rejected and the card returns to design.
- [ ] 3.4 Accessibility labels unchanged.
- [ ] 3.5 Gates: `bun run mobile:typecheck`, `bun run mobile:lint`, `bun run test:desktop`, plus `bun run check` for the repository.

## Phase 4 — Measurement (real device only)

- [ ] 4.1 Before: upstream base commit, release build, 20 runs, first and subsequent opens.
- [ ] 4.2 After: this branch, same device, build mode, and base.
- [ ] 4.3 20+ threads case for both builds.
- [ ] 4.4 Chat open p95 for both builds against the numeric budget.
- [ ] 4.5 Memory after 50 open/close cycles for both builds, in chat and on the task list (long-list guard).
- [ ] 4.6 Write results into `docs/perf/thread-menu.md` and link it from #70.

## Phase 5 — Delivery

- [ ] 5.1 Merge the code MR (engineering author, review by QA, merge by tech lead).
- [ ] 5.2 OTA staged rollout `bun run mobile:ota:rollout -- --platform android --rollout 5`, then `25`, then `100`; the rollback command `bun run mobile:ota:rollback -- --platform android` goes in the MR description.
- [ ] 5.3 If the numbers beat upstream, package them per #75.

## Risks and rollback

| Risk | Mitigation |
| --- | --- |
| Stale placement after rotation or split change | pure function + invalidation tests (1.1, 1.2); default placement when missing |
| Memory growth in 38 other menus | opt-in flag, default off; long-list memory check (4.5) |
| Closed portal cost or accessibility leak | explicit check 3.3; reject the design if it fails |
| Rows changing under an open menu | frozen snapshot (2.6) |
| Double open on rapid taps | state machine (1.4, 2.7) |
| Upstream drift in a hot file | perf-only change packaged for upstream in #75 |
| Bad release | OTA rollback (5.2); `git revert` restores behaviour, no data cleanup |

## Checkpoints
- [x] **Reviewed by AI Architect** (Verdict: APPROVED - see review.md)
- [x] **Checkpoint 1 (Human Lead Approval)** — owner approved the original plan and re-approved this revision on 2026-12-07
- [ ] **Checkpoint 2 (Merge)** — real-device numbers meet the spec

## Parallel work allowed
- Docs and measurement sheet: this branch.
- Instrumentation (#71): `feat/71-thread-menu-analytics`.
- Code fix: engineer's branch, after re-approval.
- Upstream packaging (#75): blocked on CLA and on the numbers.
