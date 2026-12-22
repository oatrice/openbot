# Intent: UI easy wins

## Problem
Six small UI complaints are open in `oatricedev/openbot`. Each one is visible to the owner but sits
below the release/sync work that other agents are doing. They are cheap to fix and cheap to verify,
so they are a good batch to clear while the big work is in flight.

## Users
- The owner, who sees the desktop app every day and filed most of these.
- Any reviewer who must accept the work without running the whole app.

## Success criteria
- Each issue's own acceptance criteria are met, with a check that can run again.
- Reviewer can verify each fix by eye in under a minute.
- No regression to the surfaces named in each issue (main chat, thread stacking, existing reorder
  buttons, update/quit menu behavior).

## Constraints
- Work happens in `.worktrees/ui-easy-wins`, never on `main`.
- Desktop/web only, except where an issue explicitly targets Android.
- Reuse existing storage and IPC; no schema or contract change.
- Do not touch files owned by the active sync/release work.

## MUST NOT TOUCH
- Sync/release branches and their files (#227 / MR !170).
- `.adlc/verify.json` and the done-check CI wiring (#234, #235).
- Mobile build pipeline files (#175, #177).
