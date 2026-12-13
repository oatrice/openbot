# #130 decision list (Backend, 2026-12-12)

## Done
- remote: deleted orphan `remote/api/src/google-oauth.ts` (fork-only, zero importers, absent in main). typecheck:remote 2 -> 0.
- api cache cluster: implemented generic `LocalAnswerCache<K>` + `localAnswerCache()` in truth-local-cache.ts (fork callers already written against it; absent even at fork base e42f). Hosted-absence/marketplace/server-wallet/signal-route caches typecheck now.
- api bindings: added fork bindings to WorkerBindings (APPS_DB/APPS_D1_*/SIGNIN_*/RESEND_WEBHOOK_SECRET/HOST_COPY_SINK). apps-d1 + signin-d1 typecheck now.
- api: 156 -> 119 errors.

## Needs Tech Lead decision (fork keep vs retire)
1. Routes (~8): resend webhook, google-apps credits, me/deletion, slack-route/removed. Fork-only; need binding (done: RESEND added), request-auth helpers (requestGoogleAppsCredits/requestAccountDeletion missing), route registration in routeTree.gen.ts, RemoteControlPlane.removeSlackWorkspace. Keep = restore helpers + register routes. Retire = delete route files + tests.
2. Experiment/probe scripts (~91 in 15 files: truth-add-back-cuts-e2e 51, mail-bounce-guard 9, extension-sign-in-list-worker 6, membership-truth-worker 4, slack-workspace-release 4, wallet-token-reads 3, mail-domain-guard 3, hosted-server-d1-cuts 2, signal-route-cache-worker 2, scale-step 1, session-feed-shared 1, host-list-copy-worker 1, google-apps-credits-e2e 1, membership-truth-e2e 1, catalog-site-reads 1). No package.json/CI references found. They probe fork truth-source internals upstream removed. Keep = port scenarios to v0.88 probe API (worker union/options changed). Retire = delete scripts (recoverable from git history).
3. Product truth modules (~14): membership-truth needs HostState.readTruthMembership/readTruthMembers + answer types; host-list-copy needs AccountLive.hostList + hostListCopyOn + rememberD1Overload; token-owner-reads needs SessionOwnerSharing; account-deletion-runtime needs deleteStoredAvatar + D1AuthRepository.closeAccount (+ SQL exports for its migration test); host-copy-sink-object needs copyHostTruthGroups. Keep = port these fork methods into upstream modules (each small-medium, semantics from fork callers). Retire = delete fork modules + their callers/tests (account deletion is likely product-live; do not retire without owner call).

## Blocked commit
Pre-commit hook typechecks api, so no commit/push until api is green (by design). Working tree holds the progress; nothing pushed.

## Resolution (2026-12-12, Tech Lead decisions applied)
- Routes KEEP+adapt: resend webhook, google-apps credits (receipt issuance not restored: no verifier/key contract in tree; service tolerates failure -> receipt null, paid credits still computed), me/deletion. Helpers requestAccountDeletion/requestGoogleAppsCredits added; routes registered in routeTree.gen.ts by hand following generator patterns.
- slack-route/removed RETIRED (deleted).
- Scripts RETIRED: truth-add-back-cuts-e2e, mail-bounce-guard-e2e, mail-domain-guard-e2e, extension-sign-in-list-worker+e2e, slack-workspace-release-e2e, wallet-token-reads-worker+e2e, google-apps-credits-e2e, test/mail-guard-migration.test.ts (integration removed upstream; mail-guard module remains unwired).
- Scripts KEPT+adapted: membership-truth-worker (async override), catalog-site-reads-worker (dropped removed uploads arg), session-feed-shared-worker (SessionCache ctor 1-arg), signal-route-cache-worker+e2e (slack-uninstall op removed), hosted-server-d1-cuts-worker (bindings added).
- Result: typecheck:api 156 -> 0; typecheck:remote 2 -> 0; auth-api tests 145 passed.

## Approach-2 revision (Tech Lead, 2026-12-12)
- SessionOwnerSharing dropped: session-directory.ts restored to base; token-owner-reads uses 3-arg sessionTokenOwner; scale-step forget call removed.
- copyHostTruthGroups dropped: host-copy-sink-object calls flushHostTruthOutbox per group.
- deleteStoredAvatar dropped: exported existing deletePreviousAvatar (Pick id|avatarUrl); runtime caller adapted.
- SQL exports + closeAccount kept in d1-auth-repository: no upstream equivalent exists (account-deletion is fork-only, absent in main); listed as added block.
- readTruthMembership/readTruthMembers + AccountLive.hostList kept as minimal added methods (no alternative API); listed here.
- LocalAnswerCache generic kept: upstream TruthLocalCache is session/user/host-keyed, no equivalent for fork cache keyspaces.
