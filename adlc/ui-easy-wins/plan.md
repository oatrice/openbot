# Plan: UI easy wins

## Environment
- Worktree: `.worktrees/ui-easy-wins` on `feat/ui-easy-wins` from `main` (`64311df231`).
- Dependencies installed in the worktree with `bun install --ignore-scripts` so package links point
  at the worktree, not the main checkout.
- Test runner: `vitest run` (`test:desktop`). Node typecheck: `bun run typecheck:node`.
  i18n gate: `bun run i18n:check`.

## Phase 1 - A (done)
- [x] Red: add the thread-centering assertion to `fork-chat-styles.dom.test.ts`; it fails.
- [x] Green: add `.agent-thread-scroll .chat-scroll-endpoints { justify-content: center; }`.
- [x] #128: add `menu.about` / `menu.aboutVersion`, `showAboutDialog`, the app-menu item and the
  tray item, and translate the two keys in all 16 non-English locales.
- [x] Verify: targeted vitest 5/5, `typecheck:node` clean, `typecheck:i18n` clean, i18n check has no
  new missing translations.

## Phase 2 - B (done)
- [x] #202: guard `updateStickyDay()` on `props.workspaceCovered` (the existing active-view signal
  from `windowPage.conversationCovered()`), so the sticky day label and frame clear whenever
  Dashboard, Workflows, Settings, Tasks or the marketplace covers the conversation, and come back
  on return. DOM/source test added next to `StickyDayOverlay.dom.test.tsx`.
- [x] #162: added `onSelectSkill` to `RichMessageText`, `MessageBody`, `ChatMessageRow` and the
  markdown content props, wired in `ConversationTimeline` to `changeMarkerActions.onOpenSkill`,
  so a skill badge opens the agent's Skills modal on that skill. Test covers click, no handler,
  and an uninstalled skill.

## Phase 3 - C (done)
- [x] #96: `ServerMenu` now takes `onReorder`, keeps the local server first, and reorders joined
  servers by dragging a grip, by Move up / Move down in the row menu, or with Alt+ArrowUp /
  Alt+ArrowDown. It reuses `server-actions.reorder()` on desktop and `reorderShownServers` on web.
- [x] #155: `BackupModelsPage` rows drag with a pointer (mouse and touch) through the shared
  `createSortableList`, show the live position, and save through the existing `save()`. Up / down /
  remove buttons and Alt+Arrow keys stay. Escape cancels without saving.

## Gates
- Each phase: targeted vitest, then `typecheck:node` for main-process changes.
- Commit per issue in the worktree; push only when the owner asks.
- ADLC doc review (`adlc-doc-reviewer`) before treating the plan as approved for B/C.
