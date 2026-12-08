# ADLC Architectural Review Report

- **Target Worktree**: `/data/OpenBot/Shared/worktrees/openbot-local-remove`
- **Branch**: `feat/95-remove-local-server` (base `gitlab/main` at `dde81f8f66`)
- **Review Date**: 2026-12-08 (fourth pass, fresh context)
- **Reviewer**: `adlc-doc-reviewer`; no authorship of these documents
- **Verdict**: **APPROVED**

## 1. Executive Summary & Scorecard

The blocker is closed correctly rather than papered over. Reusing `error.remote.localServerRemove` removes the i18n surface entirely, and I verified the three things that mattered: the key exists at `packages/i18n/src/messages/en/error/remote.ts:74` ("The local server cannot be removed."), it is reachable through `sourceText` (`source.ts:19` imports `errorRemote`, `:43` spreads it into the source catalogue), and it is already translated — the base `i18n:check` run does not report it as untranslated or unused, and it is absent from `packages/i18n/untranslated.json`. Removing the i18n gate is therefore justified by fact, not convenience: no i18n file changes, and the base commit exits 1 with the 19 pre-existing failures the plan cites (`eval_harness.md:23`; I reproduced the count).

The rest of the pass-2 items are closed against the text and the code. `#emitChanged()` is placed where the existing path places it (`remote-server-manager.ts:1266-1268`), the restore path now matches the component tree (`ServerMenu.tsx:384`, and `AddServerOverlay.tsx` contains no hidden list), the predicates are `server.kind === "local" && server.role === null`, and the new branch is explicitly inserted before the `#accountHidden` check at `remote-server-manager.ts:1262`. The unconfigured-only scope still satisfies every user story, and rollback remains a plain revert because no account flag is written.

What remains is one stale permission row and three low-severity notes, none of which changes the architecture or the verification story.

| Dimension | Score (1-5) | Assessment |
| :--- | :---: | :--- |
| Architecture & Modularity | 5 | One shared guard for read and write, additive state, unconfigured-only branch that leaves the configured path structurally untouched. |
| Codebase Alignment | 4 | Every claim re-checked holds, including the key's translation state and the restore location. One stale row in the context layer's permission table. |
| TDD & Test Edge Cases | 4 | Red set genuinely Red and collected, refusal tested, manager exclusion honest. The `serverNotFound` fallback and the active-hidden restore corner are manual only. |
| Blast Radius & Safety | 4 | Rollback true, no account write, migration once per launch, change event emitted. One recoverable corner where a removed local becomes active again. |
| Resource & Token Economics | 5 | No model or network call; one O(n) pass; one write per user action; no timer, listener, or cache added. |

### Closure of the pass-2 review

| Item | Status | Evidence |
| :--- | :--- | :--- |
| B7 i18n gate red / parity | **Closed** | No i18n edit (`plan.md:66`); key exists, is source-reachable, and is not in `untranslated.json`; gate removed with the base-failure reason (`eval_harness.md:23`, `plan.md:102`). |
| M7 restore path | **Closed** | `spec.md:24,119`, `plan.md:109`, `eval_harness.md:52`; `ServerMenu.tsx:384` renders the hidden folder, `AddServerOverlay.tsx` has none. |
| M8 duplicate hidden entry | **Closed** | `plan.md:78` filters `!server.active`; `spec.md:114`; `eval_harness.md:40` expects the row once. |
| M9 missing change event | **Closed** | `spec.md:101`, `plan.md:65,124`, `eval_harness.md:51`; matches `remote-server-manager.ts:1266-1268`. |
| L4 predicates / branch order | **Closed** | `spec.md:98,115-117`, `plan.md:65,76,81-83`. |
| L5 `serverNotFound` fallback | **Closed, mechanism unspecified** | `spec.md:111`, `plan.md:76`; the discriminator is not named — see L9. |
| L6 `typecheck:i18n` | **Closed** | No i18n change, stated at `plan.md:102`. |
| L7 duplicate Task 3 bullet | **Closed** | Single `server-actions.ts` block at `plan.md:74-79`. |

O1 and O2 remain correctly framed as owner decisions with recommendations and an unchecked Gate 1 (`intent.md:35-36`, `plan.md:147`). They are not author blockers.

## 2. Key Strengths

