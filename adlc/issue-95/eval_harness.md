# ADLC Stage 4 — Evaluation Harness

## 1. Deterministic tests (SDLC gate)

Provision once, then run in the worktree:

```bash
cd /data/OpenBot/Shared/worktrees/openbot-local-remove
bun install --frozen-lockfile
bunx vitest run src/main/remote-server-urls.test.ts
bunx vitest run \
  src/main/local-server-removal.test.ts \
  src/main/remote-server-stored-shape.test.ts \
  src/main/remote-server-store.test.ts
bun run typecheck:node
bun run typecheck:renderer
bun run typecheck:contracts
bun run lint
```

All listed commands must pass with zero failures. The first Vitest run is the base-commit harness baseline; the second is the feature suite. The files are collected by the `node` project (`src/main/**/*.test.ts` in `vitest.config.ts:26`).

`i18n:check` is **not** a gate for this MR: no i18n file changes (the host error reuses `error.remote.localServerRemove` and the UI reuses existing keys), and the base commit already exits 1 with 19 pre-existing failures unrelated to issue 95. Do not claim a green i18n run.

The manager wiring (`list()` and `setHidden`) is not unit-tested: `RemoteServerManagerOptions` has 12 fields including a WebRTC transport (`remote-server-manager.ts:280-293`), so a manager harness is out of scope. Its decision logic is extracted into `localRemovalRefusal` and tested; the wiring is verified by the manual matrix and code review. Do not claim a manager test.

## 2. Scenario matrix

| # | Scenario | Expected | Covered by |
| :---: | :--- | :--- | :--- |
| 1 | Remove an unconfigured Local with one visible remote | Local hidden; remote unchanged | `local-server-removal.test.ts` |
| 2 | Remove Local when it is the only server | Refused; Local visible | `localRemovalRefusal` test + manual |
| 3 | Remove Local when the only other server is hidden | Refused; Local visible | `localRemovalRefusal` test |
| 4 | Remove Local with a local child server (`thisComputer`) | Allowed; child stays | helper test |
| 5 | Restore | Local visible; `localRemoved=false` | store round-trip + manual |
| 6 | Restart after remove | Still hidden | store reload test |
| 7 | Sign out and sign in again in the same profile | Still hidden | store reload + manual |
| 8 | Remove the other server later | Local becomes visible (no lockout) | stale-state helper test |
| 9 | Active Local is removed through the UI | Renderer selects another server; row gone | manual |
| 10 | Active Local hidden by a direct host call | Row stays visible (`shown()`); `hiddenServers()` excludes the active row, so it appears once | manual + code review |
| 11 | Legacy localStorage `"true"` | Migrates once per launch; key cleared | manual |
| 12 | Legacy migration fails | Key kept; retried next launch, not every refresh | code review |
| 13 | Configured local | Only "Hide server"; account path unchanged | manual |
| 14 | Configured but unpublished local | Only "Hide server"; localStorage fallback | manual |
| 15 | Unconfigured local row | Exactly one action (Remove), no Hide | code review + manual |
| 16 | Mobile after remove | Unchanged; unconfigured local never listed | manual |
| 17 | Web client after remove | Unchanged; reads the directory, not `list()` | manual |
| 18 | Store file missing/corrupt | No crash; default false; Local visible | shape/store tests |
| 19 | Older desktop (downgrade) | `localRemoved` ignored; Local reappears | manual |
| 20 | No new identity | `openbot-team-server-v2.json` unchanged; no host registered | manual diff of userData before/after |
| 21 | Remove in a second window | The other window updates without waiting for an unrelated event | code review (`#emitChanged`) + manual |
| 22 | Restore location | Server rail menu → hidden servers, or the toast's Show action; not Add server | manual |
| 23 | Last remote deleted while `localRemoved=true` | `activeServerId` resets to local; the local row is visible because it is active; the hidden folder has no duplicate Show entry until another server exists; the flag stays | manual + code review |

## 3. Probabilistic suite

Not applicable: no LLM call, prompt, summary, or generated text in this feature. If one is added, split it into a separate artifact with grounding ≥90% and hallucination 0%.

## 4. Release gate

- Baseline + targeted tests, three typechecks, lint, and the manual matrix must pass. i18n is unchanged and is not a gate.
- The MR pipeline must be green; the code MR is reviewed by QA or the tech lead and merged by them, not by the Advisor agent.
- Post-merge check: remove/restore on one real profile, then confirm the local server's agents still load.
