# ADLC Context Layer

## Grounding sources

- `packages/ui/src/features/conversation/ChatScrollRail.tsx` — existing rail, `onJump`, `onLoadOlder`, `NEAR_PX`, `JUMP_MS`.
- `src/renderer/src/features/conversation/stores/scroll-store.ts` — scroll state and distance-to-bottom helper.
- `src/renderer/src/features/conversation/conversation-scope.ts` — follow-latest / stick-to-latest behavior.
- GitHub issues #17512, #2506, #3328, #14869, #1386 — user-visible history of the problem.
- Mobile (`apps/mobile`) and web (`openbot.run/app`) surfaces: not yet inspected; treat as unverified.

## Tool inventory and permissions

| Area | Read | Write |
| :--- | :---: | :---: |
| `packages/ui/.../ChatScrollRail.tsx` | yes | yes, behind flag |
| `scroll-store.ts` / `conversation-scope.ts` | yes | only minimal hook, review required |
| Mobile / web chat surfaces | yes | after separate design ticket |
| API contracts, DB schema, profile format | yes | no |
| Provider CLI / native runtime scripts | yes | no |

## Context drift prevention

- Every claim about existing code must cite a file path or issue number.
- Statements from collaborators are labelled as unverified until checked in source.
- Recheck the cited files before implementation; this draft is a point-in-time snapshot.

## Token and latency budget

- No LLM tokens are consumed by this feature.
- Scroll handling must stay O(1) per event; no full-list scans on each scroll tick.
- Jump animation duration is capped by the existing `JUMP_MS` constant.

## Checkpoint

- [ ] **Stage 2 context reviewed**
