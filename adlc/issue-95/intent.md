# ADLC Stage 1 — Intent

- **Feature**: Remove the unconfigured built-in Local server entry (persisted, reversible)
- **Repository**: `nightly-labs/openbot` (brownfield), fork `oatricedev/openbot`
- **Tracker**: `oatricedev/openbot#95`
- **Branch**: `feat/95-remove-local-server` (base `gitlab/main` at `dde81f8f66`)
- **Status**: Draft — Stage 1/3 sign-off pending
- **Date**: 2026-12-08

## 1. Problem statement

The owner renamed the built-in local server from **Local** to **Macbook** on the Mac (`0.85.0-oat.3`). Then they created a new app profile (separate userData), signed in with the same account, and saw a **Local** entry again. They read it as the app creating a second local server because no server named "Local" existed. They want to remove that entry in a future version, under one condition: the original local server (renamed **Macbook**) must still exist.

## 2. Verified behaviour on `gitlab/main`

1. **The row is synthesised, not created.** `src/main/remote-server-summaries.ts:14-40` always prepends a summary for `LOCAL_SERVER_ID`, with `name: "Local"`; `src/main/ipc/team-handlers.ts:251-266` (`withLocalHostSummary`) replaces the name with `host.getStatus().serverName ?? "Local"`. A new profile has no team identity in its own `openbot-team-server-v2.json`, so the built-in server is unconfigured and shows the fallback. No server process or host identity is created on sign-in (`src/main/index.ts:1370-1399`; `src/main/team-store.ts:299-341` only selects an existing host for the account).
2. **The unconfigured local has no persistent remove.** It can only be hidden with `localServerHidden` in renderer `localStorage` (`src/renderer/src/features/servers/servers-context.tsx:23-31`, `219-236`); `server-actions.ts:48-50, 121-147` gates the hide and `packages/ui/src/features/servers/ServerActionItems.tsx:75-77` offers Delete only for `kind === "remote"`.
3. **The configured local already has a persistent hide.** `RemoteServerManager.setHidden` (`src/main/remote-server-manager.ts:1252-1269`) maps `LOCAL_SERVER_ID` to the local host id and calls `transport.setHostHidden`; `list()` (`817-839`) adds `hidden` from `#accountHidden`. This path is **out of scope** for this MR and must stay unchanged.
4. **The list is one projection.** `list()` feeds `list`, `select`, `setHidden`, `reorder`, and `setMuted` (`src/main/ipc/team-handlers.ts:71-88`); `withLocalHostSummary` preserves `hidden` by spreading the summary.
5. **The stored server list is tolerant.** `src/main/remote-server-stored-shape.ts:41-109` parses v1/v2/v3 by hand and ignores unknown fields, so a new state field is additive and safe for older code.
6. **Mobile does not list an unconfigured local.** `MobileServer.hidden` (`apps/mobile/src/features/workspace/model/workspace-types.ts:276-301`) and `visibleServers = servers.filter((server) => !server.hidden)` (`server-drawer-content.tsx:192-193`) operate on directory hosts; the unconfigured local is not a directory host. The "Local" text on mobile is a **kind label** (`:156-158`), not a server name.
7. **The web client reads the directory, not `list()`.** `WebWorkspace.tsx:745` builds `hidden` from the host list and `web-host-connections.ts:386,394` skips hidden hosts. A `localRemoved` stored in this profile's remote-server store is invisible to it; the configured-local account path is the only thing it sees.

## 3. Decisions already settled with the requester

1. Remove means **take the unconfigured Local entry out of the list**, not delete the local server, its agents, chats, or team identity. It must be reversible.
2. The action is available only when **at least one other visible server exists**. The renamed Macbook (remote in the new profile) satisfies this.
3. A removed entry should not return on the next launch or sign-in **of that profile**. Removal is profile-scoped.
4. Data on disk stays intact; restoring returns the same agents and chats.
5. The configured local keeps its existing account-backed Hide path; this MR does not change it.
6. Use "Remove server" for the unconfigured local (reversible) and keep "Hide server" for the configured local. One action per row.

## 4. Open decisions for the owner

- **O1 — fresh profiles (the reported symptom).** A brand-new profile still starts with its own unconfigured Local entry; after removal it stays removed in that profile. Should this MR also auto-remove the unconfigured local when the signed-in account already has other servers? Recommended: **no in this MR**; the owner can remove it once per profile, and auto-removal needs a tri-state (`unset`/`owner showed`/`owner removed`) and a first-run notice. The owner must confirm that manual remove is acceptable, or promote auto-removal into this slice.
- **O2 — scope.** Should a removed local stay removed only in the profile that removed it (current design), or across the account? The data model implements per-profile. Recommended: **per-profile**; account-wide would need a central-auth preference and is a separate change.

Resolved: O3 (action name) is now "Remove server" for the unconfigured local; the configured local keeps "Hide server".

## 5. Non-goals

- Deleting the local server's data, agents, chats, keys, or `openbot-team-server-v2.json`.
- Changing the configured local's account-backed Hide path, or adding an account write in this MR.
- Auto-removal for brand-new profiles (O1, unless the owner promotes it).
- Mobile or web-client restore of the unconfigured local; neither lists it.
- Merging app profiles or detecting that two profiles run on the same machine.
- Changing the `"Local"` fallback name.
- Upstream parity; a `nightly-labs/openbot` PR is optional.

## 6. Success criteria

- Given an unconfigured local server and another visible server, the owner can remove Local from the rail; it stays removed after restart and the app selects another server.
- Given Local was removed, the owner can restore it from the server rail menu → hidden servers (or the toast's Show action); the same agents and chats are present.
- Given only one server exists (or the only other one is hidden), the remove action is unavailable and the host refuses the change.
- The configured local's Hide path is unchanged, and the local row offers exactly one of Remove/Hide.
- Mobile and the web client behave exactly as today.
- No new server identity is created by sign-in, removal, or restore.
- Unit tests cover the guard, persistence, restore, the stale-state case, and the legacy migration.

## 7. Negative constraints (MUST NOT touch)

- `src/main/team-store.ts` identity/account activation, keys, members, or `openbot-team-server-v2.json`.
- Agent data, chats, files, or the local server's userData directory.
- The `ServerSummary` wire shape: reuse the existing `hidden?: boolean`; do not add a new field.
- `remote-server-summaries.ts` local `name` fallback.
- The configured local's `transport.setHostHidden` path.
- The `openbot:local-server-hidden` localStorage key without a one-time migration.

## 8. Checkpoint

- [ ] **Stage 1 approved by owner** (O1, O2)
