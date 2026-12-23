# ADLC Context Layer — issue 93

## 1. Tool inventory

| Area | File | Access |
| --- | --- | --- |
| Prompt answer path | `src/backend/agent/attention-registry.ts:992-1087` (`respondToPrompt`) | Write |
| API key save path | `src/backend/agent/attention-registry.ts:1089-1150` (`#saveApiKeyAnswer`) | Read |
| Prompt close and expiry | `src/backend/agent/attention-registry.ts:2753` (`#expirePrompt`), `:2765` (`#closePrompt`) | Write |
| Persisted resolution | `src/backend/agent/attention-registry.ts:3120` (`#resolvePersistedPrompt`) | Write |
| Pending prompt record | `src/backend/agent/attention-registry.ts:149-167` (`PendingPrompt`) | Write |
| Trace sink | `src/main/trace-file.ts:9-14` (`TraceSpan`), `:43-55` (`record`), `:162-172` (`parseLine`), `:21` (2 MB limit) | Write |
| Trace test | `src/main/trace-file.test.ts` | Write |
| Server wiring | `src/backend/agent-service.ts:490` (`AgentServiceOptions`), `:1372` (`new AttentionRegistry`); `src/main/application-services.ts:2333`, `:4102` (`TraceFile`) | Write |
| Phone guard | `apps/mobile/src/features/workspace/context/mobile-workspace-context.tsx:3056-3081` | Write |
| Phone transport | `apps/mobile/src/features/workspace/components/team-transport-shared.ts:266-267` (409 to `InactiveRequestError`) | Read |
| Phone controller | `apps/mobile/src/features/chat/components/use-question-prompt.ts:60-160` | Write |
| Phone status text | `apps/mobile/src/features/chat/components/chat-ui-block-cards.tsx:109-132` (`PromptStatus`) | Write |
| Approval card pattern | `apps/mobile/src/features/chat/components/chat-approval-card.tsx:96-101`, `:143-150` | Read |
| Error type | `apps/mobile/src/features/workspace/model/pending-approvals.ts:6` (`InactiveRequestError`) | Read |
| Phone support log | `apps/mobile/src/features/support/model/support-log.ts:211` (`supportLog.add(level, source, message)`) | Read and call |
| i18n keys | `packages/i18n/src/messages/*/mobile/chat.ts`, `packages/i18n/src/messages/*/mobile/workspace.ts:24` | Read, reuse |
| E2E harness | `scripts/ui-blocks-e2e.ts` (drives `AttentionRegistry`, writes `report.json`) | Write |
| Contract helper | `packages/contracts/src/ui-blocks.ts:884-899` | Read only |
| Validation rules | `packages/contracts/src/ui-blocks.ts:496-591` | Read only, MUST NOT change |

## 2. Facts that the plan depends on

- `uiBlockResponseFromAnswers` accepts a partial form answer as a text response
  (`packages/contracts/src/ui-blocks.ts:884-899`). The server does not refuse a missing required field.
- The phone refuses the answer locally at `mobile-workspace-context.tsx:3074-3075` when the server is
  not online or the prompt is not in the active turn.
- `team-transport-shared.ts:266-267` already turns a 409 on `respond.prompt` into
  `InactiveRequestError` with the message `mobile.workspace.error.formUnavailable`.
- `use-question-prompt.ts:97-100` stores `failedAnswers` and no message. `PromptStatus` renders the
  generic text (`chat-ui-block-cards.tsx:124-128`).
- `trace-file.ts` writes only `kind/name/durationMs/outcome` today (`:43-55`). `parseLine` accepts a
  fixed kind set (`:162-172`).
- `TraceFile` is created at `application-services.ts:4102`, after `AgentService` at `:2333`.
  `AgentServiceOptions` has no trace field (`agent-service.ts:490`).
- `PendingPrompt` has no start time (`attention-registry.ts:149-167`).
- `#closePrompt` calls `#resolvePersistedPrompt` (`attention-registry.ts:2785`). Two emitters would
  write two resolve lines for one close.
- `supportLog.add` takes a source from `"app" | "network" | "connection" | "console"`
  (`support-log.ts:4`). The excerpt runs `maskIdentifiers`, which replaces UUIDs with `[id]`
  (`support-log.ts:61-68`, `packages/logging/src/identifiers.ts:38`). The raw cache keeps the UUID
  (`support-log.ts:109-110`).

## 3. Toolchain

- Runtime: Bun. E2E scripts run with `bun scripts/<name>.ts`.
- Type check: `bun run typecheck:node`, `bun run typecheck:mobile`.
- Lint: `bun run lint`, `bun run mobile:lint`.
- Trace test: `bun run test:desktop -- src/main/trace-file.test.ts`.
- Test policy: E2E scripts under `scripts/` are the default. Vitest is permitted for migrations, the
  renderer-to-main trust boundary, secret redaction on log/export/send paths, and lint/UI check rule
  fixtures (`AGENTS.md` Tests, lines 404-414).

## 4. Constraints

- No secret value in any file that the E2E writes.
- Trace rotation limit: 2 MB per file (`trace-file.ts:21`). Two lines per prompt is safe.
- The E2E report goes to `.openbot-build/` and stays out of git.
- The worktree has no `node_modules`. The implementer must install dependencies before the gates run.

## 5. Known unknowns

- The phone support log for 2026-12-08 18:25–18:35 is not available.
- The phone app has no automated UI test runner. Message checks are manual.
- The diagnostics export (`maintenance-service.ts:207`) includes only `trace.summarize()`. It has no
  `requestId` or `reason`. Support must read `trace.ndjson` on the host, or the export must add the
  last N `attention` lines.
