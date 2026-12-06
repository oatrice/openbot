# ADLC Stage 3 — Plan (revision 3)

## 1. Step-by-Step Tasks

### Prerequisite

- [x] Human sign-off on `intent.md` / `spec.md` (revision 3), 2026-12-06.
- [ ] Confirm the seven-table migration, the small `model_change_log`, and the no-large-index choice.
- [ ] Confirm the three critical IDs and the approved list with explicit providers.
- [ ] Confirm the guard rollout: audit on; guard `off`/`shadow` until Gate 4, then `enforce`.
- [ ] Confirm the additive query IPC (no new `AgentEvent`) and the sender-validation rule.

### Tests First — E2E and Migration Harness

Repo rule: E2E only (`AGENTS.md:396-406`); Vitest only for migrations, trust boundary, redaction, and lint/UI fixtures.

- [ ] Fixture: `adlc/issue-42/fixtures/incident-agents.json` with the real 10 BigPickle, 14 Hydrogen, and 3 critical IDs (done).
- [ ] `scripts/model-audit-e2e.ts` — 14 Hydrogen with no event; 10 BigPickle fixtures; expected mismatch; free default; missing fallback coexists with drift; provider offline/catalog not ready.
- [ ] `scripts/model-audit-e2e.ts` — first run: findings `baseline=1`, one `first-run-summary`, no per-finding alert; `modelAudit:list` shows the summary and recent alerts.
- [ ] `scripts/model-audit-e2e.ts` — seed: empty policy seeds the explicit provider list; non-empty policy is not overwritten; owner edits preserved.
- [ ] `scripts/model-audit-e2e.ts` — `changeSource`: tool/auto/owner/unknown attribution; forced `model_change_log` insert failure still completes the model update.
- [ ] `scripts/model-audit-e2e.ts` — disappear → provider default → reappear: same `finding_id`/occurrence, reason may change, no second alert; restore then re-drift: new occurrence with `baseline=0` and one alert.
- [ ] `scripts/model-audit-e2e.ts` — outbox claim increments attempts; send/ack/retry; concurrent consumer; stale `sending` recovery.
- [ ] `scripts/model-guard-e2e.ts` — 3-agent `update_agents` preview, no mutation; confirm; replay; expiry; cancel; wrong initiator/payload.
- [ ] `scripts/model-guard-e2e.ts` — `update_profile` loop cannot bypass; self-change allowed; owner UI immediate; `access`/`computerUse` excluded.
- [ ] `scripts/model-guard-e2e.ts` — preview claim moves to `applying`; crash recovery marks stale `applying` `failed`; no retry; partial results recorded.
- [ ] `src/backend/model-audit-migration.test.ts` — Vitest: released-schema fixtures, failure, rollback, retry, downgrade, missing-version, FK, integrity; seven tables; no event index.
- [ ] IPC sender validation: every `modelAudit:*` method rejects an untrusted sender; `listPreviews` returns the expected states.
- [ ] Performance E2E: 100 agents + 1,000 `model_change_log` rows; no `orchestration_events` scan; record the actual time.

### Core Green

- [ ] Migration `0075-model-audit.ts`: **seven empty tables** and small indexes; **no** index/rewrite of `orchestration_events`; no seed.
- [ ] Register 0075 in `src/backend/migrations/registry.ts`; add entries to `src/backend/openbot-database-schema-history.json`; `bun run check:migrations` passes.
- [ ] `model_change_log` write in `agent-store` on provider/model/effort change, including auto-switch paths; best-effort; `source` from optional `changeSource` (`tool`/`auto`/`owner`/`unknown`); never block the update; test a forced log-insert failure.
- [ ] `AgentStore.updateAgent` optional `changeSource`; set it in both tool paths, both auto-switch paths, and the owner UI path; default `unknown`.
- [ ] `model-audit.ts`: state-first sweep, classifier, two finding kinds, episode identity/occurrence, reason transitions, baseline summary, `changed_at`/`actor_kind`.
- [ ] `ensureModelPolicy()`: seed explicit-provider list only when empty; do not filter by live catalog; owner edits win; empty-seed guard; test empty → seeded, non-empty → unchanged.
- [ ] Critical IDs: proposed defaults in the fixture; owner confirms via IPC; fallback finding uses approved + non-free (`isFreeOpencodeModel`).
- [ ] Outbox: atomic claim to `sending` (increments attempts), single consumer `drainModelAuditOutbox()`, ack `sent`/`failed`, stale-`sending` recovery; at-least-once; panel dedupe; test claim/send/ack/retry.
- [ ] `agent-runtime-change.ts`: shared guard for both tools; preview lifecycle `pending → confirmed → applying → applied/failed`; cancel/expiry; atomic claim; crash recovery; partial results.
- [ ] `update_agents`/`update_profile` schema + tool description: `preview`, `previewId`, confirmation flow; both call the shared service.
- [ ] `access`/`computerUse` never in preview; `widensAgentSettings` untouched.
- [ ] Audit panel + IPC: `list` (findings + `summaryAlert` + recent alerts), `listAlerts`, `setExpectation`, `setCritical`, `listApproved`, `setApproved`, `listPreviews`, `confirmPreview`, `cancelPreview`; sender validation; no new `AgentEvent`.
- [ ] Cleanup: previews (7d), alerts (90d), resolved findings (180d); no event table cleanup.
- [ ] Flags: `modelAudit.enabled` on; `modelBulkGuard.mode` off/shadow until Gate 4, then enforce; missing config → audit on, guard off with one warning.

