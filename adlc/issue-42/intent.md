# ADLC Stage 1 — Intent (revision 3)

- **Feature:** Model-assignment drift audit, owner alert, and bulk-change guardrail
- **Repository:** `oatricedev/openbot` (brownfield; local fork of `nightly-labs/openbot`)
- **Tracker:** `oatricedev/openbot#42`
- **Base:** `gitlab/main` at `7b6f88aa74`
- **Status:** Draft — Stage 1 sign-off pending; revised after adversarial review R1–R21 and B1–B5
- **Date:** 2026-12-06

## 1. Problem Statement & Outcome

Model assignments can change without the owner noticing. On 2026-11-30 a bulk update moved 16 agents from `opencode-go/deepseek-v4.1-flash` to the free `opencode/deepseek-v4.1-flash`. On 2026-12-04 that free entry disappeared and OpenBot moved 11 agents to `opencode/big-pickle`; one moved to `gemini-4-argon`. On 2026-12-01, 14 agents moved from `gemini-3.8-flash` to `gemini-4-hydrogen`. The only notice was a system message in each agent's own thread. Only 5 of 92 agents had an explicit backup model at that snapshot; today the live database has 15 with backups because ops card #6 fixed 10 of them.

**The incident was not fully evented.** `agent.model-changed` is written only when `initiatingAgentId` is defined (`src/backend/agent-store.ts:892-926`). Catalog-removal (`moveAgentsOffUnlistedModels`, `src/backend/agent/custom-endpoints.ts:553-608`) and starting-model (`#landOnStartingChoice`, `src/backend/agent-service.ts:3903-3921`) paths call `updateAgent` without an initiator, so they write `agent.updated`, which is pruned. The live database has 14 Hydrogen agents and **zero** `agent.model-changed` events for them.

**Outcome:** a state-first audit finds every current drift even when no event exists, reports one alert per drift episode, records actor/time only where the data supports it, and requires an explicit owner confirmation for any agent-initiated runtime change to another agent — through both `update_agents` and `update_profile`. The owner can cancel a pending change; critical agents have an approved paid fallback.

## 2. Context & Business Rules

### Target users

- The owner who runs the local OpenBot instance and pays for the model accounts.
- Agents that call `update_agents` or `update_profile` to change another agent's model.
- Operators who need an audit trail with honest “unknown” values.

### Decisions already settled with the requester

1. **State-first audit.** Every run classifies the current roster against policy. A new small `model_change_log` table is written by `agent-store` for every provider/model/effort change (including auto-switch paths with no initiator) and is used only to enrich actor/time/source; it never replaces the current-state sweep. `agent.model-changed` stays for compatibility.
2. **Do not claim a cause the data does not have.** The event payload has only `initiatingAgentId`, `targetAgentId`, `previous`, `next`. `catalog_removed` is claimed only when the previous model is absent from a ready catalog and the current is a known provider default; otherwise the reason is `provider_default`, `non_standard`, or `unknown`.
3. **Approved policy:** a versioned approved-model constant with **explicit providers** seeded at startup (not in a migration) plus optional per-agent expectations. Initial approved models: `opencode` / `opencode-go/deepseek-v4.1-flash`, `opencode-go/deepseek-v4-pro`, `opencode-go/gemini-4-argon`, `opencode-go/glm-5.3-flash`, `opencode-go/qwen3.8-flash`. Do not filter the seed by the live catalog; a temporarily unavailable model stays approved and is reported as `provider_unavailable`. Free models and `gemini-4-hydrogen` are not approved; the 14 Hydrogen agents are expected findings.
4. **Critical agents are explicit, not name-pattern matched.** The owner marks the three core agents by ID: DevOps `agent-94f368aa-3127-4506-906b-ad53139b5f42`, Backend `agent-50423412-45bb-43f3-ae9f-a9b009070758`, QA `agent-bc570a7a-b08b-44c3-8ad2-a05edd3a5cb2`. A critical agent needs at least one backup model that is in the approved list and is not free (`isFreeOpencodeModel` / `FREE_TIER_MODEL_IDS`).
5. **Guard both tools.** Any agent-initiated provider/model/reasoning-effort change to **another** agent requires an owner confirmation, whether it goes through `update_agents` or `update_profile`, and whether it touches one agent or many. This closes the single-update loop. Owner UI changes are immediate. A caller changing its own model is allowed but still audited.
6. **`access` and `computerUse` stay out of previews.** The existing `widensAgentSettings` hard reject remains; a bulk confirmation can never widen them.
7. **Preview lifecycle:** `pending → confirmed → applying → applied`, plus `cancelled`, `expired`, and `failed`. The owner confirms the preview in the app; the tool retries with the `previewId`, atomically claims it to `applying`, applies, then records `applied`/`failed`. A crash leaves `applying`; startup recovery marks it `failed` after 10 minutes with an unknown/partial result, and it is not retried. The calling agent cannot confirm its own preview.
8. **No new `AgentEvent`.** The renderer reads a new query-backed audit panel over additive IPC methods and refreshes on focus. Adding a new event variant to the closed `AgentEvent` union would break old renderers and is out of scope. The panel includes `listPreviews`; IPC sender validation is tested.
9. **First run does not flood.** On first run the audit sweeps current state, marks findings `baseline=1`, and sends one `first-run-summary` alert. Historical changes are not replayed. Later episodes (`baseline=0`) alert individually.
10. **Two finding kinds.** `drift` (current vs policy) and `fallback` (critical agent without an approved, non-free backup) are separate findings. A critical agent can have both; `missing_fallback` is never hidden by a first-match drift reason.
11. **Episode identity:** `finding_id` is a hash of agent + kind + current + expected; a reason change within the same episode updates the row but does not change `finding_id`, `occurrence`, or `alert_key`. A resolved episode that reopens gets a new occurrence.
12. **Test vehicle:** E2E scripts under `scripts/` (per `AGENTS.md:396-406`); Vitest only for the migration harness, trust boundary, or redaction. Fixtures: `adlc/issue-42/fixtures/incident-agents.json` with the real 10 BigPickle, 14 Hydrogen, and 3 critical IDs. The two card-mandated scenarios are required: “catalog entry disappears then reappears” and “bulk change cancelled”.
13. **No upstream duplicate:** `nightly-labs/openbot#24269` / PR `#24315` cover returning to an old model when the catalog lists it again.
14. **Actor attribution:** `AgentStore.updateAgent` gains an optional `changeSource` (`tool`/`auto`/`owner`/`unknown`, default `unknown`). Tool paths set `tool`; `moveAgentsOffUnlistedModels` and `#landOnStartingChoice` set `auto`; the owner UI path sets `owner`. The log never claims `auto`/`owner` from a missing initiator alone.
15. **First-run summary surface:** `modelAudit:list` returns the summary alert and recent alerts, so the one summary is visible in the panel; it is not only a log line.

