# ADLC Context Layer — issue 95

## Grounding sources (branch `feat/95-remove-local-server`, base `dde81f8f66`)

- `packages/contracts/src/ipc-team-host.ts:77-110` — `ServerSummary`; `hidden?: boolean` already exists. No wire change is planned.
- `src/main/remote-server-summaries.ts:14-40` — synthesised local summary, `name: "Local"` fallback.
- `src/main/ipc/team-handlers.ts:251-266` — `withLocalHostSummary`; name from host status; `role: status.configured ? "owner" : null`.
- `src/main/ipc/team-handlers.ts:71-88` — every server reply (`list`, `select`, `setHidden`, `reorder`, `setMuted`) goes through `withLocalHostSummary`.
- `src/main/remote-server-manager.ts:817-839` — `list()` adds `hidden` from `#accountHidden`.
- `src/main/remote-server-manager.ts:1252-1269` — `setHidden`; maps `LOCAL_SERVER_ID` to the local host id; account path.
- `src/main/remote-server-stored-shape.ts:41-109` — tolerant v1/v2/v3 parser; new field is additive.
- `src/main/remote-server-stored-shape.ts:111-148` — explicit serializer return type; a new field must be added to both the type and the returned literal.
- `src/main/remote-server-store.ts:139-140, 226-232, 372` — hidden-host state and persistence pattern.
- `src/renderer/src/features/servers/server-actions.ts:48-50, 121-147` — `isHidden`, `canHide`, `hide`, `show`.
- `src/renderer/src/features/servers/servers-context.tsx:23-31, 219-236` — localStorage hide, once-per-session account migration.
- `packages/ui/src/features/servers/ServerActionItems.tsx:75-77, 145-190` — menu items; delete is remote-only.
- `packages/ui/src/features/servers/ServerMenu.tsx:288, 362, 418, 489` and `ServerRail.tsx:671` — render sites of `ServerActionItems`; the web client imports its callback type at `WebWorkspace.tsx:212`.
- `apps/mobile/src/features/workspace/model/workspace-types.ts:276-301` — `MobileServer.hidden`.
- `apps/mobile/src/features/servers/components/server-drawer-content.tsx:156-158, 192-193` — kind label and hidden filter.
- `apps/mobile/src/features/workspace/model/server-status.ts:112` — mobile maps `host.hidden`; an unconfigured local is not a directory host.
- `src/renderer/src/features/web-client/WebWorkspace.tsx:745` — web client builds `hidden` from the directory.
- `src/renderer/src/features/web-client/web-host-connections.ts:386, 394` — web client skips hidden hosts.
- `docs/architecture/servers.md` — server/storage architecture; update the local server section.

## Tool inventory and permissions

| Area | Read | Write |
| :--- | :---: | :---: |
| `packages/contracts/src/ipc-team-host.ts` | yes | no (reuse `hidden`) |
| `src/main/remote-server-*` | yes | yes, additive state only |
| `src/main/local-server-removal.ts` (new) | n/a | yes |
| `src/main/remote-server-stored-shape.ts` | yes | yes, additive field + return type |
| `src/renderer/src/features/servers/*` | yes | yes, UI wiring |
| `packages/ui/src/features/servers/ServerActionItems.tsx` | yes | yes, optional local action; `onRemoveLocal` stays undefined at the five render sites and the web client |
| `packages/i18n/src/messages/en/error/remote.ts` | yes | **no** (reuse the existing `error.remote.localServerRemove`) |
| `apps/mobile` | yes | **no** (unchanged) |
| `src/main/team-store.ts`, `openbot-team-server-v2.json`, agent data | yes | **no** |
| `remote/` protocol codecs | yes | no |
| Database schema | n/a | no |

## Drift prevention

- Every claim about existing code cites a path and line. Recheck the cited lines before implementation; `gitlab/main` moves.
- The user's report is evidence of behaviour, not of a second server. The code check is authoritative.
- The mobile claim is limited to the directory host list and the kind label; no mobile runtime was exercised.
- The web client reads the directory (`WebWorkspace.tsx:745`), not `RemoteServerManager.list()`; a per-profile `localRemoved` is invisible to it. The configured-local account path is the only web-visible state, and this MR does not change it.
- `ServerActionItems` is shared by five desktop render sites and the web client; the new optional callback must default to undefined so those sites keep today's behaviour.

## Token and latency budget

- No LLM calls, no network calls in the path.
- `list()` stays O(n) over the server list; the guard scans the same list once.
- Persistence is one small JSON write per toggle, on a user action only.

## Checkpoint

- [ ] Context layer reviewed with the plan.