### Integration

- [ ] Hook audit after `AgentService.updateAgent`/`applyAgentUpdate`, after `moveAgentsOffUnlistedModels`, and at startup; debounce.
- [ ] Test an auto-switch after startup: `model_change_log` row with source=auto, audit detects without an event.
- [ ] Test owner confirm → tool retry → applied; cancel; crash recovery; partial apply; agent deleted between preview and confirm.
- [ ] Test N-1 renderer: new IPC ignored, backend audit runs, no unknown `AgentEvent`.
- [ ] Test guard off/shadow with pending previews; enabling enforce later.

### Polish

- [ ] Tool description and preview card copy: reason/context, cancel, expiry, partial result.
- [ ] Changelog under `changelog.d/`.
- [ ] ADR: state-first audit, seven tables, approved policy, confirmation boundary, speed-bump limit.
- [ ] Link `nightly-labs/openbot#24269` / PR `#24315`; no duplicate.
- [ ] Document flags, retention, restore/verify commands.

## Verification evidence

Recorded 2026-12-06; implementation has not started.

| Check | Result |
|---|---|
| `bun install --frozen-lockfile` | not run yet |
| `scripts/model-audit-e2e.ts` | not written yet |
| `scripts/model-guard-e2e.ts` | not written yet |
| `bun run test:desktop -- src/backend/model-audit-migration.test.ts` | not written yet |
| `bun run check:migrations` | not run yet |
| Typecheck of touched packages | not run yet |

### Verification limits

- No `node_modules` yet; E2E needs dependencies and runtime fixtures.
- The confirmation is a human-in-the-loop speed bump, not an authorization boundary.
- Past auto-switches have no `model_change_log` row (new table); actor/time are `unknown`.
- Approved seed/critical IDs are policy decisions; the owner must confirm them.

## 2. Risk & Impact

- **Migration:** seven additive tables, small indexes; no large-table change; no `MEASURED_LARGE_TABLE_CHANGES`; rollback leaves inert tables.
- **`agent-store` write:** a best-effort log insert; a failure is logged and the model update continues. No event payload change.
- **Guard bypass:** both tools share one service; single-update loops blocked; self-change/owner UI explicit.
- **Privilege widening:** `access`/`computerUse` excluded; hard reject preserved.
- **False alerts:** provider/catalog readiness gates; approved list never removed by a catalog outage.
- **Alert flood:** baseline summary; occurrence identity; reason changes do not re-alert; outbox claim.
- **Crash safety:** preview `applying` recovery; outbox stale-`sending` recovery; no retry of an applied preview.
- **Performance:** no `orchestration_events` scan/index; small log; measure 100 agents/1k rows.
- **N-1:** no new `AgentEvent`; additive optional IPC; guard off by default until Gate 4.

## Review response (B1–B5, R1–R21)

