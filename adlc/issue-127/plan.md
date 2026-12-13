# Plan (#127) — pstack bug-fix
- Goal: side-thread waiting block within ~1 s of enqueue on web client (measured enqueue to DOM), 3 rounds on mr77-backed client.
- Pass/fail: new merge unit tests red before, green after; existing awaiting-replies/thread tests green; typecheck green; live 3-round median and max reported honestly (no threshold forcing).
- U1 derivation merge helper + unit tests (red first). U2 wire side-thread view to merged derivation. U3 targeted tests + typecheck + biome. U4 local build smoke against mr77 + live 3-round measure. U5 Draft MR, no merge.
- Deployment/rollback: renderer-only, additive derivation with snapshot fallback; revert restores snapshot-only behaviour. No flag; no server deploy.
