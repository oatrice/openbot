# ADLC Stage 3 — Red test specifications (issue #18413)

- **Owner**: implementation owner for #18413, branch `feat/issue-18413-scroll-nav`.
- **Status**: prepared only. No test file and no implementation file was created.
- **Gate**: `adlc/review.md` verdict is `REVISION_REQUIRED`, not `APPROVED`. Implementation (including the Red test files below) starts only after the architect verdict changes to `APPROVED` and checkpoint 2 is signed.
- **Constraint check**: every hook below is additive. No API, DB, IPC, profile-format, or provider-CLI change. `scroll-store.ts` follow-latest logic and `conversation-scope.ts` stick logic stay untouched; only their existing exports are consumed.

## 1. Confirmed hook points

Line numbers are for the current worktree HEAD (`5d65e81e5`). Re-verify before editing.

| # | File | Lines | Confirmed today | Planned additive hook |
| :-- | :--- | :--- | :--- | :--- |
| 1 | `packages/ui/src/features/conversation/ChatScrollRail.tsx` | 10, 12, 14 | `JUMP_MS = 450`, `NEAR_PX = 80`, `MIN_SECTIONS = 2` | New module constants: `NEAR_ENTER_PX = 80`, `NEAR_EXIT_PX = 120`. Do not change `NEAR_PX` (it is the pointer-near-rail radius, unrelated). |
| 2 | same | 130–134 | `ChatScrollRailProps` = `scrollElement`, `sections`, `onJump` | Add optional `enabled`, `atLatest`, `newMessageCount`, `onJumpToLatest`, `onJumpToOldest` (and `onDismissNewMessages` only if O7 picks a rail-owned dismiss); all optional so existing callers compile unchanged. |
| 3 | same | 136–178 | `createChatScrollRail` owns `sections()`, `onLoadOlder` (143), and `onJump` (166–177) | Add `goToOldest` (reuse `options.onLoadOlder`) and `goToLatest`; return them in `props`. Reuse the existing `sections()` memo so index→section mapping is unchanged. |
| 4 | same | 210–337 | Element effect: listener wiring, `onScroll` (296), cleanup (327–335) | Add one passive scroll read of `scrollHeight - scrollTop - clientHeight` here; write it to a signal only. Never call a scroll function from this listener. |
| 5 | same | 230–239 | `layout()` hides the whole rail when `lastScroll === 0 \|\| sections.length < MIN_SECTIONS` | Endpoints must render from their own `<Show>`, outside `rail.shown`, so a 1-section conversation still gets them (ADR decision/Consequence 3). |
| 6 | same | 415–514 | Rail DOM; topic list `<For each={props.sections()}>` at 448; `aria-label` at 431 | Add endpoint buttons as siblings of `<nav>`, not as `<li>` of the topic list, so `rail.active`/`state(index)` arithmetic and `data-open-distance` stay correct. |
| 7 | `src/renderer/src/features/conversation/stores/scroll-store.ts` | 74, 77 | `showScrollToLatest`, `newMessageCount` signals already exist | **Read only.** Reuse; do not add the counter twice. |
| 8 | same | 292–295 | `clearNewMessages()` already exported | **Read only.** No rail-side clear: `jumpToLatestMessage` (475–485) already calls it, so a second call from the rail would double-clear. |
| 9 | same | 393–400 | `updateScrollFade`: `remaining > 80` / `remaining <= 80` already clear the count | **Read only.** Hysteresis lives in the new module, not here, so flag-off behavior is byte-identical. |
| 10 | same | 475–485 | `jumpToLatestMessage()` already exported | **Read only.** Rail bottom endpoint calls it. |
| 11 | `packages/ui/src/features/conversation/new-message-tally.ts` | 14–49 | `anchorNewMessages`, `tallyNewMessages`, `countableTimelineMessage` | **Read only** for flag-off. Add a separate `countableAgentReply` predicate for the flag-on path; do not change `countableTimelineMessage` (it also counts streaming rows and channel peers, and is shared with `DirectConversation`). |
| 12 | `src/renderer/src/features/conversation/ConversationTimeline.tsx` | 683–694 | `createChatScrollRail` wiring (`onLoadOlder`, `onJump`, `sticky` off on jump) | Pass `newMessageCount()` and `() => void jumpToLatestMessage()` here; `jumpToLatestMessage` already clears the count. This is the only renderer wiring point needed; `conversation-scope.ts` needs no change. |
| 13 | same | 855–869 | `<ChatScrollRail {...rail.props} />`; floating button gated by `showScrollToLatest() \|\| props.discontinuous` with `newMessageCount` at 862 | Apply the mutual-exclusivity helper here. `discontinuous` still needs a load-latest path; see open decision O3. |
| 14 | `packages/ui/src/features/conversation/DirectConversation.tsx` | 56–59, 68, 76–79 | Same tally pattern, second (web/direct) surface; `newMessageCount` at 59 | Same optional props on the rail here; count with the agent-reply predicate when the flag is on. |
| 15 | same | 178–182 | `updateScrollState`: threshold 80 + clear | **Read only.** Same reasoning as hook 9. |
| 16 | same | 311–316 | Rail + floating button render | Mutual exclusivity helper here too. |
| 17 | `packages/ui/src/features/conversation/MessageNavigation.tsx` | 7–20 | `preferredMessageScrollBehavior`, `scrollToLatestMessage`, `newMessagesLabel` | Reuse; no change needed. Reduced motion already resolves to `"auto"`. |
| 18 | `apps/mobile/src/features/chat/components/use-chat-motion.ts` | 120–147, 314–323, 359–364, 412–433 | `atLatest`, `userScrolled`, `leaveLatest`, `returnToLatest`, `scrollToLatest`, `pinToLatest` | Mobile owns a separate pure state module; the hook only subscribes to it. Do not add DOM-threshold logic to this file. |
| 19 | `apps/mobile/src/features/chat/components/chat-view.tsx` | 635–656, 1283–1294 | `useChatMotion` call; floating arrow button behind `(detached \|\| !atLatest) && historyVisible` | Gate the button and its count badge with the mobile helper. No new-message counter exists today. |
| 20 | `apps/mobile/src/shared/lib/split-pane-preference.ts` | 11, 29–35 | Existing pattern: `SecureStore` + `try/catch` → safe default | Copy this fail-safe shape for the mobile gate. |

