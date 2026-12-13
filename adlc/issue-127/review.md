# ADLC Review (#127) — author self-review + AiPASS external review

- Target worktree: `.worktrees/fix-127-waiting-box-promptness`, branch `fix/127-waiting-box-promptness` @ 36c11fc6 + ADLC docs
- Reviewers: local agent self-review against code; AiPASS (Gemini 4 Neon) 2-round review via aipass-gateway (exchange folder 20261213-openbot-issue127, verify PASS + manual cross-check)
- Verdict: APPROVED-WITH-CHANGES (docs updated per review catches below; implementation not started)

## Catches applied to docs after review
- Merge semantics were ambiguous ("snapshot authoritative when present"): spec.md now carries the per-key truth table (undefined / [] stale / [] fresh / snapshot-newer / exchange-ended precedence proposal).
- Acceptance metric was mixed-baseline (~1 s vs recipient-start and enqueue): eval_harness.md now hard-metrics enqueue-to-DOM <= 1.0 s every round + clear-on-end (no ghost row).
- Renderer typecheck command was ambiguous: eval_harness.md now names `typecheck:renderer` exactly.
- Unproven assumption flagged: side-thread outgoing exchanges applying faster than 5.15 s is inferred from main-thread R1 only; U4 live measure must prove it. If derivation path is also delayed, fallback is the hosted-shell dispatch investigation (#127 transport segment).

## Baseline evidence
- bun install --frozen-lockfile in worktree: 1578 packages OK.
- Baseline targeted tests on clean 36c11fc6: route-agent-tasks.test.ts + agent-tasks-v1.test.ts = 9 passed.
- No awaiting-replies unit test file exists yet (U1 adds it red-first).

## Residual risks
- Ghost row when fresh snapshot is [] but exchange not yet ended (truth-table gap row).
- Precedence when exchange ended but stale snapshot still carries the key (owner-confirm in spec).
- Hosted web shell dispatch queue is outside this repo; renderer derivation bypasses it only if conversation events apply promptly in side threads (to be proven in U4).
