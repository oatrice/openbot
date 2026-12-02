# ADLC Architectural Review Report — Issue #18413 (third pass)

- **Target worktree**: `/Users/oatrice/Software Project/openbot/.worktrees/review/issue-3-adlc`
- **Branch**: `review/issue-3-adlc`, HEAD `c2d2ed435` + unstaged review fixes
- **Review date**: 2026-11-29
- **Reviewer**: Adversarial system-architect sub-agent (third pass)
- **Verdict**: `APPROVED`

---

## 1. Scorecard

| Category | Score | Assessment |
| :--- | :---: | :--- |
| Scope & negative constraints | 5/5 | The `scroll-store.ts` exception is explicit and value-identical; `conversation-scope.ts` untouched; no API/IPC/schema/persisted changes; thread scope is a recorded decision with its own rulings. |
| Codebase alignment & factual accuracy | 4/5 | Every previously false claim is now correct and matches the code. Three small bookkeeping overclaims remain in `plan.md`/`red-tests.md` (see R3). |
| TDD rigor & edge cases | 4/5 | 34 cases across four files; the two regressions from the first pass have real tests. Coverage gaps are now explicitly disclosed in a "Verification limits" section. |
| Breaking changes & rollback | 5/5 | Flag default off, fail-safe read, in-memory only, `N-1` behaviour identical (constant substitution only). |
| Resource economics | 4/5 | No LLM, O(1) per scroll event, no persisted state or network on the hot path. Tally work is O(rows) per message update, inherited from the existing pattern. |

## 2. Per-claim verification

| # | Claim | Verdict |
| :-- | :--- | :--- |
| 1 | F1 fixed per surface: focus moves to composer on main/direct, stays on control on thread; eval + a11y match | **True.** `spec.md:18-22,108` and `eval_harness.md:19` now describe the per-surface rule; code confirms it: `ConversationTimeline.tsx:702-705` bumps `setComposerFocusRequest` (consumed as `editor.focus({preventScroll:true})` in `ComposerEditor.tsx:553-557`), `DirectConversation.tsx:114-117` calls `focusComposer()` on its `textarea`, and `AgentThreadView` makes no focus call. No uniform claim remains. |
| 2 | F2 provenance: author worktree named, review worktree has no `node_modules`, typecheck exit 0, biome line, "Verification limits" subsection | **True.** `plan.md:55-65`. The provenance now matches reality — this worktree has 0 `node_modules` entries — and the limits subsection discloses the stubbed rail wiring, the untested anchor guard and the stale manual check. |
| 3 | F3 checkboxes: everything except the mobile prerequisite and the two human checkpoints is `[x]` | **True as a state change**, but three labels overclaim (R3): "…and restores focus" has no test and is contradicted by the plan's own limits; "repeated load-older … does not duplicate rows" is only a callback-count stub; "rail badge and floating button are never both visible" is a helper unit test, not a rendered assertion. The #17512 test does exist (`ChatScrollRail.navigation.test.tsx:119`). |
| 4 | F5 red-tests consistency: §3 row 11, predicate table, test 22 describe append-time | **True.** `red-tests.md:24,71,146-147` match O5 at `:190`. One stale symbol name survives in test 21 (`countableAgentReply`, line 144) though that predicate no longer exists (R3). |
| 5 | F6 ADR 0001 updated: append-time rule, 48/80 interaction, discontinuous exception, per-surface focus, #17512, mobile gate | **True.** `docs/adr/0001-scroll-navigation.md:14,32,36-43`; the "Open questions" list is replaced by closed rulings. |
| 6 | F4 dead alias removed, no references anywhere | **True.** `new-message-tally.ts` no longer defines `countableAgentThreadReply`; `AgentThreadView.tsx:80,301` imports `countableTimelineMessage`; `grep` finds no code or doc reference outside the superseded review text. `context_layer.md:8` now names the shared predicate. |
| 7 | "Synthetic endpoint" wording replaced with the real mechanism | **True.** `spec.md:100` now says `ChatScrollRail` renders `ScrollEndpoints` outside `rail.shown`, "so no synthetic section is needed"; that matches `ChatScrollRail.tsx:447-455`. |

## 3. Residual risks (non-blocking)

