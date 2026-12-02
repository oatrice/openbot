# ADLC Stage 3 — Plan

## 1. Step-by-Step Tasks

### Prerequisite

- [ ] Mobile design ticket: verify a `countable` agent-reply predicate, flag storage, scroll-to-top endpoint, counter, tests, and rollout gate. Until it exists, mobile is out of scope and no parity is promised.

### TDD Red

- [x] Test: endpoints render when `lastScroll > 0` even with one section (`MIN_SECTIONS = 2` must not hide them).
- [x] Test: indicator stays hidden within 80 px, appears only after 120 px, clears on return within 80 px.
- [x] Test: a completed agent reply while scrolled up increments the count; streaming deltas and user messages do not.
- [x] Test: jumping to latest calls `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()` and clears the count. Focus is not asserted here: each surface keeps its existing behavior (main/direct move focus to the composer, thread leaves it on the control).
- [x] Test: flag disabled/unreachable renders the old rail and floating button only.
- [x] Test: repeated load-older requests one page per press (callback-level assertion; row de-duplication itself is not rendered in this stub).
- [x] Test: #17512 regression — scroll-up does not jump to bottom while the indicator is active. No edit to the protected glide logic.
- [x] Test: badge caps at `99+` with a full-count screen-reader label.
- [x] Test: the exclusivity helper hides the floating button on continuous history while the flag is on (unit-level helper assertion, not a rendered DOM check).
- [x] Test: thread shows no explicit endpoints while the flag is off (`AgentThreadView.scroll-navigation.test.tsx`).
- [x] Test: thread shows both endpoints with the flag on and no floating duplicate.
- [x] Test: thread go-to-latest scrolls to the bottom and clears the badge, including when the thread has no newer page.
- [x] Test: thread go-to-oldest loads older history and moves to the top.
- [x] Test: a reply row appended while streaming counts once and later streaming updates add nothing.
- [x] Test: the thread count clears inside the 80 px band even before the 48 px follow threshold is crossed, and does not resurface a stale badge.

### Core Green

- [x] Add top/bottom endpoints to `ChatScrollRail` behind the feature flag, rendered independently of section count.
- [x] Mount the shared `ScrollEndpoints` in `AgentThreadView` (full thread and side thread) with a local unread-reply tally, mutual exclusivity with the floating button, and thread-specific DOM tests.
- [x] Add the in-memory counter with 80/120 hysteresis and the shared near-bottom constant.
- [x] Wire top endpoint to `leaveLatest()` + `onLoadOlder()` and bottom endpoint to `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()`.
- [x] Align the thread tally with the shared append-time predicate (`countableTimelineMessage`) so a streaming reply is not lost when its row is anchored before completion.
- [x] Gate thread tally accumulation on the 80/120 band (`following() || atLatest()`), fixing the stale badge between 48 px and 80 px.
- [x] Clear the pre-load anchor on thread go-to-oldest so the anchor restore cannot override the requested top position.
- [x] Re-measure endpoints when the thread list resizes, not only when the scroller resizes.

### Integration

- [x] Verify the indicator does not reintroduce #17512; regression test only, no glide edit.
- [x] Add keyboard labels, reduced-motion behavior, and mutual exclusivity with the floating button.
- [x] Desktop and web share the SolidJS change; mobile stays gated by the prerequisite ticket.

### Polish

- [x] Keep the public issue free of #17512 fix claims and mobile parity claims.
- [x] Document the flag, default, fallback, and rollback in the public proposal.

## Verification evidence

Recorded 2026-11-29 on branch `feat/issue-18413-scroll-nav` (HEAD `c2d2ed435` plus the review fixes in the working tree). Provenance: every command below ran in the author worktree `.worktrees/feat/issue-18413-scroll-nav`, which has dependencies installed. The review worktree `.worktrees/review/issue-3-adlc` has no `node_modules` and cannot reproduce them; treat the numbers as author-side evidence plus this table, not as review-side proof.

