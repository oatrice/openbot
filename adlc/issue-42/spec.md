# ADLC Stage 2 — Specification (revision 3)

## Boundary — Deterministic SDLC vs Probabilistic ADLC

- **Deterministic SDLC:** every rule is ordinary code — a state comparison, a table lookup, an atomic status update. No model call classifies drift, writes an alert, or approves a preview.
- **Probabilistic ADLC:** not applicable. No prompt, summary, embedding, or LLM judge is in scope.

## 1. User Stories & Acceptance Criteria

### US1 — State-first detection, even with no event

```gherkin
Given the 14 Hydrogen fixture agents
And none of them has an agent.model-changed event
When the audit runs with a ready catalog
Then all 14 are reported as non_standard or free_default
And the actor/time are marked unknown where the change log has no row
```

```gherkin
Given the 10 BigPickle fixture agents
When the audit runs
Then 10 drift findings are reported
```

### US2 — One alert per episode, reason changes do not re-alert

```gherkin
Given an agent has a drift finding and was alerted for this episode
When the reason changes from catalog_removed to free_default because the old model reappeared
Then the finding keeps the same finding_id and occurrence
And the reason/evidence are updated
And no second alert is sent
And the drift remains visible
```

```gherkin
Given the first audit run
When it finds current drift
Then it writes one first-run-summary alert
And findings from that run are marked baseline=1
And later episodes (baseline=0) alert individually
```

### US3 — Both tools are guarded; the owner can cancel

```gherkin
Given an agent calls update_agents to change 3 other agents' models
When it does not provide a confirmed preview
Then the call returns confirmation_required
And no agent changes
```

```gherkin
Given an agent calls update_profile 16 times, once per agent
When each call changes another agent's provider/model/effort/backup
Then each call requires an owner-confirmed preview
And the single-update loop cannot bypass the guard
```

```gherkin
Given a pending preview for 3 agents
When the owner cancels it
Then status is cancelled
And the preview cannot be confirmed or applied
And a retry with its id is rejected
```

```gherkin
Given a confirmed preview
When the tool applies it twice
Then the second apply is rejected because used_at is set
```

### US4 — Actor and time are honest

```gherkin
Given a model change written to model_change_log with source=tool
Then the finding shows the initiating agent, agent_kind=agent, and changed_at
```

```gherkin
Given an auto-switch with no event and no initiator
Then the finding shows actor_kind=system and changed_at from the log or detected_at
And the panel does not invent a person
```

### US5 — Critical agents and approved backups

```gherkin
Given the three critical fixture IDs are marked critical
And one has no approved, non-free backup
When the audit runs
Then a fallback finding is reported for that agent
And a drift finding can coexist for the same agent
```

### US6 — Catalog disappears, then reappears

```gherkin
Given agent A is on an approved model
When the model disappears and A moves to the provider default
Then A has a provider_default or catalog_removed finding with evidence
When the old model reappears in a ready catalog
Then the finding remains, its reason may change, and no second alert is sent
When A is restored and later drifts again
Then a new occurrence (baseline=0) and one new alert are created
```

## 2. System Architecture

```text
projection_agents (current state) ----+
model_change_log (small, new) ---------+--> model-audit.ts (state-first)
providerStatuses() / listModels() -----+        |
                                                v
                         model_audit_findings (kind, episode, occurrence)
                                                |
                                     model_audit_alerts (outbox)
                                                |
                          query-backed IPC: modelAudit:list / setExpectation
                                                |
                                       audit panel + badge (renderer)

update_agents / update_profile
        |
        v
agent-runtime-change.ts (shared guard)
        |
        +--> preview pending --> owner confirm IPC --> tool claim (applying) --> apply
        +--> preview cancelled/expired/replayed --> rejected
```

- The audit runs at startup, daily, and after `AgentService.updateAgent`/`applyAgentUpdate` and `moveAgentsOffUnlistedModels` (debounced by sequence). It is off the chat turn hot path.
- Detection is a full current-state sweep. `model_change_log` only enriches actor/time/source; a missing row never hides drift.
- The renderer uses additive query IPC methods, not a new `AgentEvent`.

## 3. Classifier

### 3.1 Readiness

