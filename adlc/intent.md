# ADLC Stage 1 — Intent

- **Feature**: Scroll-to-top / scroll-to-bottom navigation with a new-message indicator in chat
- **Repository**: `nightly-labs/openbot` (brownfield)
- **Status**: Draft — Stage 1 sign-off pending
- **Date**: 2026-11-28

## Problem

In long conversations, a reader who scrolls up loses a direct way back to the latest messages. Existing issue #17512 reports that the view jumps back to the bottom while reading history. The product already has a topic-navigation rail (`ChatScrollRail`) but no explicit top/bottom endpoints and no indicator for new agent replies that arrive while the reader is away from the bottom.

## Target users

- Anyone reading a long agent conversation on desktop, mobile, or the web app.
- Maintainers and external contributors who need a precise, implementation-neutral issue.

## Goal

Specify an additive, flag-gated enhancement that reuses the existing scroll rail, preserves the reader's position, and reports new agent replies without changing public contracts or storage.

## Decisions already settled with the requester

1. Extend `ChatScrollRail`; do not add a separate floating button system.
2. Keep the reader's position when new messages arrive; show a count instead of auto-jumping.
3. Desktop and web are in scope. Mobile is gated by a prerequisite design ticket with its own flag, tests, and rollout; no parity claim until that ticket exists.
4. "Top" means the top of the currently loaded history window plus a load-older request; repeated presses load more.
5. The new-message count includes agent replies only, and resets when the reader returns to the bottom.
6. Issue #18413 is submitted; implementation stays on a local flag-gated branch until a maintainer adds the `approved` label. No PR is opened before that label exists.

## Non-goals

- Rewriting the scroll store, virtualizer, or existing topic rail.
- Fixing #17512 or any unrelated scroll bug; this feature adds a regression test only.
- Mobile implementation in this issue; it needs its own design ticket.
- Making backend, database, or public API changes.

## Negative constraints — MUST NOT TOUCH

- `src/renderer/src/features/conversation/stores/scroll-store.ts` core follow-latest state machine
- `src/renderer/src/features/conversation/conversation-scope.ts` follow/stick logic, including the `ResizeObserver` glide; no edit is authorized for #17512
- Public API contracts, database schemas, persisted profile format
- Provider CLI integrations and native runtime packaging scripts

## Clarification gate

Closed. The remaining unknowns are recorded as open questions in the proposal, not silently assumed.

## Checkpoint

- [ ] **Stage 1 signed off by requester**