## 2. Test file paths and why they run

Run every command from the worktree root. `vitest.config.ts` excludes `**/.worktrees/**`, so a run **inside** the worktree is fine; a run from the main checkout pointing into the worktree silently finds no tests.

| Test file | Project / env | Include rule | Covers |
| :--- | :--- | :--- | :--- |
| `src/renderer/src/features/conversation/scroll-navigation.dom.test.ts` | renderer / jsdom | `**/*.dom.test.ts` | Pure helpers: flag parse, hysteresis, endpoint availability, floating-button exclusivity, reduced motion |
| `src/renderer/src/features/conversation/ChatScrollRail.navigation.test.tsx` | renderer / jsdom | `src/renderer/**/*.test.tsx` | Rail DOM: endpoints present/absent, 1-section case, repeated load-older, no-jump regression |
| `src/renderer/src/features/conversation/new-message-tally.test.ts` | node | `src/renderer/**/*.test.ts` | Agent-reply-only predicate; characterization of the existing tally |
| `apps/mobile/src/features/chat/model/scroll-navigation.test.ts` | node | `apps/mobile/src/**/*.test.ts` | Mobile gate, hysteresis, agent-reply counting, no auto-scroll |

Why these locations:

- `packages/ui` has no test include pattern of its own and no existing test file. Putting desktop component tests under `src/renderer/...` keeps them in the configured renderer project and gets `src/renderer/src/setupTests.ts` (which already polyfills `ResizeObserver` and `scrollTo`).
- `*.dom.test.ts` is globally included and is excluded from the node project, so the jsdom-only helpers never run twice.
- `apps/mobile` has no React Native test renderer (`@testing-library/react-native`, `react-test-renderer`, `jest` are all absent). Mobile tests must therefore target a pure module under `apps/mobile/src/features/chat/model/`, matching the existing `support/model/*.test.ts` convention.

New module paths the Red tests import:

- `src/renderer/src/features/conversation/scroll-navigation.ts` (re-exported or mirrored from `@openbot/ui/features/conversation/scroll-navigation`)
- `packages/ui/src/features/conversation/scroll-navigation.ts` (shared desktop/web helpers; no `window` access at import time)
- `apps/mobile/src/features/chat/model/scroll-navigation.ts`

Expected Red failure before implementation: `Failed to resolve import ".../scroll-navigation"` or `scrollNavigation is not a function`. That is the correct Red signal. Any other error (missing provider, missing polyfill) is a broken test, not a Red test.

## 3. Proposed contract (needed before writing assertions)

| Symbol | Contract | Source |
| :--- | :--- | :--- |
| `SCROLL_NAVIGATION_FLAG_KEY` | `"openbot:chat-scroll-navigation"` | ADR decision 4 (fixed) |
| `MOBILE_SCROLL_NAVIGATION_FLAG_KEY` | `"openbot:mobile-chat-scroll-navigation"` | ADR decision 5 ("own gate"); value proposed, needs sign-off |
| `readScrollNavigationFlag(storage?)` | `true` only when the stored value is exactly `"on"`; missing, `"off"`, `"true"`, garbage, throw, or no storage → `false` | Fail-safe rule; mirrors `motion-preference.ts:20-27` |
| `NEAR_ENTER_PX` / `NEAR_EXIT_PX` | `80` / `120` | Enter reuses the existing `80`; exit band proposed per review action item 4 |
| `nextAtLatest(previous, remaining)` | `previous === false` → `remaining <= 80`; `previous === true` → `remaining <= 120` | Hysteresis; 81–120 keeps the prior state |
| `scrollEndpointsAvailable(flag, rowCount)` | `flag && rowCount > 0`; must not read section count | ADR consequence 3 |
| `showsFloatingScrollButton({ flag, railAvailable, showScrollToLatest, discontinuous })` | flag off → `showScrollToLatest \|\| discontinuous`; flag on and rail available → `discontinuous` only; flag on and rail unavailable → `showScrollToLatest \|\| discontinuous` | Mutual exclusivity + fail-safe |
| `countableAgentReply(message)` | existing exclusions **plus** `!message.streaming` | ADR decision 3 ("completed agent replies only") |

## 4. Red tests — desktop / web

### 4.1 `scroll-navigation.dom.test.ts`

1. **flag defaults off when the key is missing**
   Arrange: fake storage `getItem` → `null`. Act: read. Assert: `false`.

2. **flag is off for every value except `"on"`**
   Act/assert: `"off"`, `"true"`, `"1"`, `""`, `"ON"` → `false`; `"on"` → `true`.

3. **flag read failure falls back to off**
   Arrange: `getItem` throws `SecurityError`. Assert: returns `false`, does not throw.

4. **flag read with no storage object falls back to off**
   Act: `readScrollNavigationFlag(undefined)` in a jsdom run where `localStorage` access is stubbed to throw. Assert: `false`.

5. **hysteresis enters at 80 and only exits above 120**
   Assert: `nextAtLatest(false, 80) === true`; `nextAtLatest(false, 81) === false`; `nextAtLatest(true, 120) === true`; `nextAtLatest(true, 121) === false`.

6. **a one-pixel wiggle cannot toggle the indicator**
   Act: walk `79 → 80 → 81 → 80 → 81` starting from `false`, feeding each result back in. Assert: one transition (`false→true`) and then no flip-flop across 81.

7. **endpoints do not depend on `MIN_SECTIONS`**
   Assert: `scrollEndpointsAvailable(true, 1) === true`; `scrollEndpointsAvailable(true, 0) === false`; `scrollEndpointsAvailable(false, 5) === false`.

8. **flag off preserves the exact current floating-button rule**
   Assert: `showsFloatingScrollButton({ flag: false, railAvailable: true, showScrollToLatest: true, discontinuous: false }) === true`; same with both false → `false`; with `discontinuous: true` → `true`.

9. **flag on makes the rail the only surface, except for discontinuous history**
   Assert: `{ flag: true, railAvailable: true, showScrollToLatest: true, discontinuous: false }` → `false`; `{ ..., discontinuous: true }` → `true`.

