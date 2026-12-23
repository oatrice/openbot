# ADLC Architectural Review Report

- **Target worktree**: `/data/OpenBot/Shared/worktrees/openbot-adlc-93`
- **Branch**: `docs/issue-93-adlc`, based on `gitlab/main` `80e07533e1` (the branch has no commits of its own; the artifacts are untracked)
- **Review date**: 2026-12-08
- **Reviewer**: fresh-context ADLC architectural doc reviewer
- **Verdict**: **REVISION_REQUIRED**

**Review basis.** Static review of all five artifacts and every file they cite, at `80e07533e1`. All seven commands in `eval_harness.md` exist in `package.json`; `scripts/ui-blocks-e2e.ts` imports `@openbot/contracts/ui-blocks` (lines 53-63) and drives `AttentionRegistry` (imports at line 65, constructs at 128, calls `respondToPrompt` at 171); `apiKeyFormSpec` is exported at `src/backend/agent/prompts.ts:524`. The worktree has no `node_modules`, so the E2E and typecheck gates could not be executed here. Line numbers below were read on this branch.

## 1. Executive Summary & Scorecard

The diagnosis is the strongest part of this package. It correctly rejects the tempting "the server refused a required field" story and pins the real server behaviour: `uiBlockResponseFromAnswers` degrades an invalid form to a text response (`packages/contracts/src/ui-blocks.ts:884-899`), so a partial answer is accepted, not refused. That is exactly the kind of fact that a doc-only review usually gets wrong.

The execution plan is not yet runnable as written. Three contracts are assumed but do not exist on this branch:

1. **The error contract.** The classifier keys off `code === "promptInactive"` (`spec.md:83`), but the server sends HTTP 409 with a localized message and no code (`src/main/team-api/route-agents.ts:440-448`, `src/main/team-api/http-error.ts:1-7`, `src/main/team-api-server.ts:1871`). As specified, US3 can never produce `prompt-inactive`.
2. **The trace contract.** `TraceSpan` carries only `kind/name/durationMs/outcome` (`src/main/trace-file.ts:9-14`), and `record()` writes only those five keys (`:45-51`). The fields in `spec.md:96-120` have nowhere to go, and the real gate is `parseLine()` (`:162-172`), not `summarize()` which `plan.md:30` names.
3. **The wiring contract.** `trace` is not usable at `application-services.ts:2333`; it is declared at `:4102`, and `AgentServiceOptions` has no trace field (`agent-service.ts:490`).

The largest product risk is separate from those mechanics: **the plan improves the message and the diagnosis but leaves the local pre-check that caused the incident** (`mobile-workspace-context.tsx:3074-3075`). The card was visible and the prompt was still pending at answer time (`intent.md:12`), so the failing predicate was the phone's own `message?.questionPrompt` lookup, not the server. After this plan ships, the user still cannot answer; they will just get a more accurate explanation of why not. That may be an acceptable first slice, but it must be an explicit owner decision, not an implicit side effect.

| Dimension | Score | Assessment |
| :--- | :---: | :--- |
| Toolchain reality and executability | **3/5** | All 7 harness commands exist. The E2E can import contracts and drive the registry. But the trace-wiring claim is wrong, the E2E proves the callback rather than `trace.ndjson`, `test:desktop` (which owns the trace test) is omitted, and the new contracts subpath has no export decision. |
| Scope and blast radius | **2/5** | US2, US3 and US4 have no success criterion. Two decisive phone files are missing from the edit list (`team-transport-shared.ts`, `chat-ui-block-cards.tsx`). The root cause is not in scope. The shared hook and `PromptStatus` blast radius is under-specified. |
| Codebase alignment and citations | **2/5** | Most citations are correct. Three matter: `trace` is not in scope at 2333, `summarize()` is not the filter, and `attention-registry.ts:1089-1150` is `#saveApiKeyAnswer`, not the prompt answer path. |
| TDD rigour | **3/5** | The trace and classifier assertions are genuine Red. Scenario 1 passes on base and codifies silent data loss as expected. Expiry resolution is not planned, so the incident's most important line is untested. Phone wiring is manual only, and US2 has no manual step. |
| Breaking changes, rollout, rollback, resource economics | **3/5** | The additive trace kind, optional callback and unchanged wire shape are sound. The N-1 classifier story contradicts itself, phone rollback is not covered, and the "absence proves" claim is false under the sink's drop and rotation behaviour. No model calls; two lines per prompt is cheap, and no new timer, listener or cache is added (the existing flush timer is unref'd at `trace-file.ts:57-58`). |

**Blast-radius check (Pillar 1).**

| Changed surface | Call sites on this branch | Verdict |
| :--- | :--- | :--- |
| `AttentionRegistryOptions` (`attention-registry.ts:608-640`) | 15 `new AttentionRegistry` sites in `scripts/*` plus `agent-service.ts:1372` | An optional `trace` callback is safe. |
| `useQuestionPrompt` (`use-question-prompt.ts:34`) | 3 hooks: `agent-chat-view.tsx:441`, `channel-chat-screen.tsx:307`, `agent-task-screen.tsx:334`; `PromptStatus` at `chat-question-prompt.tsx:313`, `chat-ui-block-cards.tsx:518,630`; separate status blocks in `chat-location-request.tsx:196-201` and `chat-vault-request.tsx:142-147` | An additive `failure` field is safe. Changing `submit()`'s boolean return would ripple through every card. |
| `TraceSpan` (`trace-file.ts:9-14`) | Producers: `index.ts:1742`, `resource-monitor.ts:329,530`, `remote-connect-trace.ts:160`, `index.ts:263,276`. Consumers: `maintenance-service.ts:207`, `trace-file.test.ts` | An optional detail bag is safe; `parseLine` at 162-172 must accept the new kind. |
| `AgentServiceOptions` (`agent-service.ts:490`) | One constructor, `application-services.ts:2333` | A new optional field is safe. |
| Contracts subpaths (`packages/contracts/package.json`) | 432 explicit exports | A new file needs an explicit export entry, or edit the read-only `ui-blocks.ts`. |

## 2. Key Strengths

- **The diagnosis is evidence-led and falsifiable.** `intent.md:12-17` and `context_layer.md:20-21` correctly rule out a required-field rejection by pointing at the actual fallback (`ui-blocks.ts:884-899`). The 18:25 -> 18:48 DB timeline is used to separate "form expired" from "phone refused locally", which is exactly the right distinction.
- **The server change is genuinely additive.** A new `kind` plus an optional callback preserves every existing `new AttentionRegistry(...)` call site and every existing trace producer. The wire shape is untouched (`intent.md:50-54`), so N-1 compatibility is achievable without dual-write logic.
- **The right harness was chosen.** `scripts/ui-blocks-e2e.ts` already drives the real `AttentionRegistry` with real `UiBlockSpec` objects (`:128`, `:171`), and `apiKeyFormSpec` is exported and already used by `scripts/agent-api-keys-e2e.ts:11-16`. Extending it is cheaper and more faithful than inventing a new fixture.
- **The i18n plan is cheap and safe.** All four message keys exist in all 17 locales (`packages/i18n/src/messages/*/mobile/chat.ts`, `.../mobile/workspace.ts`), so S4 adds no translation debt.
- **The secret control is the right one.** `plan.md:61` says field ids only. That matters because `redactValue` is pattern-based (`packages/logging/src/index.ts:411-413`), not a guarantee for an arbitrary secret. Relying on redaction alone would be unsafe.
- **The honesty about verification is good.** `context_layer.md:44-48` states that the phone support log is unavailable and the phone has no automated runner. That is the correct starting point for a manual gate.

## 3. Risks, Blind Spots & Missing Edge Cases

Severity: **Blocking** = the plan cannot deliver its stated success criteria as written; **High** = a success criterion is unverified or a user-visible behaviour is wrong; **Medium** = a gap that will cost rework or mislead the implementer; **Low** = bookkeeping or documentation accuracy.