- If `providerStatuses()` says a provider is not ready, or the catalog is not ready, the audit records a **system notice** in `model_audit_state`/log and skips drift classification for that provider. No per-agent finding and no alert. This prevents a provider outage from becoming fake drift.
- Approved models are **not** removed when a provider is offline. Approval is a policy, not a live catalog assertion.

### 3.2 Drift findings (kind = `drift`)

A drift finding is created when the agent's current provider/model does not match policy. **First** check the policy match: if the expected model (or the approved list when no expectation exists) equals the current provider/model, there is no drift and any open drift episode for this agent is resolved. Only then evaluate the table. The reason is the first applicable:

| # | Condition | Reason |
|---|---|---|
| 1 | An explicit expectation exists and differs | `expected_mismatch` |
| 2 | Previous model in the log is absent from a ready catalog, provider ready, and current is the provider default | `catalog_removed` (evidence: previous, catalog_ready, provider_status) |
| 3 | `isFreeOpencodeModel(current)` is true | `free_default` |
| 4 | Current equals the provider default and `model_change_log` has a previous row | `provider_default` |
| 5 | Current model is not in `model_approved_models` | `non_standard` |
| 6 | A log row exists but no rule explains it | `agent_change` / `owner_change` / `unknown` |

This order makes `catalog_removed` reachable (it is checked before `provider_default` and `free_default`), and on reappearance the same episode moves to `free_default` rather than creating a new finding. `catalog_removed` is an inference with evidence, never a claim from the event payload. The event only has previous/next; the log adds source and actor.

### 3.3 Fallback finding (kind = `fallback`)

- For an agent marked `critical`, if no `backupModels` entry is in `model_approved_models` and non-free (`isFreeOpencodeModel` false), create `missing_fallback`.
- This is a separate finding kind; a critical agent can have a drift finding and a fallback finding at the same time. The first-match table never hides it.

## 4. Episode Identity and Lifecycle

### 4.1 Episode key

```text
episode_key = SHA-256(
  agent_id | kind | current_provider | current_model | expected_provider | expected_model
)
```

- `kind` is `drift` or `fallback`.
- For `fallback`, current/expected are empty; the key is `agent_id|fallback`.
- `finding_id` = first 32 hex chars of `episode_key`.
- `occurrence` = 1 + number of resolved occurrences for the same `finding_id`.
- Reason changes within the same current/expected state update `reason`, `evidence_json`, and `last_seen_at`; they do **not** change `finding_id`, `occurrence`, or `alert_key`.

### 4.2 Resolution

- Drift resolves when the agent matches policy: expected matches (if set), current is approved, and current is not free.
- Fallback resolves when a valid approved, non-free backup exists.
- Resolution sets `resolved_at`; the row is immutable afterwards.
- If the agent returns to the same drifted state later, `occurrence` increments and a new alert key is used.
- If the current model or expectation changes, the old finding is resolved and a new `episode_key` is created; the change is a new episode with its own alert.

### 4.3 Alerts

- `alert_key = episode:<finding_id>:<occurrence>`.
- One alert per finding episode. A critical agent may have one drift alert and one fallback alert; they are different problems.
- First run: findings get `baseline=1`; one `first-run-summary` alert lists counts by kind/reason; no individual alerts. Later episodes (`baseline=0`) alert individually.
- A reason change in the same episode does not create a new alert.

## 5. Data Schema (seven tables)

Migration `0074` creates **seven empty tables** and small indexes. It does **not** index or alter `orchestration_events`; the event table is 11.9 GB and untouched.

### 5.1 `model_approved_models`

`provider` TEXT, `model` TEXT, `added_at` TEXT, `added_by` TEXT, PK `(provider, model)`.
Seed examples use explicit provider `opencode` with model `opencode-go/...`.

### 5.2 `agent_model_expectations`

`agent_id` TEXT PK, `provider` TEXT, `model` TEXT, `critical` INTEGER, `updated_at` TEXT, `updated_by` TEXT.

### 5.3 `model_audit_state`

`id` INTEGER PK (1), `baseline_at` TEXT NULL, `last_audit_at` TEXT, `last_sweep_at` TEXT, `system_notice` TEXT NULL.

### 5.4 `model_audit_findings`

