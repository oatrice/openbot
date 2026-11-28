# ADLC Stage 4 — Evaluation Harness

## Deterministic gates

- `bun run typecheck:renderer` and `bun run typecheck:node` — must pass (there is no `typecheck:desktop` script; `desktop:typecheck` is an aggregate alias).
- `bun run test:desktop` — must pass, including the new rail tests.
- `bun run lint` — must pass.
- `adlc verify --target <worktree>` — artifacts complete and checkpoints respected.
- `adlc eval --output eval-report.json` — report must show all scenarios below passing.

## Interaction scenario matrix (10)

1. Long chat, reader at bottom, new agent reply → stays pinned, no indicator.
2. Reader scrolls up, agent reply arrives → position preserved, indicator = 1.
3. Reader scrolls up, sends own message → indicator unchanged.
4. Indicator activated → smooth jump to latest, indicator cleared, focus safe.
5. Reduced motion enabled → jump is instant.
6. Unloaded older pages → top endpoint loads one page per activation.
7. Load-older fails → current window preserved, no misleading message.
8. Flag disabled → previous rail only, no indicator.
9. Flag provider unreachable → same as disabled.
10. Keyboard-only navigation → both endpoints reachable and labelled.

## Probabilistic evaluation

Not applicable: no LLM call, summary, or generated text in scope. If added later, split into a separate probabilistic artifact with grounding ≥90%, hallucination 0%, and explicit fallback.

## Resource economics

- Zero LLM tokens on the scroll path.
- Per-event work must remain O(1).
- Animation duration capped at `JUMP_MS`.

## Checkpoint

- [ ] **Stage 4 approved after implementation**
