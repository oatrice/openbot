# ADLC Stage 2 — Specification

- Issue: #93
- Intent: `intent.md` (this folder)

## 1. User stories

### US1 — Offline

```gherkin
Given the phone shows an open prompt card
And the phone sees the server as not online
When the user taps an answer
Then the card shows mobile.chat.question.reconnect
And no HTTP request starts
```

### US2 — Open prompt, phone snapshot stale

```gherkin
Given the phone shows a prompt card
And the server has the prompt open
And the phone cannot find the prompt in the active turn of its snapshot
When the user taps an answer
Then the phone sends the answer
And the answer reaches the agent
```

### US3 — Closed prompt

```gherkin
Given the server closed the prompt
When the phone sends the answer
Then the server returns HTTP 409
And the phone shows mobile.workspace.error.formUnavailable
And the card hides Retry and stops accepting answers
```

### US4 — Server error

```gherkin
Given the server fails the answer with a 5xx error
When the phone sends the answer
Then the card shows the generic message
And Retry stays available
```

### US5 — Trace on answer

```gherkin
Given an answer attempt reaches the server
When the server accepts or refuses it
Then the server writes one attention.prompt.respond trace line
And the line has requestId, outcome, reason, and field ids
And the line has agentId, turnId, and ageMs when the prompt is known
And the line has no field value
```

### US6 — Trace on close

```gherkin
Given a prompt closes without an answer
When the turn ends, the prompt times out, the user cancels, or a cleanup runs
Then the server writes one attention.prompt.resolve line
And the line has requestId, status, trigger, and ageMs
```

## 2. Deterministic boundary

All work is deterministic. No model call, no prompt change, no evaluation suite.

## 3. Phone failure mapping

No classifier module. No wire change. The phone maps the error it already has.

| Cause | Source | Message | Retry |
| --- | --- | --- | --- |
| Server not online | `canSend` is false; the card already shows the reconnect text | `mobile.chat.question.reconnect` | No request |
| Prompt closed | `InactiveRequestError` from a 409 (`team-transport-shared.ts:266-267`) | `error.message` (`mobile.workspace.error.formUnavailable`) | Hidden |
| Any other error | transport or server | `mobile.chat.question.sendFailed` | Shown |

The controller keeps `failedAnswers` and adds `failureMessage: string | null`, `retryable: boolean`, and
`terminal: boolean`. The location and vault cards already read `failedAnswers`; they switch to
`failureMessage`. `PromptStatus` (`chat-ui-block-cards.tsx:109-132`) renders the message and shows
Retry only when `retryable` is true. On a 409 the hook sets `terminal` and `disabled` includes it.

The resolution-card text `mobile.chat.question.formExpired` is separate. It describes a resolved card.
It is not the 409 message.

## 4. Delivery change

`mobile-workspace-context.tsx:3074-3075` refuses the answer when the phone cannot find the prompt in
the active turn. Remove that check. Keep the offline check. The server answers 409 when the prompt is
closed.

Remove the now-unused values and the import: `snapshot`, `waits`, `message`, `hostWaits`, and
`hostAwaitsQuestion` (`mobile-workspace-context.tsx:3059-3073`, import at `:356`).

Reason: in the incident the prompt was open on the server. A local snapshot must not decide if the
server still holds the prompt.

## 5. Server trace contract

Top-level mapping: `TraceSpan.kind` is `attention`. `TraceSpan.outcome` is the prompt outcome.
`TraceSpan.durationMs` is the handling time and is not `ageMs`. `ageMs` stays in `detail`.

Event `attention.prompt.respond`:

| Field | Type | Rule |
| --- | --- | --- |
| `requestId` | string | always |
| `agentId` | string | when the prompt is known (tombstone) |
| `turnId` | string | when the prompt is known (tombstone) |
| `ageMs` | number | when the prompt is known (tombstone) |
| `outcome` | top-level | `ok` / `inactive` / `invalid` / `mismatch` / `forbidden` |
| `reason` | string | in `detail`, if any |
| `presentFieldIds` | string[] | in `detail`, field ids only |
| `missingFieldIds` | string[] | in `detail`, field ids only |

Event `attention.prompt.resolve`:

