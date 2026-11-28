# ADLC Stage 4 — Evaluation Harness

## Deterministic gates

- `bun run typecheck:renderer` and `bun run typecheck:node` — must pass (there is no `typecheck:desktop` script; `desktop:typecheck` is an aggregate alias).
- `bun run test:desktop` — must pass, including the new rail tests.
- `bun run lint` — must pass.
- `adlc verify --target <worktree>` — artifacts complete and checkpoints respected.
- `adlc eval --output eval-report.json` — report must show all scenarios below passing.

## Interaction scenario matrix

1. Long chat, reader at bottom, new completed agent reply → stays pinned, no indicator.
2. Reader scrolls beyond 120 px, agent reply arrives → position preserved, indicator = 1.
3. Reader moves back within 80 px → indicator clears.
4. Streaming delta or thinking row arrives while scrolled up → indicator unchanged.
5. Reader scrolls up and sends own message → indicator unchanged.
6. Indicator activated → jump via `setStickToLatest(true)` + `scrollToLatestMessage`, indicator cleared, focus safe.
7. Reduced motion enabled → jump is instant.
8. One-section conversation → top/bottom endpoints still render (`MIN_SECTIONS` gate bypassed).
9. Unloaded older pages → top endpoint calls `leaveLatest()` + `onLoadOlder()` once per activation.
10. Discontinuous history → bottom endpoint calls `onLoadLatest` + `scrollToLatestMessage`; no third load path.
11. Load-older fails → current window preserved, no misleading message.
12. Flag disabled or unreadable → previous rail and floating button only, no indicator.
13. Flag on → rail badge replaces floating button; never both.
14. Counter exceeds 99 → badge shows `99+`, screen reader gets full count.
15. #17512 regression → scroll-up does not jump to bottom while indicator is active; no glide edit.
16. Keyboard-only navigation → both endpoints reachable and labelled; screen reader announces the count.
17. Mobile gate → no mobile scenario passes until the prerequisite mobile design ticket exists.

## Probabilistic evaluation

Not applicable: no LLM call, summary, or generated text in scope. If added later, split into a separate probabilistic artifact with grounding ≥90%, hallucination 0%, and explicit fallback.

## Resource economics

- Zero LLM tokens on the scroll path.
- Per-event work must remain O(1).
- Animation duration capped at `JUMP_MS`; rAF loops cancel on user input.

## Checkpoint

- [ ] **Stage 4 approved after implementation**
