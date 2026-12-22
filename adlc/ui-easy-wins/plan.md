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

## Phase 2 - B (next)
- #202: find or add an active-view signal; hide the overlay when inactive; DOM test for inactive and
  active. Do not regress #188 stacking.
- #162: thread `onSelectSkill` like `onSelectAgent`; open `AgentSkillsModal` with `{ skillId }`;
  test click + keyboard + unavailable skill.

## Phase 3 - C (next)
- #96: reuse `server-actions.reorder()` and the rail's drag/move logic in `ServerMenu`.
- #155: add a pointer-based sortable to `BackupModelsPage`, saving through the existing `save()`.

## Gates
- Each phase: targeted vitest, then `typecheck:node` for main-process changes.
- Commit per issue in the worktree; push only when the owner asks.
- ADLC doc review (`adlc-doc-reviewer`) before treating the plan as approved for B/C.