| Field | Type | Rule |
| --- | --- | --- |
| `requestId` | string | always |
| `status` | top-level outcome | `answered` / `expired` / `cancelled` |
| `trigger` | string | `answer` / `turn-end` / `timeout` / `cancel` / `clear` / `cleanup` |
| `ageMs` | number | time since the prompt opened |

Allowed `detail` keys: `requestId`, `agentId`, `turnId`, `ageMs`, `reason`, `presentFieldIds`,
`missingFieldIds`. No other key. No value from a field.

Emitter rules:

- One emitter: `#resolvePersistedPrompt(pending, resolution, uiBlockState?, vaultSaved?, preview?, trigger?)`.
  `trigger` is the last optional parameter, so the current call sites keep their arguments.
- The emitter runs **before** the message guard (`attention-registry.ts:3129`). The line is written
  even when the message is missing, and the tombstone entry is deleted.
- `#closePrompt(requestId, pending, result, resolution, uiBlockState, trigger)` passes its trigger.
  It does not emit directly.
- `#closePrompt` has two callers: `#closeForUserMessage` (`:2621`, `trigger=cancel`) and
  `#expirePrompt` (`:2753`, trigger from its call site).
- `#expirePrompt` gains a `trigger` parameter. Pass the real reason at `:2563`, `:2638`, `:2650`,
  `:2665`, `:2675`, `:2719`. Use `cleanup` when the reason is not clear.
- The answer path passes `answer` and only for `status=answered`. A cancelled resolution never uses
  `trigger=answer`.
- `#emitPromptResolved` wraps the callback in `try/catch`. A trace failure never blocks a close,
  a timer, or an answer.

Tombstone:

- Add a bounded map `#recentPrompts: Map<requestId, { agentId, turnId, openedAt }>`, maximum 256.
- Write it when a prompt is stored. Delete the entry after the resolve line is written.
- On `inactive`, read the tombstone for `agentId`, `turnId`, and `ageMs`. If it is absent, omit those
  fields and set `detail.reason=unknown-prompt`.

Sink changes:

- `TraceSpan` gains an optional `detail` bag (`Record<string, string | number | string[]>`).
- `record()` writes `detail` when present (`trace-file.ts:43-55`).
- `parseLine()` accepts `kind: "attention"` and keeps the detail (`trace-file.ts:162-172`).
- `name` is constant per event.
- `PendingPrompt` gains `openedAt: number`, set at each `#prompts.set` site.

## 6. Secret control

The trace carries field ids only. The E2E submits a non-pattern value `e2e-prompt-secret-4be1c0d7`
through a secret prompt and asserts that the value is absent from `report.json` and `conversation.json`.
It also asserts that `detail` keys are a subset of the allowed list and that no detail value contains
the secret. `redactValue` is pattern-based (`packages/logging/src/index.ts:411-413`), so the test does
not rely on redaction.

## 7. Backward compatibility

- No wire change. An N-1 phone sends the same payload.
- The trace kind is additive. Old readers ignore it.
- An N-1 server writes no `attention` line. Presence is evidence. Absence is not proof
  (`intent.md` section 3, G3).

## 8. Acceptance criteria

1. US1–US6 pass.
2. `bun run test:ui-blocks` passes and asserts:
   - respond span `outcome=ok` and resolve span `status=answered`, `trigger=answer`
   - respond span `outcome=inactive` and resolve span `status=expired`, `trigger=turn-end`
   - a throwing callback does not fail an answer or a close
   - the secret is absent from `report.json` and `conversation.json`
   - the `scope`-only partial form is recorded as a known defect
3. `bun run test:desktop -- src/main/trace-file.test.ts` passes and asserts the `attention` line with
   `detail`, the existing five keys when `detail` is absent, and pattern redaction.
4. `bun run typecheck:node`, `bun run typecheck:mobile`, and `bun run mobile:lint` pass.
5. The manual phone checks in `eval_harness.md` pass on one iOS device.

## 9. Out of scope

- The partial-form text fallback (known defect, separate issue).
- The upstream expired-form fix (PR #26163).
- A retry queue that sends answers without the user.
- A new prompt closing an open prompt.
