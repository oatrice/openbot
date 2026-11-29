# ADLC Stage 3 — Plan

## Task sequence

### Prerequisite

- [ ] Mobile design ticket: verify a `countable` agent-reply predicate, flag storage, scroll-to-top endpoint, counter, tests, and rollout gate. Until it exists, mobile is out of scope and no parity is promised.

### TDD Red

- [ ] Test: endpoints render when `lastScroll > 0` even with one section (`MIN_SECTIONS = 2` must not hide them).
- [ ] Test: indicator stays hidden within 80 px, appears only after 120 px, clears on return within 80 px.
- [ ] Test: a completed agent reply while scrolled up increments the count; streaming deltas and user messages do not.
- [ ] Test: jumping to latest calls `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()`, clears the count, and restores focus.
- [ ] Test: flag disabled/unreachable renders the old rail and floating button only.
- [ ] Test: repeated load-older from the top endpoint does not duplicate rows.
- [ ] Test: #17512 regression — scroll-up does not jump to bottom while the indicator is active. No edit to the protected glide logic.
- [ ] Test: badge caps at `99+` with a full-count screen-reader label.
- [ ] Test: rail badge and floating button are never both visible while the flag is on.

### Core Green

- [ ] Add top/bottom endpoints to `ChatScrollRail` behind the feature flag, rendered independently of section count.
- [x] Mount the shared `ScrollEndpoints` in `AgentThreadView` (full thread and side thread) with a local unread-reply tally, mutual exclusivity with the floating button, and thread-specific DOM tests.
- [ ] Add the in-memory counter with 80/120 hysteresis and the shared near-bottom constant.
- [ ] Wire top endpoint to `leaveLatest()` + `onLoadOlder()` and bottom endpoint to `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()`.

### Integration

- [ ] Verify the indicator does not reintroduce #17512; regression test only, no glide edit.
- [ ] Add keyboard labels, reduced-motion behavior, and mutual exclusivity with the floating button.
- [ ] Desktop and web share the SolidJS change; mobile stays gated by the prerequisite ticket.

### Polish

- [ ] Keep the public issue free of #17512 fix claims and mobile parity claims.
- [ ] Document the flag, default, fallback, and rollback in the public proposal.

## Impact and risk analysis

- Breaking changes: none intended; no API or storage changes.
- Blast radius: chat renderer and shared UI package; flag limits exposure.
- Rollback: disable the flag, then revert the commit if needed; no data cleanup.
- Risk: mobile parity remains unverified until the prerequisite ticket lands.

## Deployment & rollback checklist

1. **Flag strategy:** localStorage key `openbot:chat-scroll-navigation`, default off. Missing key or read failure means off, so the existing topic rail and floating `ScrollToLatestButton` are the only behavior. Mobile uses the same logical key with a native store, default off, independent rollback.
2. **Compatibility impact:** no API, schema, IPC, or persisted-state changes; `N-1` clients need no coordinated update. The rail badge and floating button are mutually exclusive while the flag is on.
3. **Rollback procedure:** disable the flag to restore previous behavior immediately; revert the commit if needed; no data cleanup, migration, or backfill.
4. **Release gate:** no PR before the maintainer adds `approved` to issue #18413; mobile stays blocked by its own ticket.

## Architect rulings applied

Endpoints independent of `MIN_SECTIONS`; enter 80 px / exit 120 px hysteresis; top `leaveLatest()` + `onLoadOlder()`, bottom `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()`; rail badge replaces floating button; completed agent replies only; `99+` cap; #17512 separate with regression test only; mobile gated by prerequisite ticket.

## Parallel allocation

| Role | Owns |
| :--- | :--- |
| Architect | `spec.md`, `context_layer.md` |
| Reviewer | `adlc/review.md`, checkpoint toggle |
| TDD Red | failing tests from the list above |
| Core Dev | rail endpoints and counter, flag-guarded |
| QA & Eval | scenario matrix in `eval_harness.md` and `qa-matrix.md` |

## Checkpoints

- [x] **Reviewed by AI Architect** (Verdict: APPROVED — see `adlc/review.md`)
- [ ] **Checkpoint 1 (Human Lead Approval)**
- [ ] **Checkpoint 2 (Implementation start — no code until approved)**

## Guard

Run `adlc guard` before any commit; protected files listed in `intent.md` must remain untouched.
