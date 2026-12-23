# ADLC Stage 3 — Plan

- Issue: #93
- Status: draft, waits for owner approval (Gate 3)
- Rule: do not write implementation code before the owner approves this plan.

## 1. Decisions this plan takes

D1. Restore delivery. Remove the local prompt lookup. The server decides if the prompt is open.
D2. Status-based messages. No wire change. No new code field.
D3. The partial-form text fallback stays a known defect and gets a separate issue.
D4. The trace is the first evidence. The phone log is requested once and is not a blocker.
D5. A bounded tombstone (256 entries) supplies the inactive fields (owner Q5).
D6. A new prompt does not close an open prompt in this scope. The `new-prompt` trigger is removed.
D8. The support excerpt masks the requestId to `[id]`; the raw cache keeps it (owner Q6).

## 2. Phases

### Phase 0 — Evidence capture (no code)

- [ ] Ask the owner for the phone support log of 2026-12-08 18:25–18:35 ICT. If it does not arrive,
  continue. The trace is the first evidence (D4).
- [ ] Record the phone app version and the server build. Mark the version "unknown" if the user cannot
  provide it.

### Phase 1 — Red tests

- [ ] `scripts/ui-blocks-e2e.ts`:
  - Inject a trace callback into the `AttentionRegistry` options.
  - Answer a prompt. Assert one `attention.prompt.respond` span with `outcome=ok` and one
    `attention.prompt.resolve` span with `status=answered`, `trigger=answer`.
  - Expire a prompt by turn end. Assert one resolve span with `status=expired`, `trigger=turn-end`.
  - Answer a closed prompt. Assert one respond span with `outcome=inactive` and the tombstone fields.
  - Pass a callback that throws on answer and on close. Assert that both still succeed.
  - Submit the secret `e2e-prompt-secret-4be1c0d7` through a secret prompt. Assert:
    - the value is absent from `report.json` and `conversation.json`
    - `detail` keys are a subset of the allowed list
  - Submit a `scope`-only form. Record the result as the known-defect evidence.
  - Write the spans to `.openbot-build/ui-blocks-e2e/report.json`.
- [ ] `src/main/trace-file.test.ts`:
  - Record an `attention` span with `detail`. Flush, read `trace.ndjson`, assert the line keeps
    `detail`.
  - Record a span without `detail`. Assert the existing five-key set still passes.
  - Record a `sk-…` value in `detail`. Assert the pattern redaction (this checks the sink, not the
    prompt rule).
- [ ] Run `bun run test:ui-blocks` and `bun run test:desktop -- src/main/trace-file.test.ts`.
  The new attention assertions fail. The existing five-key assertion still passes.

### Phase 2 — Server tracing (Green)

- [ ] `src/main/trace-file.ts`: add `"attention"` to `TraceSpan["kind"]` (`:9-14`); add the optional
  `detail` bag; write it in `record()` (`:43-55`); accept it in `parseLine()` (`:162-172`).
- [ ] Define `AttentionTraceSpan` in `src/backend/agent/attention-registry.ts`. Do not import
  `src/main` types. Adapt it at the wiring point.
- [ ] `PendingPrompt`: add `openedAt: number` (`:149-167`) and set it at the four `#prompts.set` sites.
- [ ] Add the tombstone map `#recentPrompts` (maximum 256). Write on store. Delete after resolve.
- [ ] Add `#emitPromptResolved(pending, status, trigger)` with `try/catch` inside. Call it at the top of
  `#resolvePersistedPrompt` (`:3120`), before the message guard at `:3129`, so a missing message still
  writes the line. Add `trigger?: PromptResolveTrigger` as the **last** optional parameter; keep the
  current `uiBlockState`, `vaultSaved`, and `preview` parameters.
- [ ] `#closePrompt` (`:2765`): add `trigger` as the last parameter. `#closeForUserMessage` (`:2621`)
  passes `cancel`. `#expirePrompt` (`:2753`): add `trigger`; pass the real reason at `:2563`, `:2638`,
  `:2650`, `:2665`, `:2675`, `:2719`. Use `cleanup` when the reason is not clear.
