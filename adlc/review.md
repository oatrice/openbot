# ADLC Architectural Review Report

- **Target workspace**: local draft in agent workspace (no feature worktree; no implementation code)
- **Branch**: n/a — draft only
- **Review date**: 2026-11-28
- **Reviewer**: adversarial architect pass over `intent.md`, `spec.md`, `plan.md`
- **Verdict**: `REVISION_REQUIRED`

---

## 1. Executive summary & scorecard

| Category | Score | Assessment |
| :--- | :---: | :--- |
| Architecture & modularity | 4/5 | Additive rail extension is well scoped; cross-surface story is vague |
| Codebase alignment | 3/5 | SolidJS rail verified; mobile/web surfaces unverified |
| TDD & test edge cases | 3/5 | Core cases covered; no test yet for #17512 regression |
| Blast radius & safety | 4/5 | No API/DB changes; flag fallback defined |
| Resource & token economics | 5/5 | No tokens and O(1) per scroll event |

## 2. Key strengths

- Reuses an existing component instead of introducing a parallel button system.
- Explicit negative constraints protect the follow-latest state machine and public contracts.
- Flag-off and provider-unreachable paths both fall back to previous behavior.

## 3. Risks, blind spots and missing edge cases

1. **[High] Cross-surface parity is asserted, not evidenced.** The intent promises desktop, mobile and web, but only the SolidJS rail was opened. `apps/mobile` and `openbot.run/app` were not inspected; do not promise a shared component.
2. **[High] Root cause of #17512 is unresolved.** The spec says the new indicator must not reintroduce the jump, but does not state whether the existing jump is fixed in this effort or tracked separately.
3. **[Medium] Flag semantics are undecided.** `plan.md` names no concrete flag key or default state, so the fallback cannot be verified in CI.
4. **[Medium] Threshold hysteresis is described but not specified.** `NEAR_PX = 80` is verified in source, but the hysteresis band is undefined.
5. **[Low] Mattermost-style wording risk.** The public issue body must avoid internal team names and internal decision history.

## 4. Required action items

- [ ] Add a research ticket for mobile/web scroll surfaces before claiming parity.
- [ ] Decide whether #17512 is in scope or a linked follow-up; record the decision in `intent.md`.
- [ ] Fix flag key, default state and fallback in `spec.md` and `plan.md`.
- [ ] Specify the hysteresis band numerically (e.g. enter at 80 px, exit at 120 px) or state that a single threshold is acceptable.
- [ ] Keep the public proposal free of internal organization names and reviewer notes.

## 5. Architectural verdict

- **Status**: `REVISION_REQUIRED`
- **Sign-off**: AI Architect review pass — draft stage; no implementation authorized
