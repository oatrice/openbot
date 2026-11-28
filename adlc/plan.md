# ADLC Stage 3 — Plan

## Task sequence

### TDD Red
- [ ] Test: indicator stays hidden near bottom and appears only after leaving the threshold.
- [ ] Test: agent reply while scrolled up increments the count; user-authored message does not.
- [ ] Test: jumping to latest clears the count and restores focus to the composer.
- [ ] Test: flag disabled/unreachable renders the old rail only.
- [ ] Test: repeated load-older from the top endpoint does not duplicate rows.

### Core Green
- [ ] Add top/bottom endpoints to `ChatScrollRail` behind a feature flag.
- [ ] Add an in-memory new-agent-message counter with hysteresis on the near-bottom threshold.
- [ ] Wire the top endpoint to the existing `onLoadOlder` callback.

### Integration
- [ ] Verify the indicator does not reintroduce the #17512 jump.
- [ ] Add keyboard labels and reduced-motion behavior.
- [ ] Add equivalent behavior contract for mobile and web after their surfaces are inspected.

### Polish
- [ ] Document the flag, default, fallback, and rollback in the public proposal.
- [ ] Export the final issue body from the approved spec.

## Impact and risk analysis

- Breaking changes: none intended; no API or storage changes.
- Blast radius: chat renderer and shared UI package; flag limits exposure.
- Rollback: disable the flag, then revert the commit if needed; no data cleanup.
- Risk: mobile/web implementation may not be able to reuse the SolidJS rail — research ticket required before promising parity.

## Deployment & rollback checklist

1. **Flag strategy:** localStorage key `openbot:chat-scroll-navigation`, default off. Missing key or read failure means off, so the existing topic rail and floating `ScrollToLatestButton` are the only behavior. Mobile uses its own gate with the same default and fallback.
2. **Compatibility impact:** no API, schema, IPC, or persisted-state changes; `N-1` clients need no coordinated update. The rail badge and the existing floating button are mutually exclusive while the flag is on.
3. **Rollback procedure:** disable the flag to restore previous behavior immediately; revert the commit if needed; no data cleanup, migration, or backfill. Mobile rolls back independently under its own flag.
4. **Release gate:** no PR before the maintainer adds `approved` to issue #18413; internal verification runs on the local feature branch only.

## Parallel allocation

| Role | Owns |
| :--- | :--- |
| Architect | `spec.md`, `context_layer.md` |
| Reviewer | `adlc/review.md`, checkpoint toggle |
| TDD Red | failing tests from the list above |
| Core Dev | rail endpoints and counter, flag-guarded |
| QA & Eval | scenario matrix in `eval_harness.md` |

## Checkpoints

- [ ] **Reviewed by AI Architect** (Verdict: REVISION_REQUIRED — see `adlc/review.md`)
- [ ] **Checkpoint 1 (Human Lead Approval)**
- [ ] **Checkpoint 2 (Implementation start — no code until approved)**

## Guard

Run `adlc guard` before any commit; protected files listed in `intent.md` must remain untouched.
