# ADLC Stage 2 — Specification

- **Issue**: `oatricedev/openbot#95`
- **Base**: `gitlab/main` at `dde81f8f66`
- **Scope**: the **unconfigured** built-in local server, desktop main process + renderer. The configured local's account-backed Hide path and the mobile/web clients are unchanged.

## 1. User stories and acceptance criteria

### US1 — Remove the unconfigured Local entry

```gherkin
Given the built-in local server is unconfigured (role is null) and at least one other visible server exists
When the owner chooses "Remove server" on the Local row
Then the Local row disappears from the rail and from the server list
And the app selects another visible server when Local was active
And the state survives quitting and reopening the app
And no agent, chat, file, key, or team identity is deleted
```

### US2 — Restore

```gherkin
Given the unconfigured Local entry was removed
When the owner opens the server rail menu -> hidden servers and chooses "Show Local" (or uses the toast's Show action)
Then the Local row returns with the same identity and data as before
And the removed state is cleared
```

### US3 — Guard

```gherkin
Given the unconfigured Local entry is the only visible server
Then the Remove action is not offered
And a direct host call is refused with error.remote.localServerRemove
And the Local row stays visible
```

### US4 — Configured local is unchanged

```gherkin
Given the local server is configured (role is owner)
Then the row keeps today's "Hide server" action and the account-backed setHostHidden path
And no persisted localRemoved value is written
```

### US5 — No resurrection in the same profile

```gherkin
Given the owner removed the unconfigured Local in a profile
When that profile signs out and signs in again, or the app restarts
Then the Local entry stays removed
```

A brand-new profile starts with its own built-in entry; auto-removal for new profiles is O1 (not in this slice unless the owner promotes it).

## 2. Data and API

### 2.1 Stored state

`openbot-remote-servers-v1.json`, version 3 (same file, additive field):

```json
{
  "version": 3,
  "activeServerId": "local",
  "servers": [],
  "hiddenHostIds": [],
  "localRemoved": true
}
```

- `StoredRemoteServers.localRemoved: boolean` — default `false`.
- Parser (`readStoredRemoteServers`) reads it only when `typeof value.localRemoved === "boolean"`; missing/wrong type → `false`.
- Serializer (`serializeStoredRemoteServers`) writes it always and **extends the explicit return type at `remote-server-stored-shape.ts:111-119`**; otherwise the field is silently dropped.
- Older code ignores the field; no version bump.

### 2.2 Host list

`RemoteServerManager.list()` applies a pure helper after the existing `hidden` merge:

```ts
const localRemoved = this.#getLocalHostId() === null && this.#store.localRemoved;
withLocalServerRemoved(servers, localRemoved)
```

Rules:

- `localRemoved` applies **only when the local host id is null** (unconfigured). A configured local ignores it; its account-backed `hidden` is unchanged.
- If `localRemoved` and at least one other server has `hidden !== true`, the local summary gets `hidden: true`.
- If no other visible server exists, the local stays visible. The flag is not cleared on read; if another server appears later, the local hides again (same as today's localStorage guard).
- No `ServerSummary` field is added; `hidden?: boolean` already exists.
- The local summary's `name` fallback stays `"Local"`.

### 2.3 Setter

`RemoteServerManager.setHidden(serverId, hidden)`:

1. **Insert this branch before the existing `hostId === null || !this.#accountHidden.has(serverId)` check** (`remote-server-manager.ts:1262`): when `serverId === LOCAL_SERVER_ID` and `this.#getLocalHostId() === null` (unconfigured):
   - For `hidden === true`, call the pure `localRemovalRefusal(list())`; when it returns an error, fail with `error.remote.localServerRemove` (an existing key in `packages/i18n/src/messages/en/error/remote.ts:74`, resolved through `sourceText`; no new i18n key).
   - Set `localRemoved` through `RemoteServerStore.setLocalRemoved`, which persists.
   - Call `this.#emitChanged()` before returning `this.list()` so secondary windows, the page rail, and the island update. `requestDirectoryRefresh()` is not needed for local state.
   - For `hidden === false`, clear `localRemoved`, emit, and return `list()`.
2. Otherwise keep the existing code path exactly, including the account path (`#accountHidden.has(LOCAL_SERVER_ID)` → `transport.setHostHidden`) and its `serverNotFound` error. The configured local is untouched.
3. `localRemovalRefusal(servers)` is shared by `withLocalServerRemoved` and the new branch, so the read-time guard and the write-time refusal cannot drift.

### 2.4 Renderer

- `isHidden(server)`:
  `server.hidden === true || (server.kind === "local" && localServerHidden() && anotherNonHiddenServer())`.
  The fallback guard is "another server with `hidden !== true`", aligned with the host, not "any remote".
- `hide` for an unconfigured local (`server.kind === "local" && server.role === null`): select another server first (the existing `hide` sequence), then call `setHidden(local, true)`; on success, clear the legacy key. On failure, show `server.rail.hideFailed` and leave the row. A brief `configured`/`role` race is accepted: the host may answer `serverNotFound`; the owner retries, and no partial state is written.
- `show` for the local: call `setHidden(local, false)` and clear the legacy key.
- One-time migration: if the legacy key is `"true"`, run the same select-then-hide sequence once per session, then clear the key. On failure, keep the key and retry on the next launch, not on every list refresh. Add a module-level `migrationStarted` boolean.
- `shown(server)` keeps the active row visible (`server.active || !isHidden(server)`); if the active local is hidden by a direct host call, it remains visible until the user selects another server. `hiddenServers()` excludes the active server (`!server.active`), so the same row is not listed twice.
- Menu: exactly one action for the local row, gated by `server.kind === "local" && server.role === null`:
  - unconfigured: "Remove server" (`server.rail.remove`), destructive style.
  - configured (`server.kind === "local" && server.role !== null`): today's "Hide server" (`server.rail.hide`).
  - Remote rows keep today's Hide/Remove/Delete.
- After removal, show a toast with `server.settings.removedTitle` and a "Show" action (`server.rail.showLocal`); no modal. The toast's Show and the server rail menu → hidden servers are the two restore paths; "Add server" has no hidden list.

### 2.5 Mobile and web

No code change.

- Mobile: the unconfigured local is not a directory host (`server-status.ts:112` maps `host.hidden`), so it never appears in the mobile drawer. A configured local keeps the existing account Hide. There is no mobile restore for the unconfigured local.
- Web: `WebWorkspace.tsx:745` reads the directory, not `RemoteServerManager.list()`; `localRemoved` is invisible to it. The configured-local account path is unchanged. Do not claim cross-client restore.

## 3. Behaviour matrix

| Case | Remove action | Host state | Visible result |
| :--- | :--- | :--- | :--- |
| Unconfigured local + another visible server | offered | `localRemoved=true` | local hidden; other list unchanged |
| Unconfigured local + local child server (`thisComputer`) | offered | `localRemoved=true` | local hidden; child stays |
| Unconfigured local is the only server | not offered | refused | local visible |
| Only other server is hidden | not offered | refused | local visible |
| Active local removed | offered | `localRemoved=true` | renderer selects another server first |
| Restore | "Show" | `localRemoved=false` | local visible with same data |
| Restart / sign-in, same profile | persisted | `localRemoved=true` | local stays hidden |
| Other server later removed | hidden state stays | read-time guard | local visible (no lockout) |
| Configured local | "Hide server" only | account `setHostHidden` | unchanged |
| Configured but unpublished local | "Hide server" only | localStorage fallback | unchanged |
| Corrupt/read-only store | toast error | no change | local stays visible |
| Older desktop (downgrade) | n/a | `localRemoved` ignored | local reappears |

## 4. Compatibility

- **Wire**: none. `hidden` is already in `ServerSummary`; mobile and web already consume or filter it.
- **Storage**: additive boolean; the parser ignores unknown fields and defaults safely.
- **N-1**: an older desktop build ignores `localRemoved`; the local reappears (acceptable downgrade). Older mobile and web are unchanged.
- **Rollback**: this MR writes no account flag. Revert the commit; `localRemoved` becomes inert; the unconfigured local reappears; no data cleanup, no `setHostHidden(false)` needed.

## 5. Error handling

- No other visible server: `localRemovalRefusal` returns an error; the host throws `error.remote.localServerRemove` (existing key, already translated); the renderer never shows the action.
- Persistence failure: the store's existing error path; the renderer shows `server.rail.hideFailed` and leaves the row.
- Legacy migration failure: keep the key; retry once on the next launch. Never retry on every `applyServerSummaries` call.

## 6. Out of scope

- Auto-removal for brand-new profiles (O1).
- Account-synced removal (O2).
- The configured local's account Hide path.
- Mobile kind label change.
- Real data deletion.
- Changing the `"Local"` name fallback.
