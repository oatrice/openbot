# Diagnostics — phone prompt answer fails with a generic message

- Incident: 2026-12-08, 18:25–18:33 ICT
- Server: GCE host, build 0.85.0-oat.3
- Client: OpenBot phone app (iOS), version unknown (not recorded at the time)
- Issue: #93

## Timeline (database evidence)

| Time ICT | Event |
| --- | --- |
| 18:25:31 | `prompt.requested` `df84e436-…` (block `274b58c5-…`, turn `867dce77-…`) |
| 18:33 | User screenshot: card "2 of 2", error, Retry |
| 18:48:30 | `prompt.resolved` = `expired` |
| 18:48:31 | `turn.completed` = `interrupted` |

The prompt was open when the user tapped the answer. It expired when the turn ended. This is not the
upstream expired-form bug (PR #26163).

## Test that rules out a server refusal

The server does not refuse a partial form answer. The fallback at
`packages/contracts/src/ui-blocks.ts:884-899` builds a text response:

```text
{"scope":["All agents (Vault)"]} -> {"actionId":"_text","text":"Save for: All agents (Vault)"}  valid: true
```

The prompt stayed open, so the answer never reached the server path.

## Leading cause

`apps/mobile/src/features/workspace/context/mobile-workspace-context.tsx:3074-3075` refuses the answer
when the phone cannot find the prompt in the active turn. The card stays visible. The controller turns
every error into one message. Retry repeats the same check.

Alternative cause, not excluded: the HTTP request failed. The phone support log is not available.

## Missing evidence

- Phone support log for 18:25–18:35 ICT.
- No prompt lifecycle events in `trace.ndjson`.

## Next step

Plan: `adlc/issue-93/plan.md`. The plan adds prompt trace lines and restores delivery.