| # | Risk | Severity | Notes |
| :-- | :--- | :---: | :--- |
| R1 | **The test/typecheck numbers are author-side only.** 2379/2379, the three typechecks and the biome run cannot be reproduced here (this worktree has no `node_modules`, and installing was out of scope). The numbers are internally consistent — 34 = 7+12+8+7 and +1 case over the prior 2378 matches the thread file growing 6 → 7 — but a dependency-hidden failure would not be caught by this review. | Medium | `plan.md:55-58`; counts re-verified with `grep -c "^\s*it("` |
| R2 | **The CSS/geometry path was never exercised after the fixes.** The manual Storybook check is honestly marked "not re-run after the fixes", so the sticky endpoint positioning (`top: calc(100% - 60px)`, `margin-bottom: -44px`) and the badge layout remain runtime-unverified. | Medium | `plan.md:59`; `scroll-rail.css` |
| R3 | **Three documentation overclaims.** (a) `plan.md:14` claims a test that "restores focus"; no focus assertion exists anywhere, and `:62` says focus is covered only by the manual check. (b) `plan.md:16` claims "repeated load-older … does not duplicate rows"; the test only counts stub callbacks, no rows are loaded. (c) `red-tests.md:144` still names the removed `countableAgentReply`. | Low | `ChatScrollRail.navigation.test.tsx:77-98`; `plan.md:62` |
| R4 | **Pre-existing test weaknesses carried forward.** The rail "repeats the load-older action" test asserts `onJump` was called 0 times, the inverse of the documented `leaveLatest()` + `onLoadOlder()` wiring, and never exercises `createChatScrollRail`; the #17512 test is low-signal because the presentational rail never scrolls the element. The underlying wiring is correct on inspection (`ChatScrollRail.tsx:195-198`). | Low | `ChatScrollRail.navigation.test.tsx:77-98,119-141` |
| R5 | **Thread go-to-oldest can cascade auto-loads.** With the reader parked at `scrollTop = 0`, each prepended page satisfies `loadOlderNearTop` again, so one press can pull several pages. This is pre-existing top-of-list behaviour, now reachable through an explicit affordance; it is bounded by `olderMessages.loading` and by history exhaustion. | Low | `AgentThreadView.tsx:348-359` |
| R6 | **A reply whose row id is replaced on completion would be missed**, not double-counted: the anchor disappears, `tallyNewMessages` keeps the count and re-anchors. Acceptable, but untested. | Low | `new-message-tally.ts:27-28` |

## 4. Verification basis

**Verified statically (this pass)**

- All seven claims, by reading the diffed files and re-grepping: no `completed agent replies only`, no `focus returns to the composer`, no `countableAgentThreadReply`, no remaining "synthetic endpoint" mechanism claim.
- `adlc validate --target .` — all five artifacts comply (ran it).
- Test case counts: `scroll-navigation.dom.test.ts` 12, `ChatScrollRail.navigation.test.tsx` 7, `new-message-tally.test.ts` 8, `AgentThreadView.scroll-navigation.test.tsx` 7 = 34.
- Behaviour of every fix from the previous passes, by code reading: 80 px tally gate (`following() || atLatest()`), append-time predicate and anchor arithmetic, go-to-oldest anchor clear + `autoLoadedFirstId` seed, list-resize re-measurement, per-surface focus.
- Protected zones: `conversation-scope.ts` untouched; `scroll-store.ts` change is a value-identical constant substitution; flag off renders no new DOM.

**Could not verify**

- The `test:desktop` run (2379), the three typecheck exits, the biome run, and the Storybook runtime check — no dependencies in this worktree and no install allowed. **The approval therefore rests on static verification and on the author-side evidence being accurate; it is not a review-side proof that the suite is green.**

## 5. Required follow-ups (non-blocking)

- [ ] Reword `plan.md:14` so the TDD claim matches the tests that exist ("jump callback fires, badge clears; focus is verified manually"), or add the focus/composer assertion.
- [ ] Reword `plan.md:16` to "load-older is invoked once per activation" (what the test asserts), or add a paging test that proves rows are not duplicated.
- [ ] Fix the stale `countableAgentReply` name in `red-tests.md:144`.
- [ ] Re-run the Storybook fixture after the fixes and, when dependencies are available in a review worktree, re-run `test:desktop` + the three typechecks so the next reviewer has review-side proof.
- [ ] Optional: assert the real top-endpoint wiring through `createChatScrollRail`, and add a DOM assertion for the go-to-oldest anchor guard.

## 6. Verdict

`APPROVED`.

Round three closes the remaining spec truth gap: the focus rule is now stated per surface and matches `ConversationTimeline`, `DirectConversation` and `AgentThreadView` exactly; the evidence block names the author worktree and admits this review worktree cannot reproduce the run; the ADR, red-test contract and spec all describe the append-time rule and the 48/80 interaction; and the dead predicate is gone with no dangling references. The architecture remains additive and reversible, the flag is fail-safe, and `adlc validate` passes. The only residual items are two over-broad task labels and one stale symbol name in a historical document, plus the fact that the green suite is author-side evidence rather than something I could execute here. None of those changes the design, the contracts, or the rollback story; they are documentation upkeep that can be done in the same PR.

- **Sign-off**: `AI Architect Sub-Agent (deepseek-v4.1-flash)`
