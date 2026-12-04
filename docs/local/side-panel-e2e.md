# Side panel device E2E (issues #4-#7)

`scripts/side-panel-e2e.ts` checks the side-panel work of issues #4, #5, #6 and #7 in the real
Electron window of a dev app. It replaces the throwaway `.openbot-build/board-advisor-e2e.ts`
from the demo worktree and the 13 checks that ran on 2026-12-02.

## What it checks

| Check | Issue | Assertion |
| --- | --- | --- |
| 7a | #7 | A reply link opens the in-app browser pane and one page tab |
| 7b | #7 | The same click does not call the system browser |
| 7c | #7 | The link menu offers "Open in default browser" and opens the link once |
| 7d | #7 | A second click on the same link reuses the page tab |
| 4a | #4 | Close all tabs is hidden with one closable tab and shown with two |
| 4b | #4 | Close all tabs closes every pane and page tab, shows the launcher, keeps focus |
| 4c | #4 | Close all tabs keeps a side-panel thread tab |
| 4d | #4 | Close all tabs keeps the composer draft |
| 5a | #5 | A thread with no agent reply has the item disabled and cannot be marked unread |
| 5b | #5 | Marking a thread unread shows the dot |
| 5c | #5 | Opening the thread again clears the dot |
| 6a | #6 | A file-editing turn shows one collapsed card with one row per path |
| 6b | #6 | The card expands and collapses with the keyboard |

Before the first check, the script reloads the renderer and waits for the app, so a stale module
cannot pass. Each check writes a screenshot to `.openbot-build/side-panel-e2e/<id>.png` when it
fails, and the run writes `.openbot-build/side-panel-e2e/report.json`. The exit code is 1 when a
check fails, a check blocks, or the renderer reports a page error.

## Prerequisites

1. One dev app runs from this worktree: `bun run dev`. The script reads the dev instance registry
   and refuses a second instance or a browser that the app does not own.
2. `bun install` ran in the worktree.
3. The dev profile has this seed:
   - An agent with a completed reply that contains an `http` or `https` link.
   - At least two side threads in the chat tab strip. One thread has an agent reply. One thread has
     no agent reply.
   - A side thread that is open in the side panel Threads pane (check 4c).
   - An agent that can edit its workspace (the probe turn writes two small files under `e2e/`).
4. The agent is signed in. The check sends a real turn, so it needs a working model.

Pass `--agent=<agent name>` for checks 4d, 6a and 6b. The name is the one in the chat list, for
example `--agent=Chief`. The probe prompt is fixed unless `--prompt=<text>` is given.

## Run

```bash
bun run dev
bun run test:side-panel-e2e --allow-mutations --agent="Chief"
```

The script always needs `--allow-mutations`, because it opens panes, closes tabs, marks a thread
unread and sends one turn. Without the flag it stops before it changes the app.

## Mutations and cleanup

- The probe turn creates `e2e/side-panel-a.txt` and `e2e/side-panel-b.txt` in the agent workspace.
  Delete them after a run if the workspace is shared.
- The run closes side-panel tabs and leaves the panel in the launcher state. Per-tab close and Close
  all do not close the agent's own browser tabs, subagents or drafts, and check 4d confirms the
  draft.
- Mark unread writes the read cursor of one side thread. Open that thread again to clear it.
- The run writes only to `.openbot-build/`, which git ignores. Do not commit the report, a
  screenshot or a video.

## CI

The GitLab jobs use `node:24-bookworm`, which has no display and no Electron runtime. To run this
check in CI, add a job on a runner with a display (a self-hosted Mac runner) or on Linux with
`xvfb-run` plus the Electron libraries, and run `bun run dev` before the script. The job must use
`--allow-mutations` and a seeded dev profile. Until such a runner exists, the check is a manual
device check and the CI job from #13 runs lint, typecheck and the unit tests only.
