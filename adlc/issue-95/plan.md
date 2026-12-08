# ADLC Stage 3 — Plan

- **Issue**: `oatricedev/openbot#95`
- **Branch**: `feat/95-remove-local-server`
- **Worktree**: `/data/OpenBot/Shared/worktrees/openbot-local-remove`
- **Base**: `gitlab/main` at `dde81f8f66`
- **Status**: Draft — Gate 2/3 pending
- **Implementer**: owning engineer (Squad per routing); this agent writes the plan and issue only.

## 1. Atomic tasks

### Task 0 — Provision and baseline (blocker B1)

```bash
cd /data/OpenBot/Shared/worktrees/openbot-local-remove
bun install --frozen-lockfile
bunx vitest run src/main/remote-server-urls.test.ts
```

Record the baseline result in the MR before adding tests. The first command installs the workspace; the second proves the harness resolves `@openbot/*` packages on `dde81f8f66`. Do not claim a Red result from a broken harness.

Verified 2026-12-08 in this worktree: `bun install --frozen-lockfile` installed 1597 packages; `bunx vitest run src/main/remote-server-urls.test.ts` passed (1 file, 3 tests). The harness is runnable; the planned Red failure is a missing new module/field, not a missing dependency.

### Task 1 — Red tests (no implementation)

Files:

- `src/main/local-server-removal.test.ts` (new)
- `src/main/remote-server-stored-shape.test.ts` (new)
- `src/main/remote-server-store.test.ts` (new; temp dir + fake cipher)

Cases:

1. `withLocalServerRemoved([local, remote], true)` → local has `hidden === true`.
2. `withLocalServerRemoved([local], true)` → local is unchanged (no lockout).
3. `withLocalServerRemoved([local, hiddenRemote], true)` → local unchanged.
4. `withLocalServerRemoved([local, remote], false)` → unchanged.
5. `localRemovalRefusal([local, remote])` → `null`; with only local → an error; with a hidden remote → an error.
6. `readStoredRemoteServers` reads `localRemoved: true`; missing/wrong type → false; keeps the field through `serializeStoredRemoteServers`.
7. `RemoteServerStore.setLocalRemoved(true)` persists; a new store instance on the same path loads `true`; `false` round-trips.
8. A stale `localRemoved: true` with no other visible server lists the local as visible.

Command:

```bash
bunx vitest run src/main/local-server-removal.test.ts src/main/remote-server-stored-shape.test.ts src/main/remote-server-store.test.ts
```

Expected after Task 0: the new test files load but fail to import `local-server-removal.ts` / the new field. Record that failure; it is the Red evidence.

### Task 2 — Main state and helpers (Green)

- `src/main/remote-server-stored-shape.ts`
  - Add `localRemoved: boolean` to `StoredRemoteServers`; default `false` in `emptyStoredRemoteServers`.
  - `readStoredRemoteServers`: `localRemoved: value.localRemoved === true`.
  - `serializeStoredRemoteServers`: include it and **extend the explicit return type at `:111-119`**, otherwise the field is dropped.
- `src/main/remote-server-store.ts`
  - `get localRemoved(): boolean`.
  - `setLocalRemoved(removed: boolean): Effect<void, RemoteWorkflowError>` — no-op when unchanged, persist otherwise.
- `src/main/local-server-removal.ts` (new)
  - `withLocalServerRemoved(servers, removed): ServerSummary[]` — hide the local only when another server has `hidden !== true`.
  - `localRemovalRefusal(servers): Error | null` — the same guard as a decision, shared by the read and write paths.
- `src/main/remote-server-manager.ts`
  - `list()`: `const localRemoved = this.#getLocalHostId() === null && this.#store.localRemoved;` then apply `withLocalServerRemoved`.
  - `setHidden`: **insert the new branch before** the existing `hostId === null || !this.#accountHidden.has(serverId)` check. For `LOCAL_SERVER_ID` when `#getLocalHostId() === null`, call `localRemovalRefusal(list())` for `hidden === true`, then `setLocalRemoved`, then `this.#emitChanged()` before returning `list()`; no `requestDirectoryRefresh()` for local state. When the host id is not null, keep the existing account path untouched.
- i18n: **no file changes.** Reuse the existing `error.remote.localServerRemove` (`packages/i18n/src/messages/en/error/remote.ts:74`, already translated) and the existing UI keys `server.rail.remove`, `server.rail.showLocal`, `server.settings.removedTitle`. Do not add a key, do not edit `zh-Hant`, and do not add `i18n:check` to the gate (the base commit has 19 pre-existing failures unrelated to this change).

Verify the Red tests turn green before touching the renderer.

### Task 3 — Renderer and shared UI

- `src/renderer/src/features/servers/servers-context.tsx`
  - Replace `moveLocalServerHiddenToAccount` with a one-time migration: module-level `migrationStarted`, run once per launch from `applyServerSummaries` only when the legacy key is `"true"`; if the local is active, select another server first; then `setHidden(local, true)`. Clear the key on success; on failure keep it and retry on the next launch, never on every refresh.
