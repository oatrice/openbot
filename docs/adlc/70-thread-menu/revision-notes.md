# Revision notes — response to `review.md`

Review verdict: REVISION_REQUIRED (5 High, 10 Medium, 3 Low). Every item below is addressed in the revised documents.

## High

**A-01 — scoping.** Adopted header-only opt-in. `intent.md` records the decision and the blast radius; `spec.md` has a design-seam table naming the new chat-scoped wrapper, the optional `premount` flag defaulting to off, and the untouched iOS re-export; `context_layer.md` lists the 38 call sites and the 45 importing files. The DO-NOT-TOUCH list now says every other Android menu keeps today's lazy mount.

**A-02 — no Red test.** The Red set is replaced by tests against modules that do not exist yet (`menu-placement.ts`, `thread-menu-actions.ts`, `premount-state.ts`, plus the wiring guard added in revision 2). The old A1/A4/A6 no longer appear as Red tests: single-press and back behaviour moved to the manual procedure, and row rendering became a pure fixture.

**A-03 — self-comparing metric.** "First open" and "subsequent open" are now defined by session and event ordinal, not React mount state, and every budget is absolute (100 ms / 50 ms) with the gap reported only as a supplementary number.

**A-04 — no test collector.** Every test is now a pure `.ts` module test under `apps/mobile/src/**`, collected by the existing node vitest project. No dependency is added, so the intent's no-new-dependency rule holds.

**A-05 — weak gate.** Gates are now `bun run mobile:typecheck`, `bun run mobile:lint`, `bun run test:desktop`; `bun run check` is described accurately as desktop/API only.

## Medium

**A-06 — seam.** `chat-thread-menu-view.tsx` (iOS/web, plain `@expo/ui`) and `chat-thread-menu-view.android.tsx` (forwards the flag). The third-party type is untouched.

**A-07 — stale placement.** Placement is a pure function of window height, insets, and the anchor rectangle, with an explicit invalidation contract and two tests (rotation, safe-area change). Missing data yields the documented default, corrected on the next layout.

**A-08 — contradiction.** The tap-path fallback sentence is deleted. Invariant: the tap path never measures.

**A-09 — rows under an open menu.** The action list is snapshotted at open and frozen until close; the offline/refetch case is in the behaviour rules.

**A-10 — double tap.** Guarded by the `premount-state` machine; the double-tap case is a Red test (R4).

**A-11 — closed portal.** Made a hard gate (P9): no portal content, no accessibility nodes. If the library renders content while closed, the design is rejected rather than budgeted, and the resolved `heroui-native` version must be recorded in the MR.

**A-12 — missing sheet.** Every reference now says the sheet lives on `perf/70-thread-menu-first-open` (MR !51, `78b6cfa989`) and must be merged before Phase 4. Plan 0.1 makes that an explicit first task.

**A-13 — scope creep.** US5 (back handling) and US6 (reduced motion) are removed from spec, plan, and harness, and filed as #76.

**A-14 — kill switch.** OTA staged rollout 5% → 25% → 100% with the rollback command, plus a long-list memory check (P7).

**A-15 — sheet gate wording.** Noted as an action for the engineer on the sheet branch: "no *merge* before the baseline row is filled". This branch does not edit another branch's file.

## Low

**A-16 — truncation.** Described as word-boundary truncation capped at 34 characters plus `…`.
**A-17 — undefined budget.** Chat-open budget is now numeric: baseline p95 + max(16 ms, 5 %).

## Not adopted

None. One item was narrowed: A-11's "or budget it" was declined; a closed menu that renders content is a design rejection, because a budget would hide a memory and accessibility regression in 38 call sites.

---

# Revision 2 — response to the second review

Verdict was REVISION_REQUIRED with two High items still open.

**N1 (High) — R2 proved determinism, not invalidation.** Replaced with a placement **store**: `measure(inputs)`, `resolve(currentInputs)`, `invalidate(reason)`. The test now asserts that a value measured for other inputs is never returned after a rotation or a safe-area change. The stored-placement risk lives in component state today (`menu-view.android.tsx:293,316`), so the store is where the contract has to be testable.

**N2 (High) — P9 had no procedure.** Added `eval_harness.md` §3 M4 and M5: an `uiautomator` dump pair (closed must contain no thread title, open must contain them as a positive control) and a React DevTools commit count proving no `Menu.Content` children mount while closed. `plan.md` 3.3 now calls that procedure by name, and the spec's acceptance row points at it.

