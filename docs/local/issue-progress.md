# Local issue progress

This file tracks the local fork work for the GitLab issues in `oatricedev/openbot`. The upstream
repository is `nightly-labs/openbot`. Update this file after each issue so a new session can resume
without reading the chat history.

## Status

| Issue | Title | Branch | Head | State |
| --- | --- | --- | --- | --- |
| #1 | Clicking local file links does not open a preview | `fix/issue-1-file-preview-v2` | `2557803a5` | Local fix committed, tests pass |
| #2 | Close all provider update notification bubbles | `feat/issue-2-close-all-v2` | `7c0fd4677` | Local feature committed, tests pass |
| #3 | Scroll-to-top and scroll-to-bottom controls | `feat/issue-3-scroll-v2` | `56c6d9046` | Local feature committed, tests pass |
| #4 | Close all side-panel tabs | not started | - | Open |
| #5 | Mark thread as unread | not started | - | Open |
| #6 | Changed-files summary under the last agent reply | not started | - | Open |
| #7 | Open chat links in the in-app browser by default | not started | - | Open |
| #8 | Cmd+F chat search focus | `fix/issue-8-chat-search-focus` | `ec5eb2249` | Local fix committed, tests pass |
| #9 | Search box in the file preview panel | `feat/issue-9-preview-search-v2` | `6adfd5177` | Local feature committed, tests pass |
| #10 | Show and copy a file path from the preview menu | `feat/issue-10-preview-path-v2` | `d1d3aeac0` | Local feature committed, tests pass |

All branches start from `main` at `1016c33b9` and are not pushed. Each has a `changelog.d` entry.

## Decisions

- **#1 access boundary:** do not add an `allowOutside` bypass to the preview IPC. The renderer keeps
  the existing workspace and added-folder check. When the backend reports
  `error.backend.workspaceFileOutside`, the composer error bar names the file and says to add its
  folder in Agent Settings → Folders. Implementation: `src/renderer/src/features/conversation/file-preview-error.ts`.
- **#3 completed replies only:** the thread unread badge counts a reply when it completes, not when
  its streaming row appears. `tallyNewMessages` anchors at the last countable row, so a later body
  update does not add a second count. The tally stops at the same 80/120 px band as the controls.
- **#8 port the upstream patch:** the fix comes from upstream PR #21137. It flushes the open state
  and focuses the input in the same key press. It cancels a pending return-focus frame on reopen.
- **#9 text and code only:** the find bar is offered when the preview shows source text. Images, PDFs,
  audio, video, and rendered Markdown do not show it. Folder previews reuse it to filter entries.
- **#10 header menu:** the path menu is on the preview header and on each folder entry. It does not
  replace the normal text context menu inside the preview body.

## Resume

1. Read the issue in GitLab: `glab issue view <id> -R oatricedev/openbot`.
2. Use the branch above. The worktree paths are under `.worktrees/` and match the branch name.
3. Run the focused tests named in the branch changelog or `bun run test:related -- <source file>`.
4. Keep the checklist in `TASKS.md` at the worktree root. It is git-ignored.
5. Add or update the `changelog.d` entry before the commit.
6. Run `bun run i18n:check` after adding a text key. Translate every locale; `zh-Hant` is generated
   from `zh` with `bun run i18n:check --fix`.

## Old worktrees

The original worktrees with uncommitted work are kept as a backup and are not changed:

- `.worktrees/fix/issue-1-file-preview` — 3 commits with the `allowOutside` approach that this
  branch replaced.
- `.worktrees/feat-issue-2-close-all-provider-updates` — the source of the #2 port.
- `.worktrees/feat/issue-18413-scroll-nav` — the source of the #3 port.
- `.worktrees/feat/issue-19321-chat-search-focus` — the source of the #8 rework.
- `.worktrees/feat/issue-19322-preview-search` — the source of the #9 port.
- `.worktrees/feat/issue-19323-preview-path-menu` — the source of the #10 port.

Delete them only after the new branches are reviewed and merged.

## Remaining notes

- **#4:** the side panel keeps panes, file tabs, side-thread tabs, and browser page tabs in one
  strip. Decide whether Close all closes side-thread tabs and page tabs, or only panes and file
  previews. The issue says every closable tab in the active group. Split groups only show panes.
- **#5:** use the existing read cursor. Do not add a second unread store. Suppress the auto-read
  effect once for the thread that was just marked.
- **#6:** aggregate `file_change` items per turn in `TurnLifecycle`. The data already exists per
  item; no provider change is needed.
- **#7:** change the default in `packages/contracts/src/ipc-external-links.ts` and keep the setting
  override. Cover remote hosts and `browserEnabled === false` fallbacks with a visible reason.
