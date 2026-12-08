# ADLC Stage 4 — Evaluation Harness

- Issue: #93
- All checks are deterministic. No model call.

## 1. Commands

| Purpose | Command | Writes | Must pass |
| --- | --- | --- | --- |
| Prompt E2E | `bun run test:ui-blocks` | `.openbot-build/ui-blocks-e2e/report.json`, `conversation.json` | Yes |
| Trace sink | `bun run test:desktop -- src/main/trace-file.test.ts` | temporary `trace.ndjson` | Yes |
| API key E2E | `bun run test:agent-api-keys` | `.openbot-build/agent-api-keys-e2e/` | Yes |
| Server types | `bun run typecheck:node` | — | Yes |
| Phone types | `bun run typecheck:mobile` | — | Yes |
| Phone lint | `bun run mobile:lint` | — | Yes |
| Repo lint | `bun run lint` | — | Yes |

## 2. Deterministic scenarios (E2E and trace test)

| # | Scenario | Artifact | Expected |
| --- | --- | --- | --- |
| 1 | Answer an open prompt | `report.json` | Respond span `outcome=ok`; resolve span `status=answered`, `trigger=answer` |
| 2 | Answer after a close | `report.json` | Respond span `outcome=inactive` with tombstone fields; resolve span `status=expired`, `trigger=turn-end` |
| 3 | Turn ends with an open prompt | `report.json` | Resolve span `status=expired`, `trigger=turn-end` |
| 4 | Throwing trace callback (answer and close) | `report.json` | Both still succeed |
| 5 | Secret `e2e-prompt-secret-4be1c0d7` | `report.json`, `conversation.json` | The value is absent; `detail` keys are a subset of the allowed list |
| 6 | Trace sink round-trip | `trace.ndjson` (temp) | `detail` is kept; five keys when absent |
| 7 | Trace sink pattern redaction | `trace.ndjson` (temp) | A `sk-…` value is redacted |
| 8 | `scope`-only form | `report.json` | Recorded as `known-defect`: text answer, no key saved |

## 3. Manual phone checks

| # | Step | Expected |
| --- | --- | --- |
| 1 | Stop the server. Tap an answer on an open card. | `Reconnect to answer this form.` The phone makes no request. |
| 2 | Start the server. Tap the answer. | The answer reaches the agent. |
| 3 | Open a card. On the desktop, send a message to the agent so the active turn changes. Tap the answer on the phone. | The phone sends the request. The agent gets the answer, or the phone shows `This form is no longer available.` and the card locks. |
| 4 | Open a card. Close the prompt from the desktop. Tap the answer on the phone. | `This form is no longer available.` Retry is hidden. The card locks. |
| 5 | Check `trace.ndjson` on the server. | One `attention.prompt.respond` line per attempt and one `attention.prompt.resolve` line per close. No field value. |

Record the phone model, the app version, and the server build in the MR.

## 4. Acceptance gate

- All commands pass.
- The manual checks pass on one iOS device.
- No secret in `report.json`, `conversation.json`, or `trace.ndjson`.
- `review.md` has verdict APPROVED.