- [ ] Start the respond span at the top of `respondToPrompt` (`:992`), before `#saveApiKeyAnswer` and
  `#saveVaultAnswer` (`:997-999`). Read `#prompts.get` for the fields. Wrap the body.
  Emit `outcome=ok` on success. Emit `outcome=inactive` from the missing-prompt branch and
  `outcome=invalid` for save and validation errors, with `reason`.
- [ ] Type the callback as `(span: AttentionTraceSpan) => void`.
- [ ] `AgentServiceOptions` (`agent-service.ts:490`): add the optional callback; forward it at `:1372`.
- [ ] `application-services.ts`: move `new TraceFile` (`:4102`) above `new AgentService` (`:2333`).
  Pass the callback at `:2333`. Keep the teardown entry.
- [ ] Run both Red tests. They must pass.

### Phase 3 — Phone (Green)

- [ ] `mobile-workspace-context.tsx:3056-3081`: remove the `message?.questionPrompt` and `hostWaits`
  lookup. Keep the offline check. Send the request.
- [ ] Remove the now-unused `snapshot`, `waits`, `message`, `hostWaits`, and the `hostAwaitsQuestion`
  import (`:356`). `mobile:lint` must pass.
- [ ] `use-question-prompt.ts`: keep `failedAnswers`; add `failureMessage`, `retryable`, and `terminal`.
  - `InactiveRequestError` (`pending-approvals.ts:6`): `failureMessage = error.message`,
    `retryable = false`, `terminal = true`.
  - Any other error: `failureMessage = mobile.chat.question.sendFailed`, `retryable = true`.
  - `disabled` includes `terminal`.
- [ ] `chat-ui-block-cards.tsx:109-132` (`PromptStatus`): render `failureMessage`. Show Retry only when
  `retryable` is true.
- [ ] `chat-location-request.tsx:199-203` and `chat-vault-request.tsx:145-149`: render
  `failureMessage ?? mobile.chat.question.sendFailed` instead of the constant.
- [ ] Record one `supportLog.add("warn", "app", ...)` line with `reason` and `requestId`
  (`support-log.ts:4`, `:211`). No field value, no `answers` object. The excerpt masks the UUID to
  `[id]`; the raw cache keeps it (D8).
- [ ] Run `bun run typecheck:mobile` and `bun run mobile:lint`.

### Phase 4 — Verification and delivery

- [ ] Manual phone checks from `eval_harness.md`. Record the result.
- [ ] Add `changelog.d/issue-93-question-submit.md` and `apps/mobile/changelog.d/issue-93-question-submit.md`.
- [ ] Keep `diagnostics/2026-12-08-ask-card-submit-fail.md` in the MR.
- [ ] Open one merge request. Link #93. Do not close #93 until the owner confirms the fix on a phone.
- [ ] If delivery is wrong after release, roll back the phone with `bun run mobile:ota:rollback`.

## 3. Known defect (out of scope)

- An incomplete form resolves as a text answer (`ui-blocks.ts:884-899`). The agent is told the user
  answered, but no key is saved. The E2E records this as `known-defect`. Open a follow-up issue.

## 4. Impact and risk

| Risk | Level | Control |
| --- | --- | --- |
| A stale card sends a request that returns 409 | Low | The phone shows the 409 message, hides Retry, and locks the card |
| A throwing trace callback fails an answer or a close | High | `try/catch` inside the emitter plus Red tests |
| Trace grows too fast | Low | Two lines per prompt; 2 MB rotation |
| Secret leaks into trace | High | Field ids only; explicit Red test with a non-pattern value |
| N-1 phone breaks | Low | No wire change |

## 5. Rollback

- Server: revert the merge commit. The trace kind is additive.
- Phone: `bun run mobile:ota:rollback` to the previous build. No data migration.
- No config flag is necessary. This is a message and delivery change with no schema.

## 6. Parallel work

- One engineer for Phase 2 (server), one for Phase 3 (phone). Phase 1 blocks both.

## 7. Human checkpoint

- [ ] Owner approves `intent.md`.
- [ ] Owner approves this plan. Then the owning engineer writes code.

Note: the reviewer (`review.md`) must approve before the owner reads the plan.
