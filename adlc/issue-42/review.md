# ADLC Architectural Review Report — Fourth Pass (Revision 3 + fourth-pass fixes)

- **Target Worktree:** `/Users/oatrice/Software Project/openbot/.worktrees/feat-issue-42-model-drift-audit`
- **Branch:** `feat/issue-42-model-drift-audit` (base `gitlab/main` at `7b6f88aa74`)
- **Review Date:** 2026-12-06
- **Reviewer:** AI Architect Sub-Agent (DeepSeek V4.1 Flash 1017)
- **Verdict:** `APPROVED`

---

## 1. Executive Summary & Scorecard

| Category | Score (1-5) | Assessment |
| :--- | :---: | :--- |
| **Architecture & Modularity** | 5/5 | State-first sweep, episode identity, separate drift/fallback kinds, shared guard, preview `applying`, and the small `model_change_log` are coherent and off the chat hot path. |
| **Codebase Alignment** | 4/5 | The fixture IDs match the live roster; the no-index/seven-table migration respects the 11.9 GB event table; `changeSource` is correctly attached to the tool/auto/owner write paths. Minor: the `changeSource` inventory does not name the usage-limit/provider-error/pool/pending-runtime/initial-assignment paths, so those log rows remain `unknown`. |
| **TDD & Test Edge Cases** | 4/5 | The E2E matrix now covers the 10/14 fixtures, the seed, `changeSource` plus forced log failure, first-run summary, reason transition, outbox claim/ack/retry, preview crash, IPC sender validation, and the 3-agent cancel. Minor: the `log-only` classifier row is unexercised/dead. |
| **Blast Radius & Safety** | 5/5 | No `orchestration_events` index or rewrite; best-effort log insert with a forced-failure test; guard covers both tools; preview/outbox crash recovery; guard off/shadow until Gate 4. |
| **Resource & Token Economics** | 5/5 | Zero LLM calls, no event-table scan, bounded small log, one summary query on focus. |

The fourth-pass fixes resolve the remaining B1–B5 blockers. The classifier now checks policy match first and orders `expected_mismatch → catalog_removed → free_default → provider_default → non_standard`, making the US2 transition reachable and preventing approved provider defaults from becoming drift. `AgentStore.updateAgent` gains an optional `changeSource` with tool/auto/owner attribution and a forced log-failure test. The seed is explicitly tested for empty/non-empty behavior, and `modelAudit:list`/`listAlerts` expose the first-run summary. The outbox has a single `drainModelAuditOutbox()` consumer, the claim increments `attempts`, and ack/stale recovery are tested. The 10/14/3 fixture IDs were verified against the live database and the 2026-12-06 remediation events. No blocking findings remain.

---

## 2. B1–B5 Resolution

| Item | Status | Verification |
| :--- | :--- | :--- |
| **B1** classifier / reason / resolution | **Resolved** | `spec.md:147-158` checks policy match first and orders `catalog_removed` before `free_default`/`provider_default`; the reappearance keeps the same episode and moves to `free_default`; approved provider defaults resolve to no drift. The episode key/reason-update/no-re-alert/resolution rules are coherent (`spec.md:167-194`). |
| **B2** no event index / `model_change_log` / `changeSource` | **Resolved** | No `orchestration_events` index; seven small tables; corrected `src/backend/openbot-database-schema-history.json`, `src/backend/model-audit-migration.test.ts`, and `bun run test:desktop -- ...`; `AgentStore.updateAgent` optional `changeSource`; tool/auto/owner paths; best-effort log with a forced-failure E2E (`spec.md:235-243`, `plan.md:21/35-36`, `eval_harness.md:35`). |
| **B3** real 10/14/3 fixtures | **Resolved** | `fixtures/incident-agents.json`: the 10 IDs match the 2026-12-06 remediation targets, the 14 match the live `(antigravity, gemini-4-hydrogen)` IDs, and the 3 critical IDs exist and are a subset of the 10. |
| **B4** seed test / summary visibility | **Resolved** | Empty → seeded explicit-provider list; non-empty → preserved (`plan.md:20/38`, eval 7b); `modelAudit:list` returns `summaryAlert` + recent alerts and `modelAudit:listAlerts` exists (`spec.md:273-274`, `plan.md:44`). |
| **B5** outbox consumer / attempts / ack | **Resolved** | `drainModelAuditOutbox()` runs at audit end/startup; the claim increments `attempts`; `sent`/`failed` ack and stale `sending` recovery are specified and tested (`spec.md:220-224`, `plan.md:23/40`, eval 11). Preview `applying`/crash, `listPreviews`, IPC sender validation, and the 3-agent cancel remain correct. |

## 3. Card-Mandated Scenarios

- **“Catalog entry disappears then reappears”** — **resolved.** Eval #8 now has a reachable reason path (`catalog_removed` → `free_default`), the same `finding_id`/occurrence, a row update, no second alert, and the drift remaining. The fixture uses the incident’s non-approved provider default.
- **“Bulk change cancelled”** — **resolved.** Eval #17 uses a 3-agent preview; the cancel lifecycle, `cancelled`/`used_at`, and the IPC are defined; confirm/apply after cancel is rejected.

The four second-pass blockers are resolved: (1) event source — state-first; (2) guard — both tools, access/computerUse excluded; (3) test/migration — E2E + migration harness, seven small tables, no large index; (4) identity/cancel — episode identity, reason-update, cancel lifecycle, and outbox delivery.

---

## 4. Remaining Blockers

**None.** The artifacts are implementation-ready at the planning level: the data model, classifier, guard, preview/outbox lifecycle, IPC surface, migration, policy seed, and E2E/migration harness are consistent with the live code and the card’s acceptance criteria.

## 5. Non-Blocking Cleanup (not gate criteria)

- The `log-only` classifier row (`spec.md:156`) is unreachable after the policy-match-first rule plus `non_standard`; either remove it or use it to surface approved model changes in the panel. The `model_change_log` still records those changes for operators.
- The `changeSource` inventory names the two incident auto paths (`moveAgentsOffUnlistedModels`, `#landOnStartingChoice`) plus tool/owner. The usage-limit, provider-error, pool, pending-runtime, and initial-assignment paths also change the model; they default to `unknown` (honest, but not `auto`). Add them to the inventory if the US4 “system” claim should cover every auto move.
- Fallback resolution should also resolve when `critical=0`, not only when a valid backup exists (`spec.md:184`); add the rule/test if the owner unmarks a critical agent.
- `applying_at` is unused: the preview claim sets `used_at`; either set `applying_at` or remove the column (`spec.md:228-232`).
- `model_change_log` has no retention; add a small retention or document why it is unbounded.
- Revision labels are stale: `intent.md` checkpoint says revision 2; `spec.md`/`plan.md`/`eval_harness.md` say revision 3; the plan’s Gate 2 says “third.” Update after this fourth-pass approval.

---

## 6. Architectural Verdict

- **Status:** `APPROVED`
- **Rationale:** The fourth-pass changes close B1–B5: the classifier is reachable and episode-stable, the log/actor attribution is explicit, the seed and first-run summary are tested and visible, and the outbox has a real consumer with claim/ack/stale recovery. The two card-mandated scenarios are present and green in the harness. The remaining items are cleanup, not blockers.
- **Gate status:** Gate 2 ticked in `plan.md`. Gate 3 (plan approval) is the next human checkpoint; implementation may start after that.
- **Architect Sign-off:** `AI Architect Sub-Agent (DeepSeek V4.1 Flash 1017)`