- `src/renderer/src/features/servers/server-actions.ts` (all renderer edits are here)
  - `isHidden`: `server.hidden === true || (server.kind === "local" && localServerHidden() && anotherNonHiddenServer())`; align the fallback with the host guard.
  - `hide` for `server.kind === "local" && server.role === null`: select another server first (existing sequence), then `setHidden(local, true)`; on success clear the legacy key; on failure toast `server.rail.hideFailed`. Accept the brief `configured`/`role` race (`serverNotFound`); no fallback write, the owner retries.
  - `show` for a local: `setHidden(local, false)` and clear the key.
  - `hiddenServers()`: exclude the active server (`!server.active`) so a directly hidden active local is not listed in both the rail and the hidden folder.
  - Supply `onRemoveLocal`/`canRemoveLocal`; after removal show a toast with `server.settings.removedTitle` and a "Show" action (`server.rail.showLocal`), no modal.
- `packages/ui/src/features/servers/ServerActionItems.tsx`
  - Add optional `onRemoveLocal` / `canRemoveLocal`; render exactly one local action, gated by `server.kind === "local" && server.role === null`:
    - unconfigured: "Remove server" (`server.rail.remove`), destructive.
    - configured (`server.kind === "local" && server.role !== null`): today's "Hide server" (`server.rail.hide`).
  - Keep `onRemoveLocal` undefined at the five render sites (`ServerMenu.tsx:288,362,418,489`; `ServerRail.tsx:671`) and the web client (`WebWorkspace.tsx:212`), so their behaviour is unchanged.

### Task 4 — Docs

- `docs/architecture/servers.md`: a short paragraph on the unconfigured local entry, `localRemoved`, the guard, restore, and the unchanged configured path.
- `adlc/issue-95/review.md`: re-review output.

### Task 5 — Verification and MR

```bash
bunx vitest run src/main/local-server-removal.test.ts src/main/remote-server-stored-shape.test.ts src/main/remote-server-store.test.ts
bunx vitest run src/main/remote-server-urls.test.ts
bun run typecheck:node
bun run typecheck:renderer
bun run typecheck:contracts
bun run lint
```

No i18n file changes, so `i18n:check` is not a gate for this MR (the base commit has 19 pre-existing failures unrelated to issue 95; do not include it and do not claim a green i18n run). `typecheck:i18n` is likewise not required because `packages/i18n` is untouched.

Manual check (desktop, temp userData):

1. Start with an unconfigured local + one remote.
2. Remove Local → row gone, other server selected, toast visible.
3. Quit and reopen → still gone.
4. Server rail menu → hidden servers → Show Local (or the toast's Show action) → row returns.
5. Remove the remote, leave only Local → Local visible; Remove not offered.
6. Configure the local, then confirm the row shows only Hide, not Remove.
7. Phone/web: unchanged; the unconfigured local never appears there.

MR: `feat/95-remove-local-server` → `main`, body `Closes #95`, pipeline green, authored by the owning engineer; merged by a tech lead.

## 2. Impact and risk

| Risk | Mitigation |
| :--- | :--- |
| `setHidden` is used by remote rows | Branch on `LOCAL_SERVER_ID` and `#getLocalHostId() === null`; configured/remote paths untouched |
| A hidden local becomes the only server | `localRemovalRefusal` at write time; `withLocalServerRemoved` at read time; renderer guard aligned |
| Legacy migration retries every refresh | Module-level once-per-launch guard; keep the key on failure; retry next launch |
| Active local hidden directly | `shown()` keeps the active row visible and `hiddenServers()` excludes the active row, so it appears once; the normal path selects another first. When the last remote is deleted, `activeServerId` resets to local and the row is visible; the flag stays |
| Other windows keep a stale list | The new `setHidden` branch calls `#emitChanged()` before `list()` |
| Older host / mixed version | The desktop bundles the host; no mixed-version claim. The renderer fallback remains for a downgrade but uses the aligned guard |
| Store corruption/read-only | Existing store error path; toast; no partial write |
| Shared `ServerActionItems` consumers | Optional callback defaults to undefined at the five render sites and the web client |

## 3. Deployment & rollback checklist

| Item | Plan |
| :--- | :--- |
| **Flag strategy** | No runtime flag: additive UI + additive stored boolean; the remove action is reversible in-app. Kill switch = `git revert` the commit. |
| **Compatibility** | No wire change (`hidden` already exists); older clients ignore the store field; older desktop shows the local again after a downgrade; mobile/web unchanged. |
| **Rollback procedure** | `git revert` the merge; `localRemoved` stays inert; the unconfigured local reappears; **no account flag was written**, so no `setHostHidden(false)` repair is needed; no data cleanup. |
| **Verification** | Baseline + targeted vitest, three typechecks, lint, manual matrix, pipeline green before merge. i18n is unchanged (existing keys) and is not a gate. |

## 4. Parallel allocation

- **Main/state**: shape, store, helpers, manager (one owner; serial).
- **Renderer/UI**: migration, action, toast (after the main API is stable).
- **Docs**: architecture paragraph (parallel with the renderer).
- **Review**: fresh-context `adlc-doc-reviewer`; then a code reviewer before merge.

## 5. Human-in-the-loop checkpoints

- [ ] **Gate 1:** owner approves intent and O1/O2.
- [x] **Gate 2:** `adlc-doc-reviewer` verdict `APPROVED` (see `adlc/issue-95/review.md`). Reviewed by AI Architect.
- [ ] **Gate 3:** owner approves this plan; implementation starts.
- [ ] **Gate 4:** MR reviewed by QA/tech lead and merged; this agent does not merge code.

## 6. Guard

- The `adlc` CLI is not installed (`which adlc` → not found); use plain `git worktree` and handwritten artifacts. Do not claim a pre-commit guard.
- The repo-root `adlc/` holds other issues' artifacts; this plan lives in `adlc/issue-95/` and must not overwrite them.