- `bun run test:desktop` — 2379 tests passed, exit 0 (run at 20:16 local, after the review fixes).
- Scroll-navigation suites, 34 cases across four files: `ChatScrollRail.navigation.test.tsx` 7, `scroll-navigation.dom.test.ts` 12, `new-message-tally.test.ts` 8, `threads/AgentThreadView.scroll-navigation.test.tsx` 7.
- `bun run typecheck:renderer`, `bun run typecheck:node`, `bun run typecheck:storybook` — exit 0 for all three after the review fixes (2026-11-29, author worktree).
- `bunx biome check` on the three touched files — clean.
- Manual runtime check (recorded 2026-11-29, before the review fixes): Storybook thread fixture with 40 messages — endpoints visible, scrolling up does not bounce, "Go to latest message" reaches the end. Not re-run after the fixes.
- `adlc validate --target .` — all five artifacts pass (re-run after the revisions).

### Verification limits

- Rail tests stub `onJump` / `onLoadOlder` and do not exercise `createChatScrollRail` end to end; the renderer wiring (composer focus, `jumpToLatestMessage`) is covered only by the manual runtime check.
- The thread go-to-oldest anchor guard has no DOM assertion; it is verified by code reading (the restore branch requires a live `olderAnchor`).
- The Storybook runtime check was recorded before the review fixes and not re-run after them.

## Impact and risk analysis

- Breaking changes: none intended; no API, IPC, schema, or persisted-state changes.
- Blast radius: chat renderer and shared UI package; the flag limits exposure. `AgentThreadView` is also mounted by `TasksView`, which inherits the endpoints only when the flag is on.
- Rollback: disable the flag, then revert the commit if needed; no data cleanup.
- Risk: mobile parity remains unverified until the prerequisite ticket lands.
- Known limitation: the thread tally is in memory, so a full remount resets the count on both surfaces.

## 2. Risk & Impact

- Protected-file deviation recorded: `scroll-store.ts` received a constant substitution (`NEAR_ENTER_PX`) instead of a hardcoded `80`; value-identical, documented in `intent.md` §3, not a state-machine change.
- Interaction between the 48 px follow threshold and the 80/120 badge band is now specified and tested; previously it produced a stale badge.
- Anchor restore on prepended pages is bypassed for the explicit go-to-oldest action to honour the requested position.

## Human-in-the-loop Checkpoints

- [x] **Reviewed by AI Architect** (Verdict: APPROVED — see `adlc/review.md`)
- [ ] **Checkpoint 1 (Human Lead Approval)**
- [ ] **Checkpoint 2 (Implementation start — no code until approved)**

## Deployment & rollback checklist

1. **Flag strategy:** localStorage key `openbot:chat-scroll-navigation`, default off. Missing key or read failure means off, so the existing topic rail and floating `ScrollToLatestButton` are the only behavior. Mobile uses the same logical key with a native store, default off, independent rollback.
2. **Compatibility impact:** no API, schema, IPC, or persisted-state changes; `N-1` clients need no coordinated update. The new badge and the legacy floating button are mutually exclusive where the badge covers the load-latest path.
3. **Rollback procedure:** disable the flag to restore previous behavior immediately; revert the commit if needed; no data cleanup, migration, or backfill.
4. **Release gate:** no PR before the maintainer adds `approved` to issue #18413; work is tracked in GitLab issue #3 and reviewed in draft MR !1; mobile stays blocked by its own ticket.

## Architect rulings applied

Endpoints independent of `MIN_SECTIONS`; enter 80 px / exit 120 px hysteresis; top `leaveLatest()` + `onLoadOlder()`, bottom `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()`; new badge replaces the floating button on continuous history; one count per appended reply row; `99+` cap on the new badge; #17512 separate with regression test only; mobile gated by prerequisite ticket.

## Parallel allocation

| Role | Owns |
| :--- | :--- |
| Architect | `spec.md`, `context_layer.md` |
| Reviewer | `adlc/review.md`, checkpoint toggle |
| TDD Red | failing tests from the list above |
| Core Dev | rail endpoints and counter, flag-guarded |
| QA & Eval | scenario matrix in `eval_harness.md` and `qa-matrix.md` |

## Guard

Run `adlc guard` before any commit; protected files listed in `intent.md` must remain untouched apart from the recorded `scroll-store.ts` exception.