### Non-goals

- Automatic remediation of drifted agents.
- A security authorization boundary: owner confirmation is a human-in-the-loop speed bump; an agent with Computer Use could click the UI. State this in the ADR.
- Replacing the model catalog, provider accounts, or `backupModels`.
- Changing `agent.model-changed` payload semantics.
- Mobile parity.
- A full settings redesign.

## 3. Permission Boundaries & Constraints

### MUST NOT TOUCH

- `agent.model-changed` payload shape and its event name. The audit must read it without changing it. A narrow additive insert into `model_change_log` in `agent-store` is allowed; it must not change the event or block the model update if the log insert fails.
- The closed `AgentEvent` union (`packages/contracts/src/ipc-agent-events.ts`); do not add a new variant. New IPC methods must be additive and optional for old renderers.
- An index or rewrite of the 11.9 GB `orchestration_events` table. Use the small `model_change_log`; if an event index is ever added, run `bun scripts/migration-large-db-e2e.ts --from=73` and record the numbers.
- `access` / `computerUse` widening rules and `widensAgentSettings`.
- Destructive migrations; migration imports are limited to `node:*`, `@openbot/logging`, `./runtime-values`, earlier migrations, and `import type` from `./migration` (`src/backend/AGENTS.md:28-42`).
- Provider credentials, key vault, and the model catalog.
- The issue #3 artifacts in the root `adlc/`; this plan lives in `adlc/issue-42/`.

### Write permissions

- Backend: `src/backend/agent/`, `src/backend/database/`, `src/backend/migrations/`.
- Renderer: agent settings / audit panel only.
- Tests: `scripts/*-e2e.ts`, migration Vitest, and redaction/trust-boundary Vitest only.

## 4. Evidence for Next Step

- `update_agents` applies immediately and has no preview (`src/backend/agent/update-agents-tool.ts`).
- `update_agents` schema has no `backupModels`; `update_profile` has it (`src/backend/agent/profile-tools.ts:160-195`).
- `update_profile` accepts any `agentId` and calls `updateAgent` with no guard (`src/backend/agent/openbot-tool-router.ts:3795-3902`); it is the bypass.
- `agent.model-changed` is conditional on `initiatingAgentId` (`src/backend/agent-store.ts:892-926`); auto-switches write `agent.updated`.
- The live database: 92 agents, 14 `antigravity/gemini-4-hydrogen`, 0 model-changed events for those 14, 115 historical model-changed events, 15 agents with backups today.
- Fixture file: `adlc/issue-42/fixtures/incident-agents.json` names the real 10/14/3 IDs and the snapshot time.
- `model_change_log` is the small, additive enrichment log; it avoids scanning or indexing `orchestration_events`.
- `isFreeOpencodeModel` / `FREE_TIER_MODEL_IDS` exist (`packages/contracts/src/agent-providers.ts:663-679`).
- The latest migration is `0073`; registry is `src/backend/migrations/registry.ts:66`.
- `AGENTS.md:396-406` requires E2E tests; Vitest only for migrations, trust boundary, redaction, and lint/UI fixtures.

## Checkpoint

- [x] Human sign-off on intent.md (revision 3), 2026-12-06.
- [ ] Confirm the single-agent rule: any agent-initiated model change to another agent needs owner confirmation (recommended).
- [ ] Confirm the initial approved-model list and the three critical agent IDs.
