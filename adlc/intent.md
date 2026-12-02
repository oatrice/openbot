# ADLC Stage 1 — Intent

- **Feature**: Scroll-to-top / scroll-to-bottom navigation with a new-message indicator in chat, including thread surfaces
- **Repository**: `nightly-labs/openbot` (brownfield); working tracker `oatricedev/openbot` (GitLab) issue #3
- **Upstream issue**: `nightly-labs/openbot#18413`; related: `#17512`, `#18956`
- **Status**: Draft — Stage 1 sign-off pending
- **Date**: 2026-11-28, thread scope added 2026-11-29, revised after adversarial review 2026-11-29

## 1. Problem Statement & Outcome

In long conversations, a reader who scrolls up loses a direct way back to the latest messages. Existing issue #17512 reports that the view jumps back to the bottom while reading history. The product already has a topic-navigation rail (`ChatScrollRail`) but no explicit top/bottom endpoints and no indicator for new agent replies that arrive while the reader is away from the bottom. Thread views are worse: they render `ScrollToLatestButton` only when `newerMessages` pagination exists, so a long single-page thread has no way back to the newest reply at all (see upstream #18956).

**Outcome**: on the main conversation and on thread surfaces, a reader can move to the newest or oldest loaded message in one action, and sees how many agent replies arrived while they were scrolled up, without the view moving on its own.

## 2. Context & Business Rules

### Target users

- Anyone reading a long agent conversation on desktop or the web app.
- Thread readers (full thread and side thread panel) who scroll into history.
- Maintainers and external contributors who need a precise, implementation-neutral issue.

### Decisions already settled with the requester

1. Extend `ChatScrollRail`; do not add a separate floating button system.
2. Keep the reader's position when new messages arrive; show a count instead of auto-jumping.
3. Desktop and web are in scope. Mobile is gated by a prerequisite design ticket with its own flag, tests, and rollout; no parity claim until that ticket exists.
4. "Top" means the top of the currently loaded history window plus a load-older request; repeated presses load more.
5. The new-message count includes agent replies only, and resets when the reader returns to the bottom.
6. Issue #18413 is submitted; implementation stays on a local flag-gated branch until a maintainer adds the `approved` label. No PR is opened before that label exists.
7. Thread surfaces (`AgentThreadView`, full thread and side thread) are in scope after a code check on 2026-11-29 confirmed they lack any "go to latest" affordance without `newerMessages` pagination. They keep their own scroll owner; only the shared endpoint component and tally helpers are reused.

### Non-goals

- Rewriting the scroll store, virtualizer, or existing topic rail.
- Fixing #17512 or any unrelated scroll bug; this feature adds a regression test only.
- Mobile implementation in this issue; it needs its own design ticket.
- Making backend, database, or public API changes.

## 3. Permission Boundaries & Constraints

### MUST NOT TOUCH

- `src/renderer/src/features/conversation/stores/scroll-store.ts` core follow-latest state machine, **with one recorded exception (2026-11-29)**: `updateScrollFade` now imports `NEAR_ENTER_PX` from `scroll-navigation.ts` instead of a hardcoded `80`. The value is identical and no state, ordering, or contract changed; the exception exists to satisfy architect finding NF-1 (one shared near-bottom constant). Any further edit to this file needs a new review.
- `src/renderer/src/features/conversation/conversation-scope.ts` follow/stick logic, including the `ResizeObserver` glide; no edit is authorized for #17512.
- Public API contracts, database schemas, persisted profile format.
- Provider CLI integrations and native runtime packaging scripts.

### Write permissions

- Behind the feature flag only: `packages/ui/src/features/conversation/{ScrollEndpoints.tsx, scroll-navigation.ts, new-message-tally.ts, ChatScrollRail.tsx, threads/AgentThreadView.tsx, MessageNavigation.tsx}` and their tests.
- i18n: additive `en` keys only.

### Clarification gate

Closed. The remaining unknowns are recorded as open questions in the proposal, not silently assumed.

## 4. Evidence for Next Step

- Upstream issue nightly-labs/openbot#18413 exists and is open; the maintainer `approved` label is still missing.
- Working tracker: GitLab `oatricedev/openbot` issue #3; draft MR !1 carries the commits.
- Code reality checked on 2026-11-29: `MIN_SECTIONS = 2` in `ChatScrollRail.tsx`, `STICK_DISTANCE = 48` and the `atEnd` follow logic in `AgentThreadView.tsx`, `NEAR_ENTER_PX = 80` / `NEAR_EXIT_PX = 120` / `NEW_MESSAGE_BADGE_CAP = 99` in `scroll-navigation.ts`, flag key `openbot:chat-scroll-navigation` (default off).
- Test evidence: `src/renderer/src/features/conversation/{ChatScrollRail.navigation.test.tsx, scroll-navigation.dom.test.ts, new-message-tally.test.ts, threads/AgentThreadView.scroll-navigation.test.tsx}` — 34 cases.
- Related upstream report #18956 (side thread keeps jumping to the top) shows the thread surface matters beyond this feature.

## Checkpoint

- [ ] **Stage 1 signed off by requester**
