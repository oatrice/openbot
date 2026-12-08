# ADLC Stage 1 — Intent

- Issue: [oatricedev/openbot#93](https://gitlab.com/oatricedev/openbot/-/work_items/93)
- Date: 2026-12-08
- Status: draft, waits for owner sign-off

## 1. Problem

A user taps a choice on a phone prompt card. The phone shows `Couldn't send your answers. Please try again.`
The Retry button shows the same message. The card stays open. The answer never reaches the agent.

The incident on 2026-12-08 (18:25–18:33 ICT) shows three problems:

1. The user cannot recover. The most likely cause is a local refusal before the request. A transport
   failure is also possible and not excluded (see `diagnostics/2026-12-08-ask-card-submit-fail.md`).
2. The user cannot tell what failed. The message is the same for four different causes.
3. Support cannot diagnose it. The server writes no prompt event to its trace logs.

## 2. Impact

- The user loses typed input. For a secret field, the value is lost with no record.
- The agent waits until the turn ends. In the incident, the prompt expired at 18:48.
- Support needs the phone support log for every report, and that log is not always available.

## 3. Goal

G1. The phone sends the answer to the server, and the server decides if the prompt is still open.

G2. The phone shows a different message for each failure class: offline, form closed, server error.

G3. The server writes one trace line for each prompt answer attempt and each prompt close.
Presence of the line is evidence that the attempt reached the server. Absence is consistent with a
phone-side failure, but it is not proof: the sink drops lines on overflow, ignores append errors, and
keeps about two files (`trace-file.ts:44`, `:91`, `:151`). An N-1 server writes no line at all.

## 4. Success criteria

S1. Given the phone is offline, the card shows the reconnect message, and no HTTP request starts.

S2. Given the prompt is open on the server, the answer reaches the agent, even if the phone cannot
find the prompt in its snapshot.

S3. Given the server returns 409, the phone shows `mobile.workspace.error.formUnavailable`, hides
Retry, and stops accepting answers on the card.

S4. Given the server receives an answer attempt, the trace has one `attention.prompt.respond` line
with `outcome`, `reason`, and field ids. The line has no field value.

S5. Given a prompt closes without an answer, the trace has one `attention.prompt.resolve` line with
`status`, `trigger`, and `ageMs`.

S6. Given a 5xx error, the card shows the generic message and Retry stays available.

S7. The phone messages use existing i18n keys. No new key is necessary.

S8. No log line contains a secret field value. A test asserts this.

## 5. Non-goals

- Do not change the prompt wire shape. `RespondToPromptInput` stays `{requestId, answers}`.
- Do not add server-side retries. The user keeps control of Retry.
- Do not change the desktop answer flow.
- Do not change the partial-form policy. Today an incomplete form resolves as a text answer
  (`ui-blocks.ts:884-899`). That is a known defect. Track it in a separate issue.
- Do not change prompt-close behavior. A new prompt does not close an open prompt in this scope.
- Do not fix the upstream expired-form bug. Upstream PR #26163 covers it.

## 6. Negative constraints (MUST NOT TOUCH)

- No database schema change.
- No secret value in any log, trace, or error message.
- No change to `packages/contracts/src/ui-blocks.ts` validation rules.
- No new dependency in the phone app.

## 7. Assumptions

- The phone app and the server update separately. The change works with N-1 on both sides.
- The server trace sink is available in the hosted build.
- A 409 from the server is the authoritative "prompt closed" signal
  (`src/main/team-api/route-agents.ts:440-448`).

## 8. Open questions for the owner

Q1. Do we restore answer delivery, or only improve the message? Recommended: restore delivery.
The local lookup is the likely failing predicate, and the server already answers 409.

Q2. Do we accept status-based messages (no wire change) now, and add a machine-readable code later?

Q3. Do we keep the partial-form text fallback as a known defect with a separate issue? Recommended: yes.

Q4. Do we accept that the phone support log for 18:25–18:35 ICT is not available, and that the trace
is the first real evidence?

Q5. Do we accept a bounded tombstone (last 256 prompts) so an `inactive` line keeps `agentId`,
`turnId`, and `ageMs`? Recommended: yes. Alternative: omit those fields on `inactive`.

Q6. Do we accept that the phone support excerpt masks the requestId to `[id]`, and that the raw cache
on the device holds the correlation? Recommended: yes.

## 9. Sign-off

- [ ] Owner approves this intent.
- [ ] Spec and plan approved.