1. **The i18n problem was solved by removing the change, not by arguing about the gate.** Reusing an existing translated source key is the smallest correct move, and the plan states why the gate is excluded (`plan.md:102`) instead of hiding the failure.
2. **The write path cannot bypass the read path.** `localRemovalRefusal` is shared (`plan.md:62`, `spec.md:104`), so a direct host call and a stale list cannot disagree.
3. **The branch placement is explicit.** Naming `remote-server-manager.ts:1262` as the insertion point removes the one ordering mistake that would have silently sent an unconfigured local down the account path.
4. **Restore is described where it actually lives.** The rail menu's hidden folder and the toast's Show action (`spec.md:119`) are both real, and the plan no longer points at a screen that has no hidden list.
5. **The change event is part of the contract.** `#emitChanged()` before `list()` (`spec.md:101`) keeps secondary windows and the island consistent, with an eval row (`:51`) rather than a hope.

## 3. Risks, Blind Spots & Missing Edge Cases

| ID | Severity | Observation (file:line) | Recommendation |
| :--- | :--- | :--- | :--- |
| M10 | Medium | The context layer still grants write access to the i18n file: `context_layer.md:35` says `packages/i18n/src/messages/en/error/remote.ts` → write "yes, one host error key", while `plan.md:66` says "**no file changes**" and Task 5 excludes the i18n gate. An implementer reading the tool inventory first could re-add a key and reopen the blocker. | Change the row to read-only ("reuse `error.remote.localServerRemove` at `:74`") and add the key to the grounding list. |
| L9 | Low | The `serverNotFound` fallback is specified but its discriminator is not. `RemoteWorkflowError` carries only `cause: Schema.Defect()` (`remote-service-effects.ts:6-8`), and no renderer code references `serverNotFound` (zero matches). `error.message` is the source English text because `sourceText` always resolves in `en` (`source-english.ts:6-10`), so a string comparison is possible but is a new coupling. | Name the check (`error.message === sourceText("error.remote.serverNotFound")`, already importable in the renderer) or drop the fallback and accept the toast for the rare race. |
| L10 | Low | A removed local can become active again: deleting the last remote sets `activeServerId` back to `LOCAL_SERVER_ID` (`remote-server-store.ts:215`). `shown()` then keeps the hidden local visible (`server-actions.ts:53-55`) while `hiddenServers()` excludes it (`:150-159`), so there is no "Show" entry to clear `localRemoved` until another server is selected. No lockout — the row is visible — and the spec already accepts the "until the user selects another server" caveat for a direct host call (`spec.md:114`). | Add the delete-the-last-remote sequence to the behaviour matrix and state that restore of an active hidden local requires selecting another server first. No code change needed. |
| L11 | Low | The reused key's text states the outcome, not the reason: "The local server cannot be removed." (`error/remote.ts:74`) is shown when the real condition is "cannot be removed while it is the only visible server". It is never surfaced by the normal UI (`spec.md:154`), so this is polish, not a defect. | Accept for this MR; if the refusal ever reaches the rail, add a reason-specific key in a follow-up. Do not add one now — that would reopen B7. |

## 4. Required Action Items

### Blocking

None. Gate 2 can pass.

### Non-blocking (close before or during implementation)

- [ ] **M10** Make `context_layer.md:35` read-only for the i18n file and cite the reused key.
- [ ] **L9** Name the `serverNotFound` discriminator, or drop the fallback.
- [ ] **L10** Add the "last remote deleted → local becomes active while removed" case to the matrix and the `spec.md:114` caveat.
- [ ] **L11** Leave the generic key as is; note a reason-specific message as a follow-up only.

### Still open with the owner (not author blockers)

1. **O1 — fresh profiles.** A brand-new profile still shows the unconfigured Local until removed there; the plan recommends manual remove and defers auto-removal (`intent.md:35`).
2. **O2 — removal scope.** Per-profile (implemented) vs account-wide; the plan recommends per-profile (`intent.md:36`).

## 5. Architectural Verdict

**Status: APPROVED.**

The design is the smallest correct one for the reported problem: a synthesised row, an additive bool, one shared guard, and a branch that leaves the configured account path untouched. The verification story is now executable end to end — baseline, Red, Green, three typechecks, lint, and a manual matrix whose paths exist in the product. The remaining items are documentation hygiene and two rare-path clarifications; none justifies another review cycle.

Gate 2 is ticked in `plan.md`. Implementation may start once Gate 1 and Gate 3 are signed by the owner; this reviewer does not merge code.

**Sign-off**: `adlc-doc-reviewer` (fresh context) — model **DeepSeek V4.1 Flash 1017**. Reviewed by AI Architect.
