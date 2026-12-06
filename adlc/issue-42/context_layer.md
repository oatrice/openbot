# ADLC Stage 2 (Supplement) — Context Layer (revision 3)

## Workspace

- Worktree: `.worktrees/feat-issue-42-model-drift-audit`
- Branch: `feat/issue-42-model-drift-audit`
- Base: `gitlab/main` at `7b6f88aa74`
- Package manager: `bun`; tests are E2E scripts unless the area is on the protected Vitest list.

## Tool Inventory & Permissions

| Tool / path | Access | Use |
|---|---|---|
| `src/backend/agent-store.ts` | Read; narrow additive write | Current state; best-effort `model_change_log` insert |
| `src/backend/agent-service.ts` | Read; narrow hook | `#landOnStartingChoice`, auto-switch trigger |
| `src/backend/agent/custom-endpoints.ts` | Read; narrow hook | `moveAgentsOffUnlistedModels` trigger |
| `src/backend/agent/update-agents-tool.ts` | Read/write | Preview/confirm flow via shared service |
| `src/backend/agent/openbot-tool-router.ts` | Read/write | `update_profile` must call the same guard |
| `src/backend/agent/profile-tools.ts` | Read/write | Add optional preview/confirmation fields to both schemas |
| `src/backend/agent-runtime-change.ts` (new) | Write | Shared preview/claim/apply service |
| `src/backend/model-audit.ts` (new) | Write | State-first sweep, classifier, findings, outbox |
| `src/backend/migrations/0075-model-audit.ts` (new) | Write | Seven empty tables; no `orchestration_events` index |
| `src/backend/migrations/registry.ts` | Read/write | Register 0075 |
| `src/backend/openbot-database-schema-history.json` | Write | Add 0075 entries |
| `src/backend/model-audit-migration.test.ts` (new) | Write | Migration harness |
| `src/backend/database/agent-roster.ts` | Read | Confirm `agent.model-changed` retention |
| `packages/contracts/src/agent-providers.ts` | Read | `isFreeOpencodeModel` / `FREE_TIER_MODEL_IDS` |
| `packages/contracts/src/ipc-agent-events.ts` | **Read only** | Closed union; do not add a variant |
| `src/renderer/src/features/agents/remote-agent-admin.ts` | Read/write | Audit panel + expectation action |
| `src/renderer/src/features/agents/agent-event-bridge.tsx` | Read only | Not a model-drift event source; no new case |
| `src/renderer/src/features/settings/notification-levels-store.ts` | Read only | Settings matrix, not a delivery channel |
| Test DB / temp dir | Write | E2E and migration harness |
| `listModels()` / `providerStatuses()` | Read | Runtime catalog + readiness |
| Network, key vault, provider credentials | **No** | Out of scope |

## Grounding Knowledge & Drift Prevention

- `agent.model-changed` is emitted **only** when `initiatingAgentId` is defined; auto-switch paths write `agent.updated`, which is pruned. This is the reason detection must be state-first.
- `agent-roster.ts` keeps `agent.model-changed` when pruning older roster events; it is useful enrichment, not a complete audit log.
- `update_agents` and `update_profile` are two independent write paths today; a guard in only one is bypassable.
- `AgentEvent` is a closed union with an explicit `isAgentEvent` switch; a new variant is not N-1-safe. Use additive query IPC and a panel.
- `notification-levels-store.ts` is the per-agent notification settings matrix, not a delivery channel; do not claim it sends owner alerts.
- `isFreeOpencodeModel` / `FREE_TIER_MODEL_IDS` already define free models; use them instead of a new string check.
- Migrations import only `node:*`, `@openbot/logging`, `./runtime-values`, earlier migrations, and `import type` from `./migration`; `listModels()` cannot run there. Seed at startup.
- Latest migration is `0073`; `registry.ts` is ordered; `check:migrations` compares against the newest release tag. Add the registry entry, `src/backend/openbot-database-schema-history.json`, and the migration harness.
- `model_change_log` is the small, additive enrichment log; it avoids scanning or indexing `orchestration_events`. `AgentStore.updateAgent` gains optional `changeSource` (`tool`/`auto`/`owner`/`unknown`) so actor attribution is not guessed; a forced log-insert failure must not block the model update.
- The outbox has one consumer, `drainModelAuditOutbox()`, called at the end of each audit run and at startup; it claims a row, increments attempts, sends, and acks `sent`/`failed`. Stale `sending` is recovered at startup.
- Re-read these files at implementation time; this is a snapshot.

## Token & Latency Budget

- No LLM call, embedding, or prompt. Token budget: 0.
- Audit: one read of the small `model_change_log` plus one 92-row roster sweep; not on the chat turn path. No scan/index of `orchestration_events`.
- UI: one summary query on focus; no per-message query.
- Notification: one outbox row per episode; retry on next audit, not a tight loop.
- `orchestration_events` is ~11.9 GB in the repo's large-table guidance; do not scan or index it. Use `model_change_log` and `projection_agents`; never full-scan the event table. If an event index is ever added, run `bun scripts/migration-large-db-e2e.ts --from=73` and record the numbers.

## Security & Data Rules

- Never log provider tokens, key-vault contents, or message content.
- Findings contain agent ids, model ids, reason, actor kind, timestamps, and catalog evidence only.
- The owner confirmation is a speed bump, not an authorization boundary; state this in the ADR. An agent with Computer Use could click the UI.
- `access`/`computerUse` are never part of a preview; keep the hard reject.
