### Added

- A `/tmp/opencode` retention script that keeps the disk below a target percent. It protects
  database files, `wt-*` worktrees, `npm-global`, virtual environments, git checkouts, entries with an
  open file descriptor, active folders, and recent entries (`scripts/opencode-tmp-retention.ts`).
- A host resource check for available memory, swap, load average, and disk use, with warning and
  critical thresholds (`scripts/host-resource-check.ts`).
- A runbook with the install, the verification, and the rollback
  (`docs/runbooks/host-resource-guard.md`).

### Fixed

- The automatic turn limit now follows available memory, not only total memory. It reserves 1 GiB
  for each running turn, so fewer agent turns start when the host is under pressure
  (`src/main/server-memory.ts`).
