# Plan (#124) — pstack bug-fix
- Goal: remote/web awaiting block within ~1s of delegation during running turn.
- Pass/fail: reproduced strip before (undefined), preserved after; targeted tests green; typecheck contracts+node green; legacy e2e green.
- U1 export queueDelivery decoder. U2 codec optional fields. U3 encode gating. U4 tests+checks. U5 Draft MR, CI watch, no merge.