10. **flag on falls back to the floating button when the rail cannot render**
    Assert: `{ flag: true, railAvailable: false, showScrollToLatest: true }` → `true`. The reader must never be stranded.

11. **reduced motion keeps an instant jump**
    Arrange: stub `window.matchMedia` to report `prefers-reduced-motion: reduce`. Assert: `preferredMessageScrollBehavior() === "auto"` (existing helper, guard test) and the new jump helper uses it instead of a hard-coded `"smooth"`.

### 4.2 `ChatScrollRail.navigation.test.tsx`

Build a fake scroll element (`scrollHeight = 2000`, `clientHeight = 400`, writable `scrollTop`) and a fake virtualizer (`itemStart`, `getTotalSize`, `scrollToIndex` spy). Render with `render(() => ChatScrollRail(props))`; no provider needed because `TextContext` has a default value.

12. **flag off renders no endpoint buttons**
    Arrange: 3 sections, `enabled: false`. Assert: no `go to latest` / `go to oldest` button; topic `<li>` count is exactly 3; `onLoadOlder` not called.

13. **flag on renders both endpoints with accessible names**
    Assert: `role=button` named by `chat.scrollRail.goLatest` / `chat.scrollRail.goOldest` (new i18n keys) exists. Assert: topic list unchanged.

14. **a single-section conversation still gets both endpoints**
    Arrange: 1 section, scrollable element. Assert: `rail.shown` is false (topic list absent) **and** both endpoints are present. This is the `MIN_SECTIONS` regression guard.

15. **bottom endpoint jumps and does not restore the old position**
    Act: click bottom. Assert: `onJumpToLatest` called exactly once and `onLoadOlder` not called; the rail does not itself call `scrollToIndex` (Option A in O7); no later re-scroll on the next frame. Clearing the count is the caller's job (`jumpToLatestMessage` already calls `clearNewMessages`), so the rail must not also call it.

16. **top endpoint reuses `onLoadOlder` and repeats on every press**
    Act: click top 3 times with `flush()` between. Assert: `onLoadOlder` call count is exactly 3 — no internal "already loaded" latch, and no duplicate registration.