`finding_id` TEXT, `occurrence` INTEGER, `kind` TEXT (`drift`/`fallback`), `agent_id` TEXT, `current_provider`/`current_model` TEXT NULL, `expected_provider`/`expected_model` TEXT NULL, `reason` TEXT, `evidence_json` TEXT, `actor_kind` TEXT, `initiating_agent_id` TEXT NULL, `changed_at` TEXT, `detected_at` TEXT, `last_seen_at` TEXT, `baseline` INTEGER, `resolved_at` TEXT NULL.
PK `(finding_id, occurrence)`; index `(agent_id, resolved_at)`.

### 5.5 `model_audit_alerts` (outbox)

`alert_key` TEXT PK, `finding_id` TEXT NULL, `occurrence` INTEGER NULL, `agent_id` TEXT NULL, `kind` TEXT, `summary_json` TEXT NULL, `status` TEXT (`pending`/`sending`/`sent`/`failed`), `attempts` INTEGER, `claimed_at` TEXT NULL, `claimed_by` TEXT NULL, `sent_at` TEXT NULL, `last_error` TEXT NULL.

Claim atomically: `UPDATE ... SET status='sending', attempts=attempts+1, claimed_at=?, claimed_by=? WHERE alert_key IN (SELECT alert_key FROM ... WHERE status IN ('pending','failed') AND attempts < 3 ORDER BY rowid LIMIT 1)`. A single consumer per claim; `sending` older than 5 minutes is reset to `failed` at startup. At-least-once; the panel dedupes by `alert_key`.

**Consumer/ack:** `drainModelAuditOutbox()` runs at the end of every audit run and at startup. It claims one row at a time, sends it through the owner notification surface, then marks `sent` or `failed` with `last_error`. There is one consumer per app process; the atomic claim makes a second process a no-op. The test covers claim, send, ack, retry, and stale-`sending` recovery.

### 5.6 `agent_change_previews`

`preview_id` TEXT PK, `initiating_agent_id` TEXT, `payload_hash` TEXT, `payload_json` TEXT, `status` TEXT (`pending`/`confirmed`/`applying`/`applied`/`failed`/`cancelled`/`expired`), `created_at`/`expires_at` TEXT, `confirmed_at`/`confirmed_by` TEXT NULL, `cancelled_at` TEXT NULL, `applying_at` TEXT NULL, `used_at` TEXT NULL, `result_json` TEXT NULL.

- Owner confirms via `modelAudit:confirmPreview(previewId)`; the agent cannot call that IPC.
- Tool claims atomically: `UPDATE ... SET status='applying', used_at=? WHERE preview_id=? AND status='confirmed' AND used_at IS NULL AND expires_at>?`; zero rows = reject.
- After applying, set `applied` or `failed` and write `result_json` per agent. A crash leaves `applying`; startup recovery marks `applying` older than 10 minutes as `failed` with `result_json={"unknown":true}`. It is not retried.
- Cancel sets `cancelled` for pending/confirmed; `applying` cannot be cancelled.

### 5.7 `model_change_log`

`sequence` INTEGER PRIMARY KEY AUTOINCREMENT, `agent_id` TEXT, `previous_provider`/`previous_model`/`previous_effort` TEXT NULL, `next_provider`/`next_model`/`next_effort` TEXT NULL, `initiating_agent_id` TEXT NULL, `source` TEXT (`tool`/`auto`/`owner`/`unknown`), `occurred_at` TEXT, `detail_json` TEXT.
Index `(agent_id, sequence)`.

- `AgentStore.updateAgent` gains an optional `changeSource` (`tool`/`auto`/`owner`/`unknown`, default `unknown`). The tool paths set `tool`; `moveAgentsOffUnlistedModels` and `#landOnStartingChoice` set `auto`; the owner UI path sets `owner`; any caller that does not pass it is `unknown`. The current signatures cannot distinguish these, so the field is required for accurate actor attribution.
- Written by `agent-store` when provider/model/effort changes, including auto-switch paths with no initiator. Best-effort: a log write failure is itself logged and the model update continues; a test forces the log insert to fail and asserts the update still succeeds.
- The `agent.model-changed` event payload is unchanged; the log is additive and small.
- Because this table is new, the first run has no history; state-first detection covers the present.

## 6. Policy, Seeding, and First Run

- `ensureModelPolicy()` runs after the provider catalog is ready. If `model_approved_models` is empty, insert the versioned list **with explicit providers**:
  - `opencode` / `opencode-go/deepseek-v4.1-flash`
  - `opencode` / `opencode-go/deepseek-v4-pro`
  - `opencode` / `opencode-go/gemini-4-argon`
  - `opencode` / `opencode-go/glm-5.3-flash`
  - `opencode` / `opencode-go/qwen3.8-flash`
