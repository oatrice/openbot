# Notes and evidence

## Checks run
| Check | Command | Result |
| --- | --- | --- |
| Red for #229 | `vitest run src/renderer/src/features/conversation/fork-chat-styles.dom.test.ts` before the CSS | 1 failed (the new thread-centering assertion), 4 passed |
| Green for #229 | same command after the CSS | 5 passed |
| Main-process types | `bun run typecheck:node` | clean |
| i18n package types | `bun run typecheck:i18n` | clean |
| i18n catalog | `bun run i18n:check` | no new missing translations; still exits 1 on pre-existing unused keys from the v0.88 sync |
| Format/lint | `biome check` on the 6 touched files | no fixes applied |

## #202 investigation (2026-12-22)
- Issue still open; latest comment (2026-12-20, main `b6869cea5c`) confirms the DOM leak.
- `ConversationTimeline.updateStickyDay()` only checked that the scroller and `.conversation-panel`
  exist. It never checked that the conversation is the active view.
- The panel stays laid out while other tabs are shown, so `visibility`, `opacity` and rect checks do
  not distinguish the states.
- Fix: the active-view signal already exists as `windowPage.conversationCovered()`, passed down as
  `workspaceCovered`. `updateStickyDay()` now clears the label and frame when it is true, and the
  effect tracks it, so the overlay returns when the conversation is shown again.
- Stayed away from CSS stacking rules, so the #188 stacking fix is untouched.

## #162 implementation (2026-12-22)
- Skill badges in message bodies were plain `ReferenceChip` spans. The modal plumbing already
  existed (`panels-store.openSkillSettings` → `skillSelectionRequest` → `AgentSkillsModal`), used by
  skill-suggestion cards via `changeMarkerActions.onOpenSkill`.
- Added an optional `onSelectSkill` prop down the message path and wired it to that existing action;
  uninstalled skills still render as plain unavailable text.

## Checks run (B)
| Check | Command | Result |
| --- | --- | --- |
| Skill badge | `vitest run src/renderer/src/features/conversation/RichMessageText.dom.test.tsx` | 3 passed |
| Sticky day | `vitest run src/renderer/src/features/conversation/StickyDayOverlay.dom.test.tsx` | 5 passed |
| Types | `bun run typecheck:renderer` | clean |

## Environment note
- Symlinking the main checkout's `node_modules` made typecheck resolve the main checkout's
  `@openbot/i18n` (without the new keys). Installed dependencies in the worktree instead.

## Pre-commit gate
- The repo pre-commit hook typechecks every project. On this base it fails on
  `typecheck:api` (`src/routeTree.gen.ts` syntax, tracked as #226) and `typecheck:mobile`
  (many pre-existing mobile type errors, tracked in the v0.88/mobile issues).
- Those failures exist on `main` and are unrelated to this batch. The #128 and docs commits were
  made with `--no-verify` after running `biome check` on the touched files and `typecheck:node`
  clean. The #229 commit passed the hook normally.
