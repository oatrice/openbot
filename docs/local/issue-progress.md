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
| #4 | Close all side-panel tabs | `feat/issue-4-close-all-tabs` | `f1e67df06` | Local feature committed, device E2E passes; empty-column follow-up fixed |
| #5 | Mark thread as unread | `feat/issue-5-thread-unread` | `048ebc5c3` | Local feature committed, device E2E passes |
| #6 | Changed-files summary under the last agent reply | `feat/issue-6-file-summary` | `5931fddef` | Local feature committed, tests pass |
| #7 | Open chat links in the in-app browser by default | `feat/issue-7-browser-default` | `4f5f06a01` | Local feature committed, tests pass |
| #8 | Cmd+F chat search focus | `fix/issue-8-chat-search-focus` | `ec5eb2249` | Local fix committed, tests pass |
| #9 | Search box in the file preview panel | `feat/issue-9-preview-search-v2` | `6adfd5177` | Local feature committed, tests pass |
| #10 | Show and copy a file path from the preview menu | `feat/issue-10-preview-path-v2` | `d1d3aeac0` | Local feature committed, tests pass |

All branches start from `main` at `946ff98ba` and are not pushed. Each has a `changelog.d` entry.
`demo/board-advisor` merges #4–#7 for review and carries the Storybook demo stories.

## Device E2E

A dev app run on 2026-12-02 checked #4–#7 in the real Electron window, not Storybook. Start the
worktree dev app, then run `.openbot-build/board-advisor-e2e.ts` with `--allow-mutations` from the
demo worktree. It reloads the renderer first so a stale HMR module cannot pass. 13 checks pass: a
chat link opens the OpenBot browser, the link menu offers the default browser, Close all tabs closes
the browser pages and panes, a thread with no agent reply cannot be marked unread, marking and
reopening a thread clears the dot, and a real agent turn produces the changed-files card. The script
is git-ignored.

A second device run on the same day checked the empty-column follow-up on `demo/board-advisor` at
`55fe4c662`: with Browser, Files, and Threads tabs open and Threads selected, Close all tabs leaves
the launcher with zero pane tabs and no "No threads yet" column. The short demo video is
`.openbot-build/video-fix/close-all-fix.mp4` in the demo worktree (git-ignored).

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

## Issue notes

- **#4:** Close all is on the main group only. It closes panes, file previews, and browser page tabs,
  and keeps side-thread tabs because their tab menu already has Close other tabs. Split groups keep
  Close panel group. The tab context menu also has Close other tabs. The action must clear panes and
  files in one state update and close browser pages through an explicit callback: the page list is
  empty while another pane is selected, and closing the selected pane first shows a remaining pane
  as its replacement. Clearing the tabs must also leave the right panel mode, or the Threads, Files,
  or file-preview column stays open and empty; `sidePanelModeAfterCloseAll` returns the panel to its
  launcher, keeps an open side thread, and does not open a panel that is closed. The sidebar preview
  is cleared only when it belongs to this agent. Tests: `SidePanelCloseAll.dom.test.tsx`,
  `panels-store.dom.test.ts`.
- **#5:** no second unread store. The action rewinds the existing read cursor to the last incoming
  agent message. The local path uses the additive `agent:tasks:mark-unread` channel. A joined server
  uses the additive `agent-thread-unreads-v1` capability and `/v1/agent-threads/unread`; older hosts
  hide the action. No separate backend server is needed. One auto-read call is held after marking the
  open thread; opening that thread again releases the hold and clears the stored read mark so the same
  message is read again. A thread whose messages are not loaded is read first; without an agent reply
  the action stays read and the app says there is nothing to mark. Tests:
  `conversation-read-migration.test.ts`, `ThreadTabsMarkUnread.dom.test.tsx`, `agent-tasks-unread.test.tsx`.
- **#6:** `TurnFileChanges` collects `file_change` items per turn. Codex supplies `changes[]`; the
  Claude and ACP clients now attach a `fileChanges` array to the tool item because the completed item
  did not keep the path. Merge one row per path, keep the last kind, sum known counts, skip failed,
  declined, interrupted, and incomplete calls. The optional message field is additive in
  `message_json`. Tests: `file-changes.test.ts`, `FileChangesCard.dom.test.tsx`.
- **#7:** the default target is OpenBot. The setting still overrides it. Remote hosts, a disabled
  browser, and non-web links open externally with a warning; a failed in-app open offers the default
  browser instead of switching silently. A right-click on a link has Open in default browser. Tests:
  `MessageLinkExternal.dom.test.tsx`.
