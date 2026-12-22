# Spec: UI easy wins

## #229 - center the thread scroll endpoints
- Given a side thread with content above and below
- When the scroll endpoint pair is shown
- Then the pair is horizontally centered in the thread panel, while the main chat rail keeps its
  current placement.
- Implementation: thread-scoped CSS on `.agent-thread-scroll .chat-scroll-endpoints`.
- Check: CSS assertion in `src/renderer/src/features/conversation/fork-chat-styles.dom.test.ts`.

## #128 - About item with the running version
- Given the macOS application menu or the menu-bar tray menu
- When the user clicks About OpenBot
- Then a native dialog shows the app name and `app.getVersion()`, matching Settings.
- Implementation: `showAboutDialog` in `src/main/main-window.ts`; menu item in
  `configureApplicationMenu`; tray item through `MacMenuBar.about`.
- Check: manual click in both menus; i18n check for the new keys.

## #202 - sticky date on non-conversation tabs
- Given a long chat showing the sticky day label
- When the user opens Dashboard, Workflows, Settings or Tasks
- Then the overlay is hidden or removed, and it returns in the right place when the chat is active.
- Current evidence (2026-12-20, main `b6869cea5c`): `.chat-sticky-day` stays mounted on every page
  with the same rect and `visibility: visible`, although it is not painted above those pages in
  that build. The acceptance test still fails, so the issue is not fixed.
- Blocker: the active view is workspace state, not a DOM attribute the timeline can read today.
  A correct fix needs the active-view signal threaded down (or the views actually unmounted), plus a
  test. A CSS-only guess risks the #188 stacking fix.

## #162 - clickable skill badge
- Given a chat message with a skill badge for an installed skill
- When the user clicks it (or presses Enter/Space)
- Then the agent's Skills modal opens with that skill selected.
- Unknown or uninstalled skills stay plain text.

## #96 - reorder servers in the Server menu
- Given the Server menu layout on desktop/web
- When the user drags a joined server row, or uses Move up/down or Alt+Arrow
- Then the order persists across restart/reload and `Ctrl/Cmd+1..9` follows it.
- The built-in Local server stays first.

## #155 - drag-reorder backup models
- Given the Backup models list in agent settings
- When the user drags a row to a new position
- Then the numbered order updates and persists, and the existing up/down/remove buttons still work.
- Keyboard users can still reorder without a drag.
