# ADLC Architectural Review Report — Issue #18413 (Re-review)

- **Target worktree**: `/Users/oatrice/Software Project/openbot/.worktrees/review/issue-18413-arch`
- **Branch**: `review/issue-18413-arch` (verified via `git branch --show-current`)
- **Review date**: 2026-11-28
- **Reviewer**: AI Architect (adversarial re-review after revisions)
- **Verdict**: `APPROVED`

---

## 1. Executive summary & scorecard

| Category | Score | Assessment |
| :--- | :---: | :--- |
| Architecture & modularity | 5/5 | Additive rail extension; endpoints decoupled from section count; mobile scoped out cleanly |
| Codebase alignment | 4/5 | Desktop SolidJS rail verified; mobile gated by prerequisite ticket (no false parity claim) |
| TDD & test edge cases | 4/5 | All prior gaps now have explicit tests; #17512 regression test added |
| Blast radius & safety | 5/5 | No API/DB changes; flag fallback defined; protected files untouched; #17512 out of scope |
| Resource & token economics | 5/5 | No tokens; O(1) per scroll event; animation capped at JUMP_MS |

## 2. Verification of revisions (all three blocking findings resolved)

- **BF-1 (MIN_SECTIONS gate)** — RESOLVED. `spec.md` US2 now requires endpoints to render whenever `lastScroll > 0`, independent of `sections.length` and `MIN_SECTIONS = 2`, with a synthetic endpoint when the topic list has fewer than two sections. `plan.md` TDD red includes "endpoints render when lastScroll > 0 even with one section". Confirmed in source: `ChatScrollRail.tsx` line 232 gates `shown` on `sections.length < MIN_SECTIONS` (currently 2), so the implementation must bypass this for endpoints — spec correctly identifies the required change.
- **BF-2 (mobile parity)** — RESOLVED. `spec.md` US5 gates mobile behind a prerequisite design ticket; `intent.md` decision 3 removes the parity claim; `plan.md` adds a prerequisite ticket with mobile flag/tests/rollout gate. Confirmed in source: `chat-view.tsx` renders only a single ArrowDown scroll-to-latest button with no count badge, and `use-chat-motion.ts` exposes no `newMessageCount`/`clearNewMessages`. Mobile is correctly scoped out.
- **BF-3 (#17512 scope)** — RESOLVED. `spec.md` Out of scope and `intent.md` Non-goals state #17512 is separate with a regression test only and no glide edit in `conversation-scope.ts`. Confirmed in source: the `ResizeObserver` glide (`glideConversationBottom` when `stickToLatest`) lives in `conversation-scope.ts`, which the negative constraints protect. The feature cannot fix #17512 without violating its own constraints; scoping it out is correct.

## 3. All eight rulings verified in updated docs

1. Hysteresis enter 80 px / exit 120 px — `spec.md` Interaction contract + US3. ✓
2. Mobile flag same logical key, default false, fallback false — `plan.md` Deployment & rollback + ADR 0001. ✓
3. Discontinuous load reuses `onLoadOlder` (top) and `onLoadLatest`+`scrollToLatestMessage` (bottom) — `spec.md` Interaction contract + eval scenario 10. ✓
4. Mutual exclusivity rail badge vs floating button — `spec.md` Interaction contract + plan TDD test. ✓
5. Streaming trigger counts completed agent replies only — `spec.md` Interaction contract + US3 + eval scenario 4. ✓
6. #17512 separate with regression test only — `spec.md` Out of scope + eval scenario 15. ✓
7. Jump ownership top→`leaveLatest()`+`onLoadOlder()`, bottom→`setStickToLatest(true)`+`scrollToLatestMessage`+`clearNewMessages()` — `spec.md` US1/US2 + Interaction contract. ✓
8. Badge overflow cap `99+` — `spec.md` Interaction contract + eval scenario 14. ✓

## 4. Remaining non-blocking items (do not block implementation)

- NF-1 (carried) — `updateScrollFade` in `scroll-store.ts` and `DirectConversation.tsx` use a hardcoded `remaining > 80` / `remaining <= 80` instead of the shared constant. Spec now requires "updateScrollFade must use the same constant"; implementation must honor this. Non-blocking because the spec already mandates it.
- NF-2 (carried) — `countableTimelineMessage` (desktop/web, excludes thinking/plan/subagents/memory-changes/silent/routine-quiet) vs `message.senderMemberId !== currentMemberId` (DirectConversation) vs unverified mobile predicate. Desktop/web alignment is acceptable (DirectConversation has no thinking rows). Mobile predicate remains gated by the prerequisite ticket. Non-blocking.
- NF-3 (resolved) — unit tests for `ChatScrollRail` now listed in plan TDD red.
- NF-4 (resolved) — rAF cancellation on user input now in eval scenario 15 and plan.
- Minor precision note — "completed agent replies only" counts on row append (where `countableTimelineMessage` becomes true), not strictly after stream completion. Streaming deltas do not create new rows, so the count increments once per reply. The spec's intent is satisfied; implementation should not add a "completed" state gate that would delay the count beyond row append. Non-blocking clarification for the implementer.

## 5. Source verification (re-confirmed)

| File | Verified | Notes |
| :--- | :---: | :--- |
| `packages/ui/src/features/conversation/ChatScrollRail.tsx` | yes | `MIN_SECTIONS = 2`, gate at line 232, `NEAR_PX = 80`, `JUMP_MS = 450`, `onJump`/`onLoadOlder` confirmed |
| `src/renderer/src/features/conversation/stores/scroll-store.ts` | yes | `newMessageCount`, `tallyNewMessages`, `countableTimelineMessage`, `jumpToLatestMessage`, hardcoded 80 threshold (NF-1) |
| `packages/ui/src/features/conversation/new-message-tally.ts` | yes | `anchorNewMessages`, `tallyNewMessages`, `countableTimelineMessage` |
| `src/renderer/src/features/conversation/ConversationTimeline.tsx` | yes | rail wiring, `onJump → setStickToLatest(false)`, floating button fallback |
| `packages/ui/src/features/conversation/DirectConversation.tsx` | yes | rail wiring, `countable: senderMemberId !== currentMemberId`, floating button |
| `packages/ui/src/features/conversation/MessageNavigation.tsx` | yes | `ScrollToLatestButton` shows count + dismiss |
| `apps/mobile/src/features/chat/components/chat-view.tsx` | yes (git show) | single ArrowDown button, no count badge (BF-2 basis) |
| `apps/mobile/src/features/chat/components/use-chat-motion.ts` | yes (git show) | no `newMessageCount`/`clearNewMessages` (BF-2 basis) |

## 6. Verdict

`APPROVED`. All three blocking findings are resolved in the updated docs, all eight rulings are written into `spec.md`, `plan.md`, `eval_harness.md`, and `ADR 0001`, and the remaining items are non-blocking refinements already mandated by the spec. Implementation may start on the desktop/web scope behind the flag. Mobile remains gated by its prerequisite design ticket.

- **Sign-off**: AI Architect re-review pass — implementation authorized for desktop/web scope only. Plan checkpoint "Reviewed by AI Architect" checked below.