| Review item | Change |
|---|---|
| B1 episode identity | Policy match is checked before reasons; `catalog_removed` is checked before `free_default`/`provider_default`, so it is reachable; reason change updates the row, no new occurrence/alert; resolution/reopen rules; test reason transition. |
| B2 large index / paths | No index on `orchestration_events`; small `model_change_log` + optional `changeSource`; log-failure test; schema history path corrected; migration test path `src/backend/model-audit-migration.test.ts`; command `bun run test:desktop -- ...`. |
| B3 fixtures | Real 10/14/3 IDs in `fixtures/incident-agents.json`; plan no longer claims IDs are absent. |
| B4 policy/classifier | Explicit provider mapping; seed not filtered by live catalog and tested; `drift` and `fallback` are separate findings; first-run summary is visible via `modelAudit:list` and separate from per-episode alerts. |
| B5 preview/outbox/IPC | `applying`/crash recovery; outbox claim increments attempts, single consumer/ack, stale recovery; `listPreviews`; sender-validation test; 3-agent cancel test. |
| R1 state-first | State-first sweep; log is enrichment only. |
| R2 occurrence | Episode identity + occurrence; re-drift test. |
| R3 first run | `baseline=1` + one summary; no historical replay. |
| R4 notification/IPC | Query-backed panel + additive IPC; no new `AgentEvent`; sender validation. |
| R5 provider offline | Readiness gate; system notice; no fake drift. |
| R6 critical/backup | Explicit IDs; owner confirmation; `isFreeOpencodeModel`; separate fallback kind. |
| R7 actor/time | `model_change_log` + `changed_at`/`actor_kind`; unknown for past auto-switch. |
| R8 alert delivery | Outbox claim, at-least-once, stale recovery, panel dedupe. |
| R9 trigger | Named hooks; debounce; auto-switch test. |
| R10 guard bypass | Shared service both tools; single-agent rule; access/computerUse excluded. |
| R11 preview lifecycle | `applying`, cancel, expiry, atomic claim, crash recovery, partial results. |
| R12 tool UX | Tool description and card copy updated. |
| R13 authorization | ADR states speed bump, not authorization; hard rejects. |
| R14 migration | Seven tables; startup seed; registry/schema history/harness; no `listModels()` in migration. |
| R15 policy seed | Explicit providers; no live-catalog filter; first-run baseline. |
| R16 flags | Audit on; guard off/shadow until Gate 4; config fallback; pending previews expire. |
| R17 index/cleanup | No event index; cleanup for previews/alerts/findings; performance test. |
| R18 tests | E2E + migration Vitest only. |
| R19 required tests | Disappear/reappear + cancel/retry present. |
| R20 risky paths | Concurrency, send failure, partial apply, deleted agent, replay, IPC sender, performance. |
| R21 fixtures | Real IDs and snapshot time; corrected backup count; `update_profile` bypass covered. |

## Human-in-the-loop Checkpoints

- [ ] **Gate 1:** intent + spec approved.
- [x] **Gate 2:** fourth adversarial review `APPROVED` (see `adlc/issue-42/review.md`).
- [x] **Gate 3:** plan approved for the audit-only slice (2026-12-06); guard/UI stay out of this change.
- [ ] **Gate 4:** owner confirms the first live preview, then switch guard from `off`/`shadow` to `enforce`.

## Deployment & rollback checklist

| Item | Plan |
|---|---|
| Flags | `modelAudit.enabled` on (read-only); `modelBulkGuard.mode` off → shadow → enforce after Gate 4. Missing config → audit on, guard off with one warning (N-1). |
| Compatibility | Seven additive tables/small indexes; no event table change; additive optional IPC; no `AgentEvent` variant; `agent.model-changed` unchanged. |
| Rollback | Disable flags; revert commit; inert tables; no data cleanup. Pending previews expire; not applied. |
| Verification | E2E + migration harness, `check:migrations`, typecheck, manual confirm/cancel, post-merge audit on a DB copy. |

## Parallel allocation

- **Backend audit:** migration, log write, policy seed, classifier, findings/outbox, cleanup.
- **Guard:** shared service, preview lifecycle, both tool schemas, IPC confirm/cancel/list.
- **UI:** panel, badge, expectation/critical, confirm/cancel card.
- **Tests/docs:** E2E, migration Vitest, ADR. One owner for migration + tool schema.

## Guard

- The repo root `adlc/` holds issue #3 artifacts; this plan is in `adlc/issue-42/` and must not overwrite them.
- `adlc guard`/`install-hooks` were not enabled for this worktree; do not claim a pre-commit guard exists.

## Implementation log — audit slice (2026-12-06)

- Migration `0075-model-audit.ts` creates the seven tables, five small indexes, and no
  `orchestration_events` change. Registered in `registry.ts`; `openbot-database-schema-history.json`
  gains the `74` declarations.
- `src/backend/model-audit.ts` adds the state-first classifier, episode identity/occurrence,
  first-run baseline summary, policy seed (explicit providers, never overwrites owner edits),
  fallback findings for critical agents, and the claim/send/ack/stale outbox.
- `AgentStore.updateAgent` accepts an optional `changeSource` and appends a best-effort
  `model_change_log` row after the model update succeeds; tool, owner, auto-switch, pending-runtime,
  and usage-limit paths pass `tool`/`owner`/`auto`.
- Verified: 5 migration tests, 4 schema-parity tests, 18 E2E checks
  (`bun scripts/model-audit-e2e.ts`), `biome check` clean on changed files, `typecheck:node` clean.
- Not in this slice: startup/update triggers, IPC surface, panel, and the bulk-change guard. They stay
  behind Gate 4 and the guard rollout plan.
