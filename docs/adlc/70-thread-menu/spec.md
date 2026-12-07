# ADLC Spec — Thread menu first open

Companion to `intent.md`. Deterministic work only: no model calls, no prompts, no probabilistic path.

## Definitions (implementation-independent)

- **First open:** the first time the thread menu is opened after the chat becomes interactive, in that chat session. It is not defined by React mount state, because after this change the menu is mounted before any tap.
- **Subsequent open:** any later open of the thread menu in the same chat session.
- **Chat interactive:** operationally, the first frame after the composer's first `onLayout` — the point at which the composer could accept a tap. Measurement starts from that frame, not from screen mount or navigation start.
- The ordinal used for measurement comes from #71 (`thread_menu_opened.opened = "first" | "repeat"`), not from an internal flag.

## Design seam

| Layer | File | Change |
| --- | --- | --- |
| Chat-scoped wrapper (Android) | new `apps/mobile/src/features/chat/components/chat-thread-menu-view.android.tsx` | forwards `premount` and the open/close callbacks to the shared Android component |
| Chat-scoped wrapper (iOS/web) | new `apps/mobile/src/features/chat/components/chat-thread-menu-view.tsx` | plain `@expo/ui` menu, no extra prop, same exported props type |
| Shared Android menu | `apps/mobile/src/shared/components/menu-view.android.tsx` | add optional `premount?: boolean`, default `false` |
| Shared iOS menu | `apps/mobile/src/shared/components/menu-view.tsx` | **unchanged** — verbatim re-export of the third-party component |
| Call site | `apps/mobile/src/features/chat/components/chat-header.tsx` | title pill uses the wrapper; the more button (230) and actions menu (344) keep `MenuView` |

**Platform file parity:** Metro resolves `chat-thread-menu-view` to the `.android.tsx` file on Android; `tsc` resolves the base `.tsx` file (the repo sets no `moduleSuffixes`). Both files must therefore export the same props type, or typecheck passes while the device fails.

## User stories

**US1 — First open responds.** As a phone user, my first tap after the chat becomes interactive opens the menu inside the budget.

```gherkin
Given the chat has been interactive for at least one frame
And the thread menu was mounted ahead of the tap
When I tap the thread title pill
Then the menu is visible without a second tap
And no mount work happens on the tap path
```

**US2 — Later opens stay fast.** As a phone user, every later open meets an absolute budget.

```gherkin
Given the menu has opened and closed at least once in this chat
When I tap the title pill again
Then the menu is visible within p95 50 ms
```

**US3 — Many threads.** As a phone user with 20+ open threads, the menu still opens inside the budget and every row is present.

```gherkin
Given the agent has 20 or more open threads
When I tap the title pill
Then every thread appears with its title and unread marker
And the open time still meets the first-open budget
```

**US4 — Nothing visible changes.** As the owner I get the same menu.

```gherkin
Given the menu opens
Then rows, order, icons, dividers, and accessibility labels match the current build
And placement still flips above or below the pill
And the menu is never wider or higher than the screen allows
```

## Acceptance criteria

| Metric | Target |
| --- | --- |
| First open, tap to visible | p95 < 100 ms |
| Subsequent open, tap to visible | p95 < 50 ms (absolute) |
| Gap between first and subsequent | ≤ 30 ms (reported in addition, never instead) |
| 20+ threads | first-open budget still met; every row present |
| Chat open, p95 | ≤ baseline p95 + max(16 ms, 5 %) |
| Memory after 50 open/close cycles | no growth beyond one mounted menu |
| Long-list screen memory (task list, 50 rows) | no run above baseline + 5 MB over three runs (proposed; confirmed against the first baseline runs) |
| Menu appearance | identical rows, order, icons, dividers |
| Closed pre-mounted menu | no portal children while closed (M5), and the closed dump matches the `premount`-off baseline apart from timestamps, view ids, and empty containers; without a baseline, no title of a thread other than the active one and no menu-only label (procedure: `eval_harness.md` §3, M4 and M5) |

## Behaviour rules that must hold

- **No measurement on the tap path.** If no measurement is available, the menu opens with the default placement (below, clamped height) and corrects itself when layout data arrives. There is no tap-time `measureInWindow` fallback.
- **Invalidation.** Placement lives in a store: `measure(inputs)` records a placement with the inputs it was computed from, `resolve(currentInputs)` refuses a stored value whose inputs changed and records the invalidation reason, and `invalidate(reason)` clears it. Inputs are window height, safe-area insets, and the anchor's layout rectangle. A rotation or split-layout change between mount and open must produce the same result as a fresh measurement, never a stale one.
- **Frozen rows.** The action list is snapshotted when the menu opens and rendered unchanged until it closes. A refetch, a server going offline, or a read-state update must not rewrite or reorder rows under the user's finger.
- **Double tap.** A second `show()` while the menu is already open is ignored; it does not measure or open twice.

## Deterministic / probabilistic boundary
Everything here is deterministic. Thresholds are fixed above and in #70. No LLM, no prompt, no fallback circuit.

## Out of scope (moved out of this plan after review)
Hardware-back behaviour, reduced motion, and closed-state accessibility are **not** changed here; they are tracked as #76 unless the closed-state check above fails, in which case the design is rejected rather than patched.

## Assumptions to verify at implementation time
- `menu-view.android.tsx` still owns the Android menu path and still exposes `mounted`/`pendingOpen`.
- `chat-header.tsx` still wraps the identity block in `MenuView`.
- A stored placement computed at layout time is accepted by `heroui-native`'s `Menu.Content` when it opens later.
