# ADLC Stage 4 — Evaluation Harness

## Deterministic Tests (SDLC Gate)

- `bun run typecheck:renderer`, `bun run typecheck:node`, `bun run typecheck:storybook` — must pass (there is no `typecheck:desktop` script; `desktop:typecheck` is an aggregate alias).
- `bun run test:desktop` — must pass, including the scroll-navigation suites.
- `bun run lint` — must pass.
- `adlc validate --target <worktree>` — artifacts complete and checkpoints respected.
- `adlc eval --output eval-report.json` — report must show all scenarios below passing.

## Interaction scenario matrix

1. Long chat, reader at bottom, new agent reply row → stays pinned, no indicator.
2. Reader scrolls beyond 120 px, reply row arrives → position preserved, indicator = 1.
3. Reader moves back within 80 px → indicator clears immediately, even before the 48 px follow threshold is crossed; scrolling up again shows no stale count.
4. Further streaming updates of the already counted reply row → count unchanged.
5. Reader scrolls up and sends own message → indicator unchanged.
6. Thinking, plan, subagent, memory and silent-answer rows appended while scrolled up → indicator unchanged.
7. Indicator activated → jump via `setStickToLatest(true)` + `scrollToLatestMessage`, indicator cleared; focus moves to the composer on the main and direct surfaces, and stays on the control on the thread surface.
8. Reduced motion enabled → jump is instant.
9. One-section conversation → top/bottom endpoints still render (`MIN_SECTIONS` gate bypassed).
10. Unloaded older pages → top endpoint calls `leaveLatest()` + `onLoadOlder()` once per activation.
11. Discontinuous history → bottom endpoint calls `onLoadLatest` + `scrollToLatestMessage`; no third load path; the floating button stays available on the main surface.
12. Load-older fails → current window preserved, no misleading message.
13. Flag disabled or unreadable → previous rail and floating button only, no indicator.
14. Flag on, continuous history → new badge shown, floating button hidden; never both.
15. Counter exceeds 99 → badge shows `99+`, screen reader gets the full count.
16. #17512 regression → scroll-up does not jump to bottom while indicator is active; no glide edit.
17. Keyboard-only navigation → both endpoints reachable and labelled; screen reader announces the count.
18. Mobile gate → no mobile scenario passes until the prerequisite mobile design ticket exists.
19. Long thread, flag on, no `newerMessages` page → both endpoints render and the bottom one reaches the newest message.
20. Thread scrolled up while a reply row is appended → thread position preserved, badge increments once.
21. Thread with older history → top endpoint loads another page, moves to the top, and does not snap back to the pre-load anchor.
22. Thread go-to-latest with `newerMessages` → loads the newer page before scrolling, badge cleared, floating button hidden.
23. Thread list grows or shrinks (message added or thread switched) → endpoint visibility re-measures and does not linger on a non-scrollable thread.

## Probabilistic Evaluation Suite (ADLC Gate)

Not applicable: no LLM call, summary, or generated text in scope. If added later, split into a separate probabilistic artifact with grounding ≥90%, hallucination 0%, and explicit fallback.

## Token Economics & Latency Guardrails

- Zero LLM tokens on the scroll path.
- Per-scroll-event work stays O(1): constant-time measurement plus a rows map; no full-list scan per tick.
- Animation duration capped by the existing `JUMP_MS = 450`; jumps resolve to `auto` under reduced motion.
- No new network, IPC, or storage writes on the hot path.

## Checkpoint

- [ ] **Stage 4 approved after implementation**