Medium items from the same review:
- **Un-runnable component tests.** G1/G2 were component facts with no paths; they are now either pure fixtures (row fixture, store determinism) or moved to the manual procedure (M1–M3).
- **Wrapper ownership and callback forwarding.** `plan.md` 2.2 now specifies that the Android wrapper forwards `premount` plus `onOpenMenu`/`onCloseMenu`, and that both platform files export the same props type.
- **Wiring.** New Red test R5 (plan 1.5): the header imports the wrapper, and the Android wrapper forwards the flag — a change that is written but never wired now fails a test.
- **No alias in vitest.** Tests must use relative imports; stated in `context_layer.md` and plan 1.6.
- **`test:desktop` scope.** `context_layer.md` and `eval_harness.md` now say it runs both vitest projects; the mobile files land in the node project.

---

# Revision 3 — response to the third review

Verdict: REVISION_REQUIRED with one High and several Medium/Low items.

**C-01 (High) — the wiring test was unsatisfiable.** `chat-header.tsx` keeps two `MenuView` uses besides the title pill (more button at 230, actions menu at 344), and the plan deliberately keeps 37 of 38 call sites. R5 now asserts only what is true and useful: the header imports the chat-scoped wrapper, and the Android wrapper forwards `premount` plus the open/close callbacks. The "not `MenuView`" clause is gone.

**C-02 (Medium) — M5 evidence.** React DevTools commit counts do not prove what was claimed. Replaced with a temporary `__DEV__` render counter around the `Menu.Content` children: the counter must not increase between close and the next open, recorded before and after one cycle, removed or `__DEV__`-guarded before merge.

**C-03 (Medium) — `get()` bypass.** Removed. The store exposes `measure`, `resolve`, and `invalidate` only; `resolve` is the single read and must reject a value measured for other inputs.

**C-04 (Medium) — snapshot ownership.** `buildThreadMenuActions()` is now defined as a pure builder with no open state. The frozen-snapshot assertion moved to `premount-state` (R4), where the open/close lifecycle actually lives.

**C-05…C-08 (Low).** P7 now has a numeric threshold (5 MB over the baseline, marked as proposed and confirmed against the first three baseline runs); "chat interactive" is defined operationally as the first frame after the composer's first `onLayout`; the rollout command shows the `-- --rollout <n>` form; `context_layer.md` describes `test:desktop` as running both projects.

---

# Revision 4 — response to the fourth review

**D-01 (High) — M4 would reject a correct design.** The header legitimately renders the active thread's title (`chat-header.tsx:111`, `159-161`), and inside a thread that title is also a menu row, so "no thread title in the closed dump" is not a valid assertion. M4 now diffs the closed screen against a `premount`-off build (timestamps and view ids ignored), with a secondary check for other threads' titles and menu-only labels, and records whether the run is in the main chat or inside a thread. This supersedes the M4 wording in revision 2.

**D-02 (Medium) — M5 counter could stay flat with idle children.** The procedure now forces a header re-render while the menu is closed and logs the counter on unmount.

**D-03 (Medium) — rollout command missing `--platform`.** `scripts/mobile-ota.ts` requires `--platform ios|android|all` for `dispatch`, so every documented command now includes `-- --platform android`. The plan also carries the literal command.

**D-04 (Medium) — two instruments for one gate.** `plan.md` and `eval_harness.md` §6 now refer only to the `__DEV__` render counter; the "React DevTools commit count" wording is gone.

---

# Revision 5 — response to the fifth review

**E-01 (High) — the gate still carried the false-reject.** M4 was corrected but P9 (`eval_harness.md`) and the spec's acceptance row still said "no thread title in the closed accessibility dump". Both now state the M4 condition: the closed dump matches the `premount`-off baseline apart from timestamps, view ids, and empty containers; without a baseline build, no title of a thread other than the active one and no menu-only label, recorded as secondary evidence.

**E-02 (Medium) — exact-tree diff.** M4 now compares text nodes and content descriptions only, and ignores the empty container nodes the pre-mounted `Menu` wrapper adds, so a correct build cannot fail on structure.

**E-03 (Medium) — rollout command in the plan.** `plan.md` 5.2 carries the literal commands, so the revision note is now true.

**E-04 (Medium) — P10 had no procedure.** Folded into the M4 diff: accessibility labels are text nodes, so a changed label appears as a diff line against the baseline build.
