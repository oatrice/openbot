# `[TEST]` / `[EXP]` turn capability block

A user message whose first line starts with `[TEST]` or `[EXP]` is a check, not a decision.
`TurnCapabilityGuard` (`src/backend/agent/turn-capability.ts`) reads that tag when the turn starts
and refuses the tool calls that would change production:

| Category | Refused tools |
| --- | --- |
| Shared data | `execute_data`, `delete_table`, `remember`, `forget_memory`, `messaging_remember`, `messaging_forget_memory`, all `crm_*` writes except `crm_find` |
| Routines | `create_routine`, `update_routine`, `delete_routine`, `test_routine`, the webhook routine tools, the routine-flow connect tools, `routine_*` |
| Agents | `create_agent`, `update_agents`, `delete_agent`, `update_profile`, the sidebar tools, `add_agent_folders`, `set_browser_profile`, `interrupt_agent`, the local skill tools |
| Messages and public sites | `send_message`, `send_to_channel`, `messaging_post`, `create_channel`, `update_channel`, `send_feedback`, `withdraw_feedback`, `pin_message`, `react_to_user_message`, `publish_site`, `replace_site`, `delete_site` |
| Vault | `save_api_key`, `remove_api_key`, `openbot_browser.save_vault_item`, `openbot_browser.delete_vault_item` |
| Payments | `openbot_browser.request_link_payment`, `openbot_browser.request_near_payment`, `openbot_browser.fill_card` |
| Browser forms | `openbot_browser.press`, `openbot_browser.submit_secret`, `openbot_browser.evaluate`, `openbot_browser.run_script`, `openbot_browser.handle_dialog`, `openbot_browser.upload_files` |
| Files | `organize_library` |

A tagged turn keeps reading, shell inside its workspace, and reporting (`ask_user`, `dashboard`,
`html_render`, history, `query_data`, `list_*`, browser snapshot/click/navigate).

A refusal names the tool and points the model at `Main · Sandbox (OatRice)`:

```
openbot.create_routine is blocked on a [TEST] turn: a check may read and report, not change
production. Hand the change to Main · Sandbox (OatRice).
```

The tag is exact and case-sensitive on the first line after trimming. `[TESTING]`, `[CHECK]` and
lower-case `[test]` stay untagged, so a typo cannot lock the owner out. The flag is held per turn
and removed when the turn ends; an untagged turn, a teammate's own turn, and a client that never
sends a tag are unchanged.

Enforcement point: one check at the top of `OpenBotToolRouter.handle` for `item/tool/call`, before
any OpenBot or OpenBot browser tool runs. Local skill, vault, API-key and payment tools all pass
through that point. Provider-native file and shell tools are not routed here; the existing
workspace sandbox stays their only boundary, so a tagged turn is **not** additionally limited to
the workspace (see "Not covered" in the MR).

## Kill switch

Two controls, no restart needed:

- Environment: `OPENBOT_TURN_CAPABILITY=off` (also `0`, `false`, `no`, `disabled`).
- Setting file: `<user data>/turn-capability.json` with `{"enabled": false}`.

An explicit environment value wins; otherwise the setting file decides. An unknown value or an
unreadable file is ignored, which keeps the guard on rather than silently disabling it. With both
controls unset the guard is **on**: the incident this guards against is a check writing to
production. The table above is the whole policy; there is no tool or tag that bypasses it.

## Weekly audit

Each refused call appends one JSON line to `<user data>/turn-capability-denials.jsonl`:

```json
{"at":"2026-12-08T10:00:00.000Z","agentId":"…","threadId":"…","turnId":"…","tag":"test",
 "namespace":"openbot","tool":"save_api_key","reason":"vault"}
```

One query for the week (last 7 days), grouped by tool:

```sh
jq -s '[.[] | select(.at >= (now - 7*86400 | todate))] | group_by(.tool)
       | map({tool: .[0].tool, count: length})' \
  "<user data>/turn-capability-denials.jsonl"
```

Count one agent's denials instead:

```sh
jq -s '[.[] | select(.agentId == "agent-…")] | length' \
  "<user data>/turn-capability-denials.jsonl"
```

A denial row is written after the refusal is decided, so a failed append never lets the call
through; it only loses the audit line (logged as `turn-capability` warning).
