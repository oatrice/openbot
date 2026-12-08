# ADLC Stage 4 — Evaluation Harness (revision 3)

## Test Vehicles (repo rule)

- **E2E only** for the audit and guard (`AGENTS.md:396-406`): `scripts/model-audit-e2e.ts`, `scripts/model-guard-e2e.ts`.
- **Vitest only** for the migration harness: `src/backend/model-audit-migration.test.ts` (repo convention `src/backend/*-migration.test.ts`).
- No unit tests for the audit/guard.

## Commands

```sh
bun install --frozen-lockfile
bun scripts/model-audit-e2e.ts
bun scripts/model-guard-e2e.ts
bun run test:desktop -- src/backend/model-audit-migration.test.ts
bun run check:migrations
bun run typecheck:node
bun run typecheck:renderer
```

Each E2E writes `.openbot-build/model-audit-report.json` or `.openbot-build/model-guard-report.json` with pass/fail per case.

## Scenario Matrix

| # | Scenario | Vehicle | Expected |
|---|---|---|---|
| 1 | 14 Hydrogen fixtures, zero model-changed events | audit E2E | 14 drift findings; actor/time `unknown` |
| 2 | 10 BigPickle fixtures | audit E2E | 10 drift findings |
| 3 | Explicit expectation mismatch | audit E2E | `expected_mismatch` |
| 4 | Critical agent without approved non-free backup | audit E2E | `missing_fallback` finding coexists with a drift finding |
| 5 | Non-critical without backup | audit E2E | no fallback finding |
| 6 | Provider offline / catalog not ready | audit E2E | system notice; no fake drift |
| 7 | First run | audit E2E | `baseline=1`; one `first-run-summary`; `modelAudit:list` shows it; no per-finding alert |
| 7b | Seed empty/non-empty | audit E2E | explicit providers seeded once; owner edits preserved |
| 7c | `changeSource` + log failure | audit E2E | tool/auto/owner/unknown correct; forced insert failure still updates the model |
| 8 | Catalog disappear → provider default → reappear | audit E2E | same `finding_id`/occurrence; reason may change; no second alert; drift remains |
| 9 | Restore then re-drift | audit E2E | new occurrence `baseline=0`; one new alert |
| 10 | Current model changes to another drifted model | audit E2E | old episode resolved; new `finding_id`; new alert |
| 11 | Outbox claim, send failure, retry, concurrent consumer, stale `sending` | audit E2E | claim increments attempts; one send per claim; ack sent/failed; failed retried; stale reset |
| 12 | Auto-switch after startup | audit E2E | `model_change_log` source=auto; audit detects without an event |
| 13 | 3-agent `update_agents` preview | guard E2E | no mutation; old/new shown |
| 14 | Apply without confirmation | guard E2E | rejected; no mutation |
| 15 | Confirm with `previewId` | guard E2E | applied exactly once |
| 16 | Replay / expiry / wrong initiator / payload mismatch | guard E2E | rejected; no mutation |
| 17 | Cancel 3-agent preview | guard E2E | cancelled; confirm/apply rejected |
| 18 | `update_profile` loop over 16 agents | guard E2E | each requires confirmation; no bypass |
| 19 | Self-change | guard E2E | allowed; audited |
| 20 | Owner UI change | guard E2E | immediate; `actor_kind=owner` where available |
| 21 | `access`/`computerUse` in preview | guard E2E | absent; hard reject preserved |
| 22 | Agent deleted between preview and confirm | guard E2E | rejected; clear error |
| 23 | Crash during apply | guard E2E | `applying`; recovery marks `failed` after 10 min; no retry; partial result recorded |
| 24 | Partial apply (one agent fails) | guard E2E | per-agent results; failure reported |
| 25 | Guard off/shadow with pending preview | guard E2E | no block; preview recorded; enforce later works |
| 26 | IPC sender validation + `listPreviews` | guard E2E | untrusted sender rejected; states correct |
| 27 | Migration: previous schema, failure, rollback, retry, downgrade, missing version, FK, integrity | Vitest | seven tables; no `orchestration_events` index |
| 28 | Redaction | redaction check | no token/key/message content |
| 29 | 100 agents + 1,000 log rows | audit E2E | under measured budget; no event table scan |

## Probabilistic Evaluation Suite

Not applicable. No model call, prompt, embedding, or LLM judge is in the audit or guard path.

## Token Economics & Latency Guardrails

- **Tokens:** 0 per audit.
- **Latency:** startup/daily/after-change, not the chat turn. Measure 100 agents + 1,000 log rows; record the actual time in `plan.md`.
- **Large table:** no read/index of `orchestration_events`; only the small `model_change_log` and `projection_agents`.
- **UI:** one summary query on focus; no per-message query.
- **Outbox:** one claim per row; retry next audit; stale `sending` recovery; no tight loop.

## Checkpoint

- [ ] All E2E and migration cases pass.
- [ ] The two card-mandated cases (disappear/reappear, bulk cancel) are present and green.
- [ ] The adversarial reviewer signs off on this harness.