| ID | Severity | Observation (file:line) | Recommendation |
| :--- | :---: | :--- | :--- |
| B1 | **Blocking** | `spec.md:69-84` makes `prompt-inactive` depend on `code === "promptInactive"`. That code does not exist on the wire. `src/main/team-api/route-agents.ts:440-448` maps `InactiveAttentionRequest` to `HttpError(409, error.message)`; `src/main/team-api/http-error.ts:1-7` carries only status and message; `src/main/team-api-server.ts:1871` sets a `code` only for `RemoteScreenError`. The phone already converts a 409 on `respond.prompt` to `InactiveRequestError` (`apps/mobile/src/features/workspace/components/team-transport-shared.ts:266-267`). | Classify on HTTP status, not a code: 409 -> `prompt-inactive`, 403 -> `forbidden` (or explicitly `server-error`), >=500 -> `server-error`; keep `code` optional only for a future additive server field. Fix `spec.md:122-127`: the N-1 claim ("the phone shows the new messages") is false under the current rules, and `plan.md:44` already admits the fallback. |
| B2 | **Blocking** | `plan.md:40-43` edits only `mobile-workspace-context.tsx` and `use-question-prompt.ts`. But the 409 is collapsed before the controller sees it (`team-transport-shared.ts:266-267`), the single guard merges offline with form-not-found (`mobile-workspace-context.tsx:3074-3075`), and the message is rendered by `PromptStatus`, not the hook (`chat-ui-block-cards.tsx:109-132`; the hook only stores `failedAnswers` at `use-question-prompt.ts:97-100`). | Add `team-transport-shared.ts` and `chat-ui-block-cards.tsx` to the edit list. Carry a typed failure from transport -> workspace action -> controller state -> `PromptStatus`; keep the generic message as the fallback. `chat-question-prompt.tsx:313` reuses `PromptStatus`, so it is covered once that component changes. |
| B3 | **Blocking** | `spec.md:96-120` requires `requestId`, `agentId`, `turnId`, `ageMs`, `reason`, `presentFieldIds` and `missingFieldIds`. `TraceSpan` at `src/main/trace-file.ts:9-14` has only `kind/name/durationMs/outcome`; `record()` at `:45-51` writes exactly those five keys; `parseLine()` at `:162-172` whitelists kinds and silently drops `attention`; `summarize()` at `:110` does not filter by kind. `src/main/trace-file.test.ts:45` asserts the exact key set. | Add an optional `detail` bag to `TraceSpan` (e.g. `detail?: Record<string, string \| number \| string[]>`), have `record()` include it, and update `parseLine()` to accept `attention` and preserve the detail. Change `plan.md:30` to target `parseLine()`, not `summarize()`. Keep `name` constant (`attention.prompt.respond`) so the summary group count stays bounded. If a detail bag is unacceptable, use a separate `attention.ndjson` sink. |
| B4 | **Blocking** | `context_layer.md:27-28` says `trace` is in scope at `application-services.ts:2333`. It is declared at `:4102`, 1,769 lines later, and `AgentServiceOptions` (`agent-service.ts:490`) has no `trace` field. A deferred closure would compile but would be in the temporal dead zone until 4102; the docs do not establish that no answer can arrive before then. | Add `trace?: (span: TraceSpan) => void` to `AgentServiceOptions`, pass it at `application-services.ts:2333`, and forward it at `agent-service.ts:1372`. Move the `TraceFile` construction above `new AgentService`, or call `trace?.(span)` with a guard. Define the span type outside `src/main` (see M6). |
| B5 | **Blocking** | `plan.md:31-33` says "call it at the answer and resolve points". `respondToPrompt` (`attention-registry.ts:992-1087`) is only the answer path. Cancellation calls `#closePrompt` (`:2621`); expiry enters `#expirePrompt` (`:2753`), which calls `#closePrompt` (`:2754`); `#closePrompt` itself is defined at `:2765`; and all persisted resolutions go through `#resolvePersistedPrompt` (`:3120`). The incident's prompt expired at 18:48 (`intent.md:22`), so the most important line would never be written. | Name one `#emitPromptResolved(pending, status, trigger)` seam and call it from `#resolvePersistedPrompt` and `#closePrompt`; pass `trigger` (`answer` / `turn-end` / `new-prompt` / `timeout`) explicitly. Add a Red test for the expiry path, not only the answer path. |
| B6 | **Blocking** | `intent.md:30-31` claims "the absence of the line proves that the phone did not send the answer". That is not true of this sink: `trace-file.ts:44` silently drops lines when the buffer is full, `:91` wraps the append in `Effect.ignore`, `:151` renames over the only `.1` file so the window is roughly two files, `:57-58` uses an unref'd flush timer, and an N-1 server writes nothing at all (`spec.md:125-126`). | Weaken G2 to "presence is evidence that the attempt reached the server; absence is consistent with, but not proof of, a phone-side failure". State the retention window and the drop conditions in the intent. Add a sink-health counter or make the conversation event stream (which is persisted) the authoritative signal. |
| H1 | **High** | The root cause is not fixed. `mobile-workspace-context.tsx:3074-3075` refuses when `!agentServer`, when `!showsOnline(agentServer)`, or when `!message?.questionPrompt && !hostWaits`. The card was visible and the prompt was pending, so the failing branch was the lookup, not the network. Offline is already gated upstream: `chat-view.tsx:1277` passes `serverOnline && canSend`, and `agent-chat-view.tsx:444` passes `showsOnline(server) && !viewOnly`. `plan.md:40-43` changes only messages and tracing. | Make the server authoritative: send the request and classify 409/403/5xx; keep only the offline gate that the card already enforces. If the guard stays, record which predicate failed in the trace detail and add a task to fix it. The owner must decide whether this MR fixes delivery or only diagnosability. |
| H2 | **High** | `spec.md:105` requires `ageMs`, but `PendingPrompt` has no `openedAt` field (`attention-registry.ts:149-167`), and none of the four `#prompts.set` sites (2333, 2416, 2476, 2536) record a start time. | Add `openedAt: number` to `PendingPrompt` and set it at each `#prompts.set`, or use the persisted message `createdAt` (`#resolvePersistedPrompt` has the message). Name the source in `plan.md`. |
| H3 | **High** | The gate proves the callback, not the sink. `plan.md:22-23` collects spans in memory; `eval_harness.md:10-16` never runs `test:desktop`, which is the suite that owns `src/main/trace-file.test.ts` (`vitest.config.ts:26`). A green `test:ui-blocks` would not show that `trace.ndjson` contains an `attention` line. | Add a real `TraceFile` round-trip to the E2E (temp dir -> write -> read `trace.ndjson` -> assert the line and the absence of the secret), and add `bun run test:desktop` or a targeted `vitest run src/main/trace-file.test.ts` to the harness. |
| H4 | **High** | `spec.md:65` says "add one pure function to `packages/contracts`" but names no file. `packages/contracts/package.json` has 432 explicit subpath exports, and `context_layer.md:13` marks `ui-blocks.ts` read-only. | Choose `packages/contracts/src/prompt-submit.ts` and add `"./prompt-submit": "./src/prompt-submit.ts"` to the exports map, or record an explicit exception to edit `ui-blocks.ts`. Put the chosen import path in `plan.md:39`. |
| H5 | **High** | US2, US3 and US4 have no success criterion. `intent.md:35-46` has S1 for offline, S2-S3 for tracing, S4 for i18n and S5 for secrets. `spec.md:19-47` defines three user-visible messages and two "card stops accepting" behaviours that no S covers. | Add S6-S8: form-unavailable message + lock, prompt-inactive message + lock, server-error generic message + retry. Reference them from the harness and the manual check. |
| H6 | **High** | `plan.md:19-20` puts "assert the current truth: the prompt resolves as answered with a text response" inside "Phase 1 - Red". That assertion passes on base. It also codifies the bug: an incomplete form falls back to text (`ui-blocks.ts:893-898`), resolves `answered` (`attention-registry.ts:997-1018`), and `#saveApiKeyAnswer` returns null when no key value is present (`:1096-1104`), so no key is saved while the agent is told the user answered. | Mark it `current-truth` / `known-defect` with a linked follow-up, or assert the server refuses a required-field-incomplete form with a typed error. Do not call it a Red test; the genuine Red assertions are the trace lines and the classifier table. |
| M1 | Medium | `plan.md:43` says "record one local log line", but no log API is named. A `supportLog` singleton exists at `apps/mobile/src/features/support/model/support-log.ts:211`, and `context_layer.md:7-16` does not list it. | Name `supportLog.add` and the exact fields (`reason`, `requestId`); never pass the `answers` object. Add the file to the tool inventory. |
| M2 | Medium | The manual check covers offline, success and 409 (`eval_harness.md:38-49`), but not US2 (online, prompt missing from the active turn). Scenario 12 ("old phone against new server", `eval_harness.md:36`) is not executable: there is no old mobile build or N-1 fixture. | Add a manual US2 step (e.g. force the snapshot's `activeTurnId` to null while the card is open) and move scenario 12 to "assumptions" or build an N-1 fixture. |
| M3 | Medium | `plan.md:12-13` says "add the result to `diagnostics/2026-12-08-ask-card-submit-fail.md`", and the issue links to that file. The directory and file do not exist in the repo (`git ls-files diagnostics` is empty). | Create the diagnostics file in the MR with the 18:25-18:48 timeline, or remove the link from the issue and the plan. |
| M4 | Medium | Three citations hide the real edit points. `context_layer.md:24` and `plan.md:40` say `use-question-prompt` "turns every error into one message"; the hook stores `failedAnswers` (`use-question-prompt.ts:97-100`) and the message is rendered in `chat-ui-block-cards.tsx:124-128`. `context_layer.md:41` cites `trace-file.ts:19` for the 2 MB limit; it is line 21. `context_layer.md:10` cites `attention-registry.ts:1089-1150` as prompt answer; that range is `#saveApiKeyAnswer` (`respondToPrompt` is 992-1087). | Correct the three citations and the description. They are not cosmetic: they point the implementer at the wrong file and the wrong function. |
| M5 | Medium | `context_layer.md:33` says "No unit tests. Vitest is allowed only for migrations and the trust boundary (AGENTS.md Tests)". `AGENTS.md:407-414` also permits secret-redaction and check-rule fixtures; `vitest.config.ts:26,32` includes `src/main/**` and `apps/mobile/src/**`; five mobile test files already exist. | Quote the policy exactly. The E2E choice is still correct, but the stated constraint is false and could suppress a useful secret-redaction test. |
| M6 | Medium | `plan.md:31` types the callback as `TraceSpan` from `src/main/trace-file.ts`. No backend file imports from `src/main` today, and that type pulls main-only modules (`effect`, `@openbot/logging`, `analytics-effects`). | Define `AttentionTraceSpan` in `packages/contracts` or `src/backend/agent`, and adapt it to `TraceFile.record` in `application-services`. This preserves the backend -> contracts dependency direction. |
| M7 | Medium | `plan.md:31-32` does not isolate the trace callback. `respondToPrompt` runs inside `attentionStep` (`attention-registry.ts:999`), so a throwing callback would fail a user answer. | Wrap the call: `try { this.#trace?.(span); } catch { /* tracing must never fail an answer */ }`. Add a test with a throwing callback. |
| M8 | Medium | The supported diagnostics export drops the fields the intent needs. `src/main/maintenance-service.ts:207` includes only `trace.summarize()`, which returns aggregates (`trace-file.ts:115-140`: kind, name, count, outcomes, p95, max) and no `requestId` or `reason`. The intent's support goal (`intent.md:16-17`) needs those fields. | Include the last N `attention` lines in the diagnostics export, or state explicitly that support reads `trace.ndjson` on the host. Do not claim the bundle answers "which prompt, when, why" without this. |
| M9 | Medium | `plan.md:63-66` says "revert the merge commit" and "no config flag is necessary". A shipped mobile build cannot be reverted by a server revert; the repo already has `mobile:ota:rollback` and `mobile:ota:publish` scripts. | Add the phone rollout/rollback path (OTA or next store build) and the app-version gate. The absence of a feature flag is acceptable for a message-only change, but record that decision against the global flag policy. |
| L1 | Low | `context_layer.md:16` says the i18n keys live in `packages/i18n/src/messages/*/mobile/chat.ts`. `mobile.workspace.error.formUnavailable` is in `.../mobile/workspace.ts:24`. All four keys do exist in all 17 locales, so S4 is satisfied. | Fix the path; the reuse decision is correct. |
| L2 | Low | `spec.md:106` includes `forbidden` in the trace `outcome` enum, but the phone classifier has no `forbidden` class (`spec.md:68`). A 403 would be classified `server-error`. | Add a `forbidden` class with its own message, or document that 403 intentionally maps to the generic message. |
| L3 | Low | `spec.md:53` lists `requestId, outcome, reason, ageMs, presentFieldIds`; the table at `spec.md:100-109` adds `agentId`, `turnId` and `missingFieldIds`. The Red assertion at `plan.md:21` omits them. | Make the field list and the E2E assertion identical, so the test and the contract cannot drift. |

## 4. Required Action Items

### Must fix before the owner approves the plan (Gate 3)

- [ ] **B1** Replace the `code`-based classifier with a status-based one (409 -> prompt-inactive). Update `spec.md:69-94` and `spec.md:122-127`; remove the false N-1 claim.
- [ ] **B2** Add `team-transport-shared.ts` and `chat-ui-block-cards.tsx` to the edit list, and define the typed failure path transport -> action -> controller -> `PromptStatus`.
- [ ] **B3** Define the trace detail channel (optional detail bag or a dedicated sink), update `record`, `parseLine` and `trace-file.test.ts`, and change `plan.md:30` to target `parseLine()`.
- [ ] **B4** Add `trace` to `AgentServiceOptions`, fix the `application-services.ts:2333` claim, and move `TraceFile` construction above `new AgentService` or guard the call.
- [ ] **B5** Plan `attention.prompt.resolve` for expiry, cancel and new-prompt, not only the answer path; add a Red test for expiry.
- [ ] **B6** Weaken G2 and document the sink's retention and drop behaviour, or make the persisted conversation event the authoritative signal.
- [ ] **H1** Decide explicitly whether this MR restores answer delivery or only improves messages and diagnosis. If delivery: relax the local pre-check and let the server decide.
- [ ] **H2** Add `openedAt` (or name the `createdAt` source) for `ageMs`.
- [ ] **H3** Add a real `TraceFile` round-trip to the E2E and add `test:desktop` (or the targeted trace test) to the harness.
- [ ] **H4** Name the contracts file and add the subpath export, or record the `ui-blocks.ts` exception.
- [ ] **H5** Add S6-S8 for US2, US3 and US4 and map them to the harness/manual check.
- [ ] **H6** Relabel the partial-form assertion as `current-truth` / `known-defect` and link the follow-up.

### Should fix before implementation

- [ ] **M1** Name `supportLog` and the exact log fields.
- [ ] **M2** Add the US2 manual step; move the old-phone scenario to assumptions.
- [ ] **M3** Create `diagnostics/2026-12-08-ask-card-submit-fail.md` or remove the link.
- [ ] **M4** Correct the three misleading citations.
- [ ] **M5** Quote `AGENTS.md`'s test policy exactly.
- [ ] **M6** Define the trace span type outside `src/main`.
- [ ] **M7** Isolate the callback with try/catch and test a throwing callback.
- [ ] **M8** Include attention lines in the diagnostics export or state the raw-file workflow.
- [ ] **M9** Add the phone OTA/store rollback path.

### Owner decisions needed

- [ ] **D1. Fix or diagnose?** Does this MR have to restore answer delivery, or is "clear message + server evidence" the agreed first slice? The current plan only does the latter.
- [ ] **D2. Error contract.** Status-based classification (no server change, works on N-1) versus an additive machine-readable `code` on the server (cleaner long term, but a wire change and a second release).
- [ ] **D3. Partial-form policy.** Keep the text fallback (silent "answered" with no key saved) or make a required-field-incomplete form a typed refusal. This is upstream-adjacent but the plan currently asserts the fallback as expected.
- [ ] **D4. Evidence.** Provide the missing phone support log for 18:25-18:35 ICT, or approve that Phase 0 cannot complete and the trace will be the first real evidence.

## 5. Architectural Verdict

**REVISION_REQUIRED.**

This is a well-diagnosed problem with a sound additive instinct, but the plan is not executable against the code that exists. The three hard blockers are contracts, not opinions: the server has no `promptInactive` code, `TraceSpan` has no field channel, and `trace` is not available where the plan says to wire it. A fourth blocker is the resolve path: as written, the incident's 18:48 expiry would leave no line, which defeats the diagnostic goal. A fifth is the absence-proof claim, which overstates what a best-effort, rotating, drop-on-overflow sink can prove.

The plan would become **APPROVED** once:

1. the classifier is status-based and the N-1 contradiction is resolved (B1);
2. the two missing phone files and the typed failure path are in the plan (B2);
3. the trace detail channel and `parseLine` update are specified, with a real sink assertion in the gate (B3, H3);
4. the trace wiring is corrected to an `AgentServiceOptions` field with an initialization order that cannot hit the TDZ (B4);
5. resolve is planned for expiry, cancel and new-prompt (B5);
6. G2 is rewritten to match the sink's actual guarantees (B6);
7. the owner answers D1: whether this MR fixes the user's inability to submit, or only makes the failure legible.

Items M1-M9 and L1-L3 are rework risks, not gates; they should be fixed in the same revision because they are cheap now and expensive after implementation starts.

---

# Second-Pass Review — 2026-12-08

**Scope.** Re-read all five rewritten artifacts plus `diagnostics/2026-12-08-ask-card-submit-fail.md`, and checked every claimed change against the code at `80e07533e1`. The first-pass report above is kept unchanged.

**Second-pass verdict: REVISION_REQUIRED.** The rewrite resolves most first-pass contracts, but two blocking gaps remain (US3 card lock; the resolve call graph and trigger taxonomy), plus three high gaps (inactive span fields, save-failure span coverage, and the secret test at the wrong layer).

## 1. Status of the First-Pass Items

| ID | First-pass finding | Status | Where the change is, or why it is still open |
| :--- | :--- | :---: | :--- |
| B1 | Classifier depended on a nonexistent `code` | **Resolved** | `spec.md:71-85` maps the existing 409 `InactiveRequestError`; `spec.md:140-145` states the N-1 rule. No classifier module. |
| B2 | Missing phone files | **Resolved** | `plan.md:64-70` edits the guard, `use-question-prompt` and `PromptStatus`; `spec.md:84-85`. `team-transport-shared.ts:266-267` stays read-only because it already throws `InactiveRequestError`. The card-lock gap is R1. |
| B3 | `TraceSpan` had no field channel | **Resolved** | `spec.md:120-126` and `plan.md:42-46` add `detail`, update `record()` and `parseLine()`, and keep `name` constant. The inactive-field gap is R3. |
| B4 | `trace` was not available at `application-services.ts:2333` | **Resolved** | `plan.md:57-59` adds `AgentServiceOptions` and moves `TraceFile` above `new AgentService`; `context_layer.md:39-40`. `teardown` is a parameter at `application-services.ts:1126`, so the move is valid. |
| B5 | Resolve emission covered only the answer path | **Open** | `spec.md:128-132` and `plan.md:48-51` add the seam, but the emitter is called from both `#resolvePersistedPrompt` and `#closePrompt`, and `#closePrompt` calls `#resolvePersistedPrompt` at `attention-registry.ts:2785`. The trigger enum does not match the plan text. See R2. |
| B6 | "Absence proves the phone did not send" | **Resolved** | `intent.md:30-33` states presence is evidence and absence is not proof, and names `trace-file.ts:44`, `:91` and `:151` plus the N-1 case. |
| H1 | Root cause and delivery | **Open** | `plan.md:64-65` and `spec.md:87-94` remove the lookup, but US3's "card stops accepting answers" is not implemented; `plan.md:69` says "Keep the existing Retry behavior". See R1. |
| H2 | `ageMs` had no source | **Resolved** | `spec.md:126` and `plan.md:47` add `openedAt` at the four `#prompts.set` sites. The inactive `ageMs` is R3. |
| H3 | The gate proved the callback, not the sink | **Open** | `eval_harness.md:11` and `plan.md:32-38` add the `trace-file.test.ts` round-trip, but the secret test is at the wrong layer and the answer-path resolve assertion is missing. See R5 and R8. |
| H4 | Contracts file and export were undefined | **Resolved** | No contracts change: `spec.md:73`, `context_layer.md:24-25`, and no new subpath. |
| H5 | US2, US3 and US4 had no success criterion | **Resolved** | `intent.md:37-57` adds S1-S9 and each US maps to one. The S3 wording is R11. |
| H6 | Scenario 1 enshrined silent data loss | **Resolved** | `intent.md:64-65`, `plan.md:84-88` and `eval_harness.md:32` mark the partial form as a known defect. The evidence step is R10. |
| M1 | Phone log API was not named | **Open** | `plan.md:71-72` names `supportLog.add`, but `"chat"` is not a valid source and the excerpt masks the requestId. See R6. |
| M2 | Manual US2 step and old-phone scenario | **Resolved** | `eval_harness.md:43-46` adds the stale-snapshot step; the old-phone scenario is gone. |
| M3 | Diagnostics file missing | **Resolved** | `diagnostics/2026-12-08-ask-card-submit-fail.md` is added. The phone version is still not recorded (R16). |
| M4 | Three citations were wrong | **Resolved** | `context_layer.md:7-22` now cites `#saveApiKeyAnswer` separately, `trace-file.ts:21` and the right `parseLine` range. The "boolean failure" description is still loose (R15). |
| M5 | Test policy was misquoted | **Resolved** | `context_layer.md:49-51` quotes E2E default plus the four Vitest exceptions. |
| M6 | Backend to main type dependency | **Resolved** | `plan.md:45-46` defines `AttentionTraceSpan` in `attention-registry` and adapts at the wiring point. |
| M7 | Throwing trace callback could fail an answer | **Open** | `plan.md:30,54-55` wraps the answer callback and adds the throwing test, but the resolve seam is a separate callback path and its try/catch is not explicit. See R21. |
| M8 | Diagnostics export dropped the fields | **Resolved (documented)** | `context_layer.md:64-66` states the export has only `trace.summarize()`; support reads `trace.ndjson` on the host. The limitation is explicit. |
| M9 | Phone rollback was missing | **Resolved** | `plan.md:82,103` adds `bun run mobile:ota:rollback`. |

## 2. New and Remaining Findings

| ID | Severity | Observation (file:line) | Recommendation |
| :--- | :---: | :--- | :--- |
| R1 | **Blocking** | US3 says the card stops accepting answers (`spec.md:34-36`), and `intent.md:42-43` and `eval_harness.md:48` repeat it. But `plan.md:69` says "Keep the existing Retry behavior", the plan stores the message "with the failed answers" (`plan.md:66`), and `PromptStatus` renders Retry whenever `failedAnswers` is set (`chat-ui-block-cards.tsx:124-131`). The risk table claims the card "locks" (`plan.md:94`), but no phase implements it. The approval card pattern the spec cites (`spec.md:81`) shows an alert and returns without setting a failure (`chat-approval-card.tsx:143-146`). | On `InactiveRequestError`, set a terminal state: show the 409 message, clear or omit `failedAnswers`, and set `resolution` to expired (or disable Retry). Keep Retry only for US4's 5xx path. Add an E2E/manual assertion that no Retry is visible after a 409. |
| R2 | **Blocking** | The resolve seam is called from both `#resolvePersistedPrompt` and `#closePrompt` (`spec.md:131`), but `#closePrompt` calls `#resolvePersistedPrompt` (`attention-registry.ts:2785`), so a close emits twice unless one path is explicitly answer-only. The trigger enum is `answer`, `turn-end`, `new-prompt`, `timeout` (`spec.md:117`), but `spec.md:132` says `#closePrompt` passes `cancelled`, which is a status, not a trigger. `#expirePrompt` has no trigger parameter (`attention-registry.ts:2753`) and its call sites (`:2563`, `:2638`, `:2650`, `:2665`, `:2675`, `:2719`) include turn end, detached cleanup, clear, cancel and timeout. The `new-prompt` case only exists for detached prompts: `surfaceUiBlock` calls `#expireDetachedInChat` (`:2393`), which filters `pending.detached` (`:2635`). | Pick one emitter. Add a `trigger` parameter to `#closePrompt` and `#expirePrompt` and pass it at every call site; extend the trigger enum with `cancel` or `user-message` and `clear`; make `#resolvePersistedPrompt` emit only for the answer path (or only close emit for closes). Define whether a new prompt closes a normal open prompt; if not, scope the `new-prompt` scenario to detached prompts or remove it. |
| R3 | **High** | US5 requires `agentId`, `turnId` and `ageMs` on every respond line (`spec.md:54`, `spec.md:100-109`). On the `inactive` path the prompt is already gone: `respondToPrompt` receives only `requestId` and `answers` (`attention-registry.ts:992-996`), `pending` is undefined at the throw (`:1000-1003`), and the prompt is deleted at `:1039` and `:2772`. `openedAt` lives on `pending` (`spec.md:126`). The route knows the agent (`route-agents.ts:356`) but does not pass it to `respondToPrompt`. | Make `agentId`, `turnId` and `ageMs` optional for `inactive`, or keep a short-lived closed-prompt tombstone keyed by requestId, or pass the agent id from the route. State which fields are guaranteed per outcome in `spec.md:100-109`. |
| R4 | **High** | The respond span is planned "before the lookup" (`plan.md:52-55`), but `respondToPrompt` calls `#saveApiKeyAnswer` and `#saveVaultAnswer` before `attentionStep` (`attention-registry.ts:997-999`). Save failures (`:1104` `apiKeyAnswerUnreadable`, `:1105` `apiKeySaveFailed`, `:1107` `vault.unavailable`) throw before the span is created. The incident is an API key card, so this is exactly the path that must be observable. | Start the span at the top of `respondToPrompt`, before the save calls, using a read-only `#prompts.get` (or tombstone) for the fields, and wrap the whole body. Map save errors to an `invalid`/`error` outcome with `reason`. |
| R5 | **High** | The secret test is at the wrong layer. `plan.md:32-36` records a secret in `detail` and asserts the writer "rejects or redacts it"; `record()` uses `redactValue` (`trace-file.ts:45`), which is pattern-based (`packages/logging/src/index.ts:411-413`). A `sk-...` secret is redacted even if the code writes it, so the test passes without proving the field-id-only rule; a non-pattern secret is not redacted, so the test fails. `spec.md:136-138` and `eval_harness.md:30` require absence from the report and `trace.ndjson`. | Submit a non-pattern secret through the prompt in `test:ui-blocks`, then assert the collected span's `detail` has only field ids and no value. Keep `trace-file.test.ts` for detail round-trip and a known-pattern redaction check; do not use it to prove the prompt path's field-id rule. |
| R6 | **Medium** | The phone log call is invalid and loses the correlation id in the shareable path. `plan.md:71` calls `supportLog.add("warn", "chat", ...)`; `SupportLogSource` is `"app"`, `"network"`, `"connection"` or `"console"` (`support-log.ts:4`), so `"chat"` fails `typecheck:mobile`. `supportLogExcerpt` runs `publicMessage` and `maskIdentifiers` (`support-log.ts:61-68`, `:81-83`), and `maskIdentifiers` replaces UUIDs with `[id]` (`packages/logging/src/identifiers.ts:38`); the raw cache keeps the UUID (`support-log.ts:109-110`). | Use `"app"` as the source. State which artifact support reads: if it is the excerpt, the requestId is `[id]`; add a non-UUID correlation token or a dedicated field with a redaction review, or accept that only the raw cache correlates. |
| R7 | **Medium** | Removing the lookup leaves dead state and an unused import. `plan.md:64-65` removes the condition at `mobile-workspace-context.tsx:3074`, but `snapshot`, `waits`, `message` and `hostWaits` are computed at `:3059-3073`, and `hostAwaitsQuestion` is imported at `:356`. Biome's recommended set flags unused variables/imports, so `mobile:lint` or `lint` fails until they are removed. | Add "remove the now-unused `snapshot`, `waits`, `message`, `hostWaits` and the `hostAwaitsQuestion` import" to Phase 3. |
| R8 | **Medium** | The answer-path resolve span is not asserted. `eval_harness.md:25` scenario 1 expects one resolve span `status=answered`, but `plan.md:26-27` only asserts the respond span for the answer; the resolve assertion is listed only for the expiry step. | Assert one resolve span `status=answered`, `trigger=answer` in the answer step. |
| R9 | **Medium** | Scenario 6 spans two artifacts that no single test writes. `eval_harness.md:30` says the secret is absent from the report and from `trace.ndjson`; `test:ui-blocks` writes `report.json` (`scripts/ui-blocks-e2e.ts:895`) and `conversation.json` (`:566`), while `test:desktop -- trace-file.test.ts` writes a temporary `trace.ndjson`. | State which test covers which artifact, or have the E2E write through a real `TraceFile` and read `trace.ndjson`. Add `conversation.json` to the secret assertion because the E2E writes it. |
| R10 | **Medium** | Scenario 8's evidence step does not exist. `eval_harness.md:32` and `plan.md:88` reference the "partial form answer" E2E step, but `scripts/ui-blocks-e2e.ts` has a complete secret-form step at `:454` and no `scope`-only step. | Add the `scope`-only step to Phase 1 and use it as the known-defect evidence, or remove the reference. |
| R11 | **Medium** | The 409 message is named two ways. `intent.md:42-43` and `spec.md:42-43` S3 say "Form expired"; `spec.md:35` US3 and `spec.md:78` say `mobile.workspace.error.formUnavailable` ("This form is no longer available."); `eval_harness.md:48` expects the latter. `mobile.chat.question.formExpired` and `mobile.workspace.error.formUnavailable` are different keys. | Use `mobile.workspace.error.formUnavailable` consistently, or explain that "Form expired" is the resolution-card text and the 409 message is the form-unavailable text. |
| R12 | **Medium** | The intent states the root cause more strongly than the evidence. `intent.md:14` says "The phone refuses the answer locally before it sends a request" as fact; the diagnostics file says "Leading cause" (`diagnostics/2026-12-08-ask-card-submit-fail.md:33`) and "Alternative cause, not excluded: the HTTP request failed" (`:37`). The DB timeline proves the prompt was open, not that the phone refused to send. | Say "most likely" and reference the alternative; keep D1 (remove the lookup) because it is safe either way. |
| R13 | **Medium** | The outcome and age mapping is unspecified. `spec.md:98-109` lists `outcome` and `ageMs`; `TraceSpan` already has top-level `outcome` and `durationMs` (`trace-file.ts:9-14`). `plan.md:52-56` does not say whether the attention `outcome` is the top-level `outcome` or a `detail` field, or whether `durationMs` is `ageMs`. If `outcome` goes only into `detail`, `summarize()`'s outcomes map is empty; if `durationMs` is `ageMs`, the p95 is prompt age. | Set the top-level `outcome` to the prompt outcome and `durationMs` to the handling time (or 0); keep `ageMs` in `detail`. Document the mapping in `spec.md` section 5. |

### Low-severity bookkeeping

| ID | Observation | Recommendation |
| :--- | :--- | :--- |
| R14 | `plan.md:38` says "the existing `trace-file.test.ts:45` key-set assertion also fails"; `plan.md:44` says "keep the existing five keys ... so the current test stays true". With an optional `detail` bag absent, the existing five-key test passes. | Correct the Phase 1 expectation: the new attention assertion fails; the old key-set assertion still passes. |
| R15 | `context_layer.md:35` says `use-question-prompt` "stores only a boolean failure"; it stores `failedAnswers` (`use-question-prompt.ts:99`) and `submit` returns a boolean. | Describe the state as `failedAnswers` plus the new message field. |
| R16 | `diagnostics/2026-12-08-ask-card-submit-fail.md:5` says the phone version is "not recorded", while `plan.md:19` says "Record the phone app version and the server build". | Record the version or mark the Phase 0 task incomplete. |
| R17 | `intent.md:39-40` S2 and `:45` S4 say the same thing (the phone sends even when the snapshot is stale). | Merge S2 and S4. |
| R18 | `eval_harness.md:40` says "No request in the server trace" while the manual step stops the server; there is no server trace. | Say "no request in the server log" or "the phone makes no request". |
| R19 | `eval_harness.md:21-34` puts the manual scenarios (9 and 10) in the "Deterministic scenarios" table. | Split the table into deterministic and manual. |
| R20 | `plan.md:18` still asks the owner for the phone support log, while `plan.md:12` D4 says the phone log is not available and the trace is the evidence. | Align Phase 0 with D4: ask once, then proceed. |
| R21 | `plan.md:54-55` wraps the answer callback, but `#emitPromptResolved` is a second callback path (`spec.md:130-132`) and the plan does not say it has the same try/catch. | Wrap inside `#emitPromptResolved` so a throwing callback cannot break a close or a timer. Add a throwing-callback close test. |

## 3. Second-Pass Scorecard

| Dimension | Score | Assessment |
| :--- | :---: | :--- |
| Toolchain reality and executability | **4/5** | All seven commands exist; the trace round-trip is a real gate and `Teardown`/`TraceFile` ordering is valid. But `supportLog.add("chat")` fails typecheck, the `trace-file.test.ts` secret test is not implementable as written, and the guard removal leaves unused variables/imports. |
| Scope and blast radius | **4/5** | Delivery, messages and tracing are all covered; the phone transport is correctly left read-only. The 409 card lock and the `new-prompt` close behavior are not implemented. |
| Codebase alignment and citations | **4/5** | Most first-pass citations are corrected and the `#saveApiKeyAnswer` range is now right. The `#expirePrompt` trigger parameter, the `supportLog` source union, the `maskIdentifiers` UUID masking and the `#closePrompt` to `#resolvePersistedPrompt` call are missed. |
| TDD rigour | **3/5** | The sink round-trip and the throwing-callback test are good additions. The secret test proves redaction, not the field-id rule; the answer-path resolve assertion is missing; scenario 8 has no E2E step; the Phase 1 and Phase 2 statements about the existing key-set test contradict each other. |
| Breaking changes, rollout, rollback, resource economics | **4/5** | No wire change, additive kind, OTA rollback, no model calls and two lines per prompt are sound. The resolve double-emit is a correctness risk, not a compatibility one; the `inactive` fields are the main spec gap. |

## 4. Required Actions for the Second Pass

### Must fix before approval

- [ ] **R1** Implement the 409 terminal state: no Retry, card locked. Branch Retry to the 5xx path only.
- [ ] **R2** Pick one resolve emitter, add `trigger` parameters to `#closePrompt`/`#expirePrompt`, extend the trigger enum, and define or remove the `new-prompt` behavior.
- [ ] **R3** Make `agentId`/`turnId`/`ageMs` optional for `inactive`, or add a tombstone or a route-supplied agent id.
- [ ] **R4** Start the respond span before `#saveApiKeyAnswer`/`#saveVaultAnswer` and map save failures.
- [ ] **R5** Move the secret proof to the prompt E2E and use a non-pattern secret.

### Should fix before implementation

- [ ] **R6** Use a valid `supportLog` source and state how the requestId survives the excerpt.
- [ ] **R7** Remove the dead guard variables and the `hostAwaitsQuestion` import.
- [ ] **R8** Assert the answer-path resolve span `status=answered`.
- [ ] **R9** State which test covers `report.json`, `conversation.json` and `trace.ndjson`.
- [ ] **R10** Add the `scope`-only partial-form E2E step.
- [ ] **R11** Use one 409 message name.
- [ ] **R12** Weaken the intent's root-cause claim to "most likely".
- [ ] **R13** Document the `outcome`/`durationMs`/`ageMs` mapping.

### Owner decisions still open

- [ ] **D1-D4 sign-off.** The plan proposes D1 restore delivery, D2 status-based messages, D3 keep the partial-form known defect, D4 trace as the first evidence. The sign-off boxes at `intent.md:94-97` and `plan.md:110-113` are still unchecked.
- [ ] **D5. Inactive fields.** May the `inactive` respond line omit `agentId`/`turnId`/`ageMs`, or should we add a tombstone or a route parameter? (R3)
- [ ] **D6. New-prompt behavior.** Does a new prompt close an open prompt? If yes, that is a behavior change not in the plan; if no, remove the `new-prompt` trigger and the scenario. (R2)
- [ ] **D7. 409 wording.** "Form expired" or "This form is no longer available."? (R11)
- [ ] **D8. Phone-log correlation.** If support reads the excerpt, the requestId becomes `[id]`. Accept it, or add a correlation token. (R6)

## 5. Second-Pass Verdict

**REVISION_REQUIRED.**

The rewrite is a substantial improvement. It removes the invented classifier, makes the server's 409 authoritative, adds the trace detail bag and the backend-local span type, moves `TraceFile` before `AgentService`, adds `openedAt`, and states the sink limits honestly. The first-pass B1-B4, B6, H2, H4, H5, H6 and most of M1-M9 are genuinely closed.

It is not approvable yet. Two blocking gaps remain:

1. **US3's card lock is still unimplemented.** The plan says "Keep the existing Retry behavior", and `PromptStatus` shows Retry whenever `failedAnswers` is set. The user will see the 409 message and a Retry button that repeats the same 409. That contradicts US3, S3, the risk table's "locks the card", and manual step 5.
2. **The resolve seam is internally inconsistent.** Calling `#emitPromptResolved` from both `#resolvePersistedPrompt` and `#closePrompt` double-emits on every close because `#closePrompt` calls `#resolvePersistedPrompt`. The trigger enum has no `cancelled`, the plan says `#closePrompt` passes `cancelled`, `#expirePrompt` has no trigger parameter across seven call sites, and the `new-prompt` path only covers detached prompts.

The three high items (inactive fields, save-failure span coverage, and the secret test) are smaller in surface area but important for the incident's diagnostic and security claims. Fix R1-R5 and the verdict can move to APPROVED after a focused re-check; R6-R13 and the low items can land in the same revision.

---

# Third-Pass Review — 2026-12-08

**Scope.** Re-read `intent.md`, `spec.md`, `context_layer.md`, `plan.md`, `eval_harness.md` and the diagnostics file after the third revision, and checked the changed contracts against the code at `80e07533e1`. The first- and second-pass sections above are kept unchanged.

**Third-pass verdict: APPROVED.** No blocking item remains. The first-pass blockers (B1-B6) and the second-pass blockers (R1, R2) are resolved in the text. Three High implementation follow-ups remain (T1-T3); they are specific code-level corrections, not architectural blockers, and must be closed before implementation starts.

## 1. Status of R1-R21

| ID | Status | Where the change is |
| :--- | :---: | :--- |
| R1 | **Resolved** | `spec.md:76-87` defines `{ message, retry, answers }`, `terminal` and `disabled`; `plan.md:77-83` implements it; `PromptStatus` hides Retry when `retry` is false. Follow-ups T4/T5 for the other prompt cards. |
| R2 | **Resolved** | `spec.md:125-136` and `plan.md:55-60` define one emitter (`#emitPromptResolved`, called only from `#resolvePersistedPrompt`), `#closePrompt` passing its trigger without emitting, `#expirePrompt` gaining a trigger, the six call sites, the enum `answer/turn-end/timeout/cancel/clear/cleanup`, and the removal of `new-prompt`. Follow-ups T1-T3. |
| R3 | **Resolved** | `spec.md:138-143` and `plan.md:54` add `#recentPrompts` (256) and the `unknown-prompt` fallback; `intent.md:94-95` Q5. |
| R4 | **Resolved** | `spec.md:103-104` and `plan.md:61-64` start the span at the top of `respondToPrompt`, before the save calls; save/validation errors map to `invalid`. |
| R5 | **Resolved** | `spec.md:153-159` and `plan.md:33-43` move the non-pattern secret to `test:ui-blocks`; `trace-file.test.ts` keeps the detail round-trip and `sk-…` pattern redaction. |
| R6 | **Resolved** | `plan.md:84-86` uses `supportLog.add("warn", "app", ...)`, states the excerpt masking and the raw cache; `intent.md:97-98` Q6. |
| R7 | **Resolved** | `plan.md:75-76` and `spec.md:95-96` remove the dead guard variables and the `hostAwaitsQuestion` import. |
| R8 | **Resolved** | `plan.md:28-29` and `spec.md:171-176` assert the answer-path resolve span `status=answered`, `trigger=answer`. |
| R9 | **Resolved** | `eval_harness.md:8-16` adds a "Writes" column; `:20-29` adds an "Artifact" column. |
| R10 | **Resolved** | `plan.md:36` and `eval_harness.md:29` add the `scope`-only step and its `known-defect` expectation. |
| R11 | **Resolved** | `spec.md:35,79,86-87` and `intent.md:43` use `mobile.workspace.error.formUnavailable`; the resolution-card `formExpired` text is explicitly separated. |
| R12 | **Resolved** | `intent.md:14-15` says "most likely" and names the transport-failure alternative. |
| R13 | **Resolved** | `spec.md:103-104` maps top-level `outcome`/`durationMs` and keeps `ageMs` in `detail`. |
| R14 | **Resolved** | `plan.md:44-45` says the new attention assertions fail and the existing five-key assertion passes. |
| R15 | **Resolved** | `context_layer.md:35` now says the hook stores `failedAnswers` and no message. |
| R16 | **Resolved** | `plan.md:21-22` records the version or marks it "unknown". T12 aligns the diagnostics file's "not recorded" wording to "unknown". |
| R17 | **Resolved** | `intent.md:36-56` has S1-S8, with the stale-snapshot S2 merged and no duplicate S4. |
| R18 | **Resolved** | `eval_harness.md:35` says the phone makes no request. |
| R19 | **Resolved** | `eval_harness.md:18-29` (deterministic) and `:31-39` (manual) are separate tables. |
| R20 | **Resolved** | `plan.md:18-20` says the phone log is requested once and is not a blocker (D4). |
| R21 | **Resolved** | `spec.md:135` and `plan.md:55` put try/catch inside the emitter; `plan.md:32` and `eval_harness.md:25` add the throwing answer/close test. |

## 2. Remaining Findings

| ID | Severity | Observation (file:line) | Recommendation |
| :--- | :---: | :--- | :--- |
| T1 | **High** | `#resolvePersistedPrompt` has five parameters: `pending`, `resolution`, `uiBlockState?`, `vaultSaved?`, `preview?` (`attention-registry.ts:3120-3126`). `spec.md:130` writes the new signature as `#resolvePersistedPrompt(pending, resolution, trigger)`. The existing calls pass `uiBlockState` third (`:1066-1068`, `:2785`) and `uiBlockState`, `savedItem?.saved`, `preview` in the five-arg call (`:1063-1069`); `plan.md:56` does not say how the trigger is added or that the optional parameters stay. | Add `trigger` without dropping the existing optional parameters (for example `pending, resolution, trigger, uiBlockState?, vaultSaved?, preview?`) and update the three call sites: `:1063-1069`, `:1072`, `:2785`. |
| T2 | **High** | `#closePrompt` has no trigger parameter (`attention-registry.ts:2765-2771`). The plan names the six `#expirePrompt` call sites (`:2563,2638,2650,2665,2675,2719`) but not the other `#closePrompt` caller, `#closeForUserMessage` at `:2621`. That path is a user-message cancel and needs `trigger=cancel`; otherwise the trigger is missing or wrong. | Add `trigger` to `#closePrompt`, pass `cancel` at `:2621`, and pass the expiry trigger from `#expirePrompt` at `:2754`. |
| T3 | **High** | The single emitter is called inside `#resolvePersistedPrompt` after the guard at `attention-registry.ts:3129`: `if (!message?.questionPrompt || message.questionPrompt.resolution !== null) return;`. A close whose message is missing writes no `attention.prompt.resolve` line, and the tombstone is not deleted because `spec.md:141` and `plan.md:54` say to delete the entry after the resolve line. This breaks US6's "one resolve line per close" for detached or deleted prompts. | Emit the resolve line before the guard (or in a `finally`), and delete the tombstone in a `finally`. If the message is missing, use the tombstone fields and `status` from the close resolution. |
| T4 | **Medium** | The 409 message is wired only through `PromptStatus` (`chat-ui-block-cards.tsx:109-132`, `plan.md:82-83`). The location and vault cards have their own status blocks that still render the constant `mobile.chat.question.sendFailed` when `failedAnswers` is set (`chat-location-request.tsx:199-203`, `chat-vault-request.tsx:145-149`). A 409 on those cards shows the wrong message. | Render `controller.message` in those blocks and honor `terminal`, or scope the spec's 409 message to the `PromptStatus` cards explicitly. |
| T5 | **Medium** | The spec says the controller stores `{ message, retry, answers }` (`spec.md:82-84`), while the existing hook stores `failedAnswers` (`use-question-prompt.ts:99`) and the location/vault cards read `controller.failedAnswers` (`chat-location-request.tsx:199`, `chat-vault-request.tsx:145`). `plan.md:77` says "replace the boolean failure" without naming the property or the other consumers. | Keep `failedAnswers` as the answers and add `message`, `retry` and `terminal`, or update every consumer of `failedAnswers`. State the property name in the spec and plan. |
| T6 | **Medium** | The tombstone lifecycle depends on the resolve line: `spec.md:141` says "Delete the entry after the resolve line is written", but the early return in T3 can skip that line. The map is bounded at 256 (`spec.md:140`), so the leak is bounded, but the entry is not cleaned for that close; a later `inactive` answer for the same requestId would read the stale entry. | Delete the tombstone in a `finally` around the resolve emission, independent of whether the message was found. |
| T7 | **Low** | The E2E asserts "`detail` keys are a subset of the allowed list" (`spec.md:157`, `plan.md:35`), but the allowed list is not written in the plan or harness. The fields are in `spec.md:108-117`. | Define the allowed list as a constant in the E2E (or import it) and list it in `eval_harness.md`. |
| T8 | **Low** | `plan.md:7-13` lists D1-D4 and D6 but skips D5 (tombstone acceptance) and D8 (phone-log correlation). The intent Q5/Q6 (`intent.md:94-98`) are the owner questions for those. | Add D5 and D8 to the plan's decision list, or reference the intent questions explicitly. |
| T9 | **Low** | `context_layer.md:21` still says `supportLog.add(level, scope, message)`; the parameter is `source` (`support-log.ts:4`), and the plan correctly uses `"app"`. | Correct the inventory wording to `(level, source, message)`. |
| T10 | **Low** | The answer path can call `#resolvePersistedPrompt` with `{ status: "cancelled" }` (`attention-registry.ts:1065`) while passing `trigger=answer`. A cancelled resolution with an "answer" trigger is inconsistent. | Use `cancel` for the cancelled branch, or document why `answer` is the trigger for that case. |
| T11 | **Low** | `spec.md:130` calls `#resolvePersistedPrompt` the "one emitter", but `plan.md:55` adds `#emitPromptResolved` and calls it from `#resolvePersistedPrompt`. The names are inconsistent. | Say "one emitter: `#emitPromptResolved`, called only from `#resolvePersistedPrompt`". |
| T12 | **Low** | The diagnostics file says "version not recorded" (`diagnostics/2026-12-08-ask-card-submit-fail.md:5`), while `plan.md:21-22` says to record it or mark it "unknown". | Use "unknown" in both places. |
| T13 | **Low** | `eval_harness.md:23` expects the resolve span `status=expired` for "Answer after a close", but a close can be a user cancel (`cancelled`) or a timeout/clear (`expired`). The scenario does not name the close mechanism. | Name the close mechanism (turn end or timeout) or accept `expired` or `cancelled`. |
| T14 | **Low** | The plan's decision numbering skips D5 and goes from D4 to D6 (`plan.md:12-13`). | Renumber or add D5. |

## 3. Third-Pass Scorecard

| Dimension | Score | Assessment |
| :--- | :---: | :--- |
| Toolchain reality and executability | **4/5** | All seven commands exist, the trace round-trip is a real gate, and the `TraceFile`/`AgentService` ordering is valid. T1/T2 are typecheck-visible signature/call-site gaps; T5 may break the location/vault cards if the controller shape is replaced rather than extended. |
| Scope and blast radius | **4/5** | The incident path (the API key ui-block card) is fully covered: delivery, 409 message, no Retry, trace lines, tombstone. T4/T5 are the remaining shared-card edges. |
| Codebase alignment and citations | **4/5** | The first- and second-pass citation errors are corrected, including `#saveApiKeyAnswer`, `trace-file.ts:21`, `parseLine`, and the 409 path. The `#resolvePersistedPrompt` signature, the `#closeForUserMessage` trigger, the early return and the `supportLog` source wording are the misses. |
| TDD rigour | **4/5** | The Red set now covers the answer/close resolve, the throwing callback on both paths, the non-pattern secret, the scope-only defect and the sink round-trip. T7 (allowed detail list) and T13 (resolve status) are the remaining test-precision gaps. |
| Breaking changes, rollout, rollback, resource economics | **5/5** | No wire change, additive trace kind, OTA rollback, no model calls, two lines per prompt, tombstone bounded at 256, emitter try/catch. The rollback and N-1 stories are sound. |

## 4. Required Actions

### Before implementation (High)

- [ ] **T1** Add `trigger` to `#resolvePersistedPrompt` without dropping `uiBlockState`, `vaultSaved` or `preview`; update `:1063-1069`, `:1072` and `:2785`.
- [ ] **T2** Add `trigger` to `#closePrompt`; pass `cancel` at `:2621` and the expiry trigger at `:2754`.
- [ ] **T3** Emit the resolve line before the `:3129` early return, or in a `finally`, and delete the tombstone in a `finally`.

### Before implementation (Medium)

- [ ] **T4** Render `controller.message` and honor `terminal` in `chat-location-request.tsx` and `chat-vault-request.tsx`, or scope the 409 message to `PromptStatus`.
- [ ] **T5** Keep `failedAnswers` as the answers and add `message`/`retry`/`terminal`, or update every consumer.
- [ ] **T6** Delete the tombstone in a `finally`, independent of the message lookup.

### In the same revision (Low)

- [ ] **T7** Define the allowed `detail` key list in the E2E and harness.
- [ ] **T8** Add D5 and D8 to the plan, or reference intent Q5/Q6.
- [ ] **T9** Correct `context_layer.md:21` to `(level, source, message)`.
- [ ] **T10** Use `cancel` for the cancelled resolution at `:1065`, or document `answer`.
- [ ] **T11** Align the emitter name in `spec.md:130` with `#emitPromptResolved`.
- [ ] **T12** Use "unknown" for the phone version in both the diagnostics file and the plan.
- [ ] **T13** Name the close mechanism in `eval_harness.md:23`, or accept both statuses.
- [ ] **T14** Fix the D5/D6 numbering in `plan.md`.

### Owner decisions still open

- [ ] **Q5 / D5. Tombstone.** Accept the bounded 256-entry `#recentPrompts` map so `inactive` lines keep `agentId`, `turnId` and `ageMs`? The alternative is to omit those fields on `inactive`. (`intent.md:94-95`, `spec.md:138-143`.)
- [ ] **Q6 / D8. Phone-log correlation.** Accept that the shareable support excerpt masks the requestId to `[id]` and that only the raw cache on the device keeps the correlation? (`intent.md:97-98`, `plan.md:84-86`.)
- [ ] **Q1-Q4 sign-off.** The plan proposes D1 restore delivery, D2 status-based messages, D3 keep the partial-form known defect, D4 trace as the first evidence. The sign-off boxes at `intent.md:102-103` and `plan.md:124-125` are still unchecked.

## 5. Third-Pass Verdict

**APPROVED — no blocking item remains.**

The third revision closes the two second-pass blockers. R1 is now a real terminal state: the controller carries `{ message, retry, answers }`, a 409 sets `terminal` and `retry=false`, `disabled` includes `terminal`, and `PromptStatus` hides Retry. R2 is now a single-emitter design: `#emitPromptResolved` is called only from `#resolvePersistedPrompt`; `#closePrompt` passes its trigger and does not emit; `#expirePrompt` gains a trigger with all six call sites named; the enum covers `answer`, `turn-end`, `timeout`, `cancel`, `clear` and `cleanup`; `new-prompt` is removed. The tombstone, the top-of-function respond span, the non-pattern secret test and the eval artifact table are all substantive improvements.

The three High follow-ups are code-level, not architectural: T1 preserves the existing `#resolvePersistedPrompt` optional parameters, T2 wires the `#closeForUserMessage` trigger, and T3 keeps the resolve line and tombstone cleanup working when the message is missing. They must be closed before implementation; they do not change the plan's architecture, its user stories or its rollback story. Once T1-T3 are in the implementation, this package is ready for the owner's Gate 3 sign-off.

## Third-Pass Addendum — T1-T5 Confirmation (2026-12-08)

- **T1 closed.** `spec.md:134` now uses `#resolvePersistedPrompt(pending, resolution, uiBlockState?, vaultSaved?, preview?, trigger?)` with `trigger` last; `plan.md:57-60` says the same and keeps the existing parameters.
- **T2 closed.** `spec.md:138-141` and `plan.md:61-63` add the `#closePrompt` trigger, name `#closeForUserMessage` at `:2621` with `trigger=cancel`, and pass the expiry trigger at `:2754`.
- **T3 closed.** `spec.md:136-137` and `plan.md:57-59` put the emitter before the message guard at `:3129`; a missing message still writes the resolve line and deletes the tombstone. This also closes T6.
- **T4/T5 closed.** `spec.md:82-85` and `plan.md:80-88` keep `failedAnswers` and add `failureMessage`, `retryable` and `terminal`; the location and vault cards switch to `failureMessage`. `PromptStatus` uses `retryable`.
- **T7-T10, T12-T14 closed.** The allowed `detail` keys are listed at `spec.md:129-130`; the answer-only trigger rule is at `spec.md:144-145`; D5/D8 are in `plan.md:13-15`; scenario 2 names `trigger=turn-end` (`eval_harness.md:23`); the diagnostics version is "unknown" (`diagnostics/2026-12-08-ask-card-submit-fail.md:5`); the context source wording is correct (`context_layer.md:21`).
- **T11 remains a low non-blocking nit:** `spec.md:134` still calls `#resolvePersistedPrompt` the "one emitter" while `plan.md:57` names `#emitPromptResolved` as the helper called only from it. The architecture is single-emitter; only the label differs.

**No blocking item remains. Verdict stays APPROVED.**
