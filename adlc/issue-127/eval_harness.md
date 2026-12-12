# Eval (#127)
- bunx vitest run <awaiting-replies tests> <conversation thread tests> → report counts (include merge truth-table cases incl. clear-on-end)
- bun run typecheck:renderer; bun run typecheck:contracts; bun run typecheck:node → exit codes
- bunx biome check --max-diagnostics=none <changed files> → clean
- Live (hard metric): 3 rounds on mr77 test server via web client, enqueue (DB timestamp) to block DOM (MutationObserver) MUST be <= 1.0 s in every round; also verify block clears promptly after recipient ends (no ghost row)
- Not measured by unit tests: hosted shell dispatch timing (outside this repo); live measure covers end-to-end