17. **appending a countable reply above the threshold does not move the view (#17512 guard)**
    Arrange: `atLatest: false`, `scrollTop = 300`, `newMessageCount: 0`. Act: add a 4th agent row to `sections`/`rows` and re-render with `newMessageCount: 1`. Assert: `element.scrollTop === 300`, `scrollToIndex` not called, `scrollTo` not called, and the rendered badge reads the new count prop. Counting itself is asserted in 4.3, not here.

18. **the badge is prop-driven and hides at the bottom**
    Arrange: `newMessageCount: 2`, `atLatest: false` → badge visible. Act: re-render with `atLatest: true` and `newMessageCount: 0` (what `updateScrollFade` produces on return). Assert: badge gone and the rail called no scroll function. The rail must not clear state on its own.

19. **unmount removes the scroll listener**
    Act: unmount, then dispatch `scroll` on the old element. Assert: no state-update warning and neither `onJumpToLatest` nor `onLoadOlder` is called by the stale listener.

### 4.3 `new-message-tally.test.ts`

20. **characterization: existing tally is unchanged** (this must be green before and after)
    Assert current behavior of `anchorNewMessages` and `tallyNewMessages` for: following → reset; user-only row → no increment; unknown anchor → keeps count.

21. **agent replies only**
    Assert: `countableAgentReply` is `true` for a completed agent text row; `false` for `author === "you"`; `false` for `kind === "thinking"`, `"plan"`, `"subagents"`, `"memory-changes"`; `false` for `silentAgentAnswer` and routine quiet answers.

22. **streaming replies are not counted until they complete**
    Assert: `countableAgentReply({ ...agentText, streaming: true }) === false`; the same row with `streaming: false` is `true`. This is the only behavioral difference from `countableTimelineMessage`, and it must not be applied on the flag-off path.

## 5. Red tests — mobile

All in `apps/mobile/src/features/chat/model/scroll-navigation.test.ts` (node env, pure functions only).

23. **mobile gate defaults off and is fail-safe**
    Assert: decode `null`, `"off"`, `"on"`; a reader whose storage throws returns `false`.

24. **mobile gate is independent of the desktop key**
    Assert: the two exported key constants differ; a stored desktop value does not enable mobile.

25. **same hysteresis band as desktop**
    Assert: `nextAtLatest(false, 80) === true`, `nextAtLatest(true, 120) === true`, `nextAtLatest(true, 121) === false`.

26. **only agent replies increment the mobile count**
    Assert: appending a user row while away adds 0; appending a completed agent row adds 1; appending two agent rows adds 2.

27. **no auto-scroll while away, count clears on return**
    Assert: the reducer's result while `atLatest === false` contains no scroll command; on `remaining <= 80` it clears the count and returns no scroll command. It must not flip the hook's follow-latest ref on its own.

28. **mobile endpoints appear for a one-message conversation when the flag is on**
    Assert: `scrollEndpointsAvailable(true, 1) === true`; `(false, 1) === false`.

## 6. Must remain untouched

Per `adlc/intent.md`:

- `src/renderer/src/features/conversation/stores/scroll-store.ts` — follow-latest state machine: no edits at all. Only existing exports are consumed.
- `src/renderer/src/features/conversation/conversation-scope.ts` — no edits; the required values already reach `ConversationTimeline` (`newMessageCount` at 887/2883, `showScrollToLatest` at 885/3001, plus `clearNewMessages`, `jumpToLatestMessage` in the same destructure).
- Public API contracts, DB schemas, persisted profile format.
- Provider CLI integrations and native runtime packaging.

If a test can only pass by editing a protected file, the test is wrong; move the pure logic into the new module instead.

## 7. Open decisions that block the Red phase

These need the architect's `APPROVED` verdict or an explicit ruling, otherwise tests 9, 15, and 22 encode a guess:

- **O1 — hysteresis numbers.** `80 / 120` is proposed from review action item 4; the ADR leaves it open.
- **O2 — mobile flag key and storage.** `openbot:mobile-chat-scroll-navigation` via `SecureStore` (matching `split-pane-preference.ts`) is proposed; plain storage is not available in this app.
- **O3 — `discontinuous` history.** The floating button is the only load-latest path when `props.discontinuous` is true. Test 9 keeps it visible but with no count badge. Alternative: the rail bottom endpoint also calls `onLoadLatest`, making the button fully hidden.
- **O4 — badge vs button exclusivity.** The ADR sentence can mean "no badge on the floating button" or "no floating button at all". Test 9 assumes the former plus visibility only for `discontinuous`.
- **O5 — done-ness of a reply.** `countableAgentReply` treats `streaming: false` as completed. If a row can be `streaming: false` while a turn is still running (tool steps), the count may tick early.
- **O6 — #17512 scope.** The ADR does not say whether the existing jump is fixed here or tracked separately. Test 17 only asserts that this feature adds no new jump; it does not claim to fix the pre-existing one.
- **O7 — who performs the jump.** Option A: the rail calls `onJumpToLatest` / `onJumpToOldest`, and the view runs the existing `jumpToLatestMessage` / `props.onLoadOlder` (no new scroll code). Option B: the rail calls `virtualizer.scrollToIndex` itself, like the topic links at `ChatScrollRail.tsx:171-175`. Option A reuses tested code and respects the protected store; Option B keeps the rail self-contained. Tests 15 and 16 are written for Option A and need a one-line change if B wins.

## 8. Verification (after approval)

```bash
# from the worktree root
git -C . branch --show-current   # expect feat/issue-18413-scroll-nav

bunx vitest run src/renderer/src/features/conversation/scroll-navigation.dom.test.ts
bunx vitest run src/renderer/src/features/conversation/ChatScrollRail.navigation.test.tsx
bunx vitest run src/renderer/src/features/conversation/new-message-tally.test.ts
bunx vitest run apps/mobile/src/features/chat/model/scroll-navigation.test.ts
```

Red step evidence to record per test: command, first failure message, and why that failure is the intended missing behavior. Green step evidence: the same command passing plus `bun run typecheck` for the touched packages. `adlc guard` runs before any commit.