- Do **not** filter the seed by the live catalog. A temporarily missing model stays approved; the audit reports `provider_unavailable`/`catalog_not_ready`, not a policy removal. This protects critical backups from disappearing due to an outage.
- If the list is non-empty, never overwrite owner edits.
- Critical IDs: the three fixture IDs are proposed defaults; the owner confirms them via `modelAudit:setCritical`. Tests use the fixture IDs.
- First run: set `baseline_at`, mark findings `baseline=1`, send one `first-run-summary` alert with counts. No historical replay and no per-finding alert.
- Empty policy after a failed seed: one system notice; no per-agent `non_standard` flood until the seed succeeds.

## 7. Guard Contract

- Tool calls are agent-initiated. If `targetAgentId != senderAgentId` and any of `provider`, `model`, `reasoningEffort`, `backupModels` changes, the call requires an owner-confirmed preview. This applies to both `update_agents` and `update_profile`, one agent or many.
- Self-change is allowed and audited. Owner UI changes go through the renderer/main IPC, not the tool guard, and are immediate.
- `access`/`computerUse` are never in a preview; `widensAgentSettings` remains a hard reject.
- Tool flow:
  1. `preview: true` → validate, write `pending`, return `{previewId, changes[], expiresAt}`. No mutation.
  2. Owner confirms via IPC → `confirmed`.
  3. Tool retries with `previewId` and payload hash → atomic claim to `applying` → apply → `applied`/`failed` + `result_json`.
  4. Missing/expired/cancelled/applying/already-used/changed payload → reject; no mutation.
- `update_profile` and `update_agents` share `agent-runtime-change.ts`.

## 8. IPC (additive, optional for old renderers)

- `modelAudit:list` → findings summary plus `summaryAlert` (the first-run summary) and recent alerts.
- `modelAudit:listAlerts` → outbox/alert history for the panel.
- `modelAudit:setExpectation` / `setCritical` → owner-only.
- `modelAudit:listApproved` / `setApproved` → owner-only.
- `modelAudit:listPreviews` → pending/confirmed/applying/failed previews.
- `modelAudit:confirmPreview` / `cancelPreview` → owner-only.
- Sender validation: these methods are callable only from the trusted renderer/main path, not from an agent tool context. A test calls each from an untrusted sender and expects rejection.
- No new `AgentEvent` variant; the panel refreshes on focus and after its own actions.

## 9. Migration and Test Vehicles

- Migration `0074-model-audit.ts`: seven tables, small indexes, no `orchestration_events` index, no seed. Register it in `src/backend/migrations/registry.ts` and add the schema-history entries to `src/backend/openbot-database-schema-history.json`.
- Migration test: `src/backend/model-audit-migration.test.ts` (repo convention `src/backend/*-migration.test.ts`), run with `bun run test:desktop -- src/backend/model-audit-migration.test.ts`.
- No `MEASURED_LARGE_TABLE_CHANGES` entry is needed because no large table is altered, rebuilt, or indexed. If that changes, run `bun scripts/migration-large-db-e2e.ts --from=73` and record time/disk/memory.
- E2E: `scripts/model-audit-e2e.ts`, `scripts/model-guard-e2e.ts`; no unit tests for the audit/guard (`AGENTS.md:396-406`).
- Fixtures: `adlc/issue-42/fixtures/incident-agents.json` with the real 10 BigPickle, 14 Hydrogen, and 3 critical IDs.

## 10. Fail-safe Defaults

- New tables empty; old code ignores them; previous-release DB opens.
- Audit default on (read-only); guard default `off` until Gate 4, then `enforce`; `shadow` optional. Missing config → audit on, guard off with one warning.
- Provider/catalog not ready → system notice; no drift alerts.
- Preview store failure → agent-initiated runtime changes refused.
- Outbox send failure → `failed`; retry next run; no duplicate panel entry.
- Crash during apply → `applying` → `failed` after 10 minutes with an unknown/partial result; no retry.

## Checkpoint

- [ ] Human sign-off on spec.md (revision 3).
- [ ] Architect review pass 3 `APPROVED`.
