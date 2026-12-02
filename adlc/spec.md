# ADLC Stage 2 — Specification

## Boundary — Deterministic SDLC vs Probabilistic ADLC

- **Deterministic SDLC**: all behavior described here is ordinary UI logic — scroll position, event handlers, counters, visibility rules. No LLM call is on the hot path.
- **Probabilistic ADLC**: not applicable. There is no model call, summary, or prompt template in scope. If a future proposal adds AI-generated labels, that part must be split into a separate probabilistic artifact.

## 1. User Stories & Acceptance Criteria

### US1 — Return to the latest message

```gherkin
Given a conversation with messages below the viewport
When the reader activates "Go to latest"
Then the view scrolls via setStickToLatest(true) + scrollToLatestMessage
And clearNewMessages() clears the counter
And the reader's previous position is not restored automatically
And on the main conversation and direct (web) surface focus moves to the composer, as before
And on the thread surface focus stays on the endpoint control (no composer focus call)
```

**Focus is per surface, not uniform:** `ConversationTimeline` bumps `setComposerFocusRequest` after `jumpToLatestMessage`, and `DirectConversation` calls `focusComposer()`; `AgentThreadView` does neither.

### US2 — Move toward older history

```gherkin
Given a conversation with unloaded older pages, including a one-section conversation
When the reader activates "Go to oldest loaded"
Then the endpoint is visible even when sections.length < MIN_SECTIONS
And the view calls leaveLatest() then onLoadOlder()
And a further activation loads another page without duplicating rows
```

### US3 — Stay put while new replies arrive

```gherkin
Given the reader has moved more than 120 px away from the bottom
When an agent reply row is appended
Then the view does not jump to the bottom
And the indicator count increases by one for that row
And later streaming updates to that same row add nothing
And thinking, plan, subagent, memory and user-authored rows never increment it
Given the reader is inside 80 px of the bottom, even before follow resumes
Then the indicator clears and the tally re-anchors
And scrolling back up again does not reveal a stale count
```

### US4 — Flag off

```gherkin
Given the feature flag is disabled or unreadable
When the chat renders
Then only the existing topic rail and floating button are shown
And behavior matches the previous version exactly
```

### US5 — Mobile gate

```gherkin
Given no verified mobile countable predicate and mobile design ticket
Then mobile implementation and rollout remain gated
And the public issue makes no cross-surface parity claim
```

### US6 — Thread surfaces get the same endpoints

```gherkin
Given a full thread or side thread rendered by AgentThreadView with the flag on
When the thread content is taller than the viewport
Then both endpoints render, even when the thread has no newerMessages pagination
And the bottom endpoint scrolls to the newest message, loading newer pages first when they exist
And the top endpoint leaves the follow-latest position, loads older history, and keeps the
    requested top position instead of restoring the pre-load anchor
And the thread own atEnd follow logic is preserved while the reader stays at the bottom
And the floating ScrollToLatestButton is not shown alongside the endpoints
And the thread count uses the same append-time rule and the same 80/120 band as the main surface
```

## 2. System Architecture

- `scroll-navigation.ts` (pure helpers): `SCROLL_NAVIGATION_FLAG_KEY`, `readScrollNavigationFlag`, `nextAtLatest` (80/120), `scrollEndpointsAvailable`, `showsFloatingScrollButton`, `badgeCountLabel`, `NEAR_ENTER_PX`, `NEAR_EXIT_PX`, `NEW_MESSAGE_BADGE_CAP`.
- `new-message-tally.ts` (pure helpers): `anchorNewMessages`, `tallyNewMessages(previous, rows, following)`, `countableTimelineMessage`, `silentAgentAnswer`. One predicate serves both surfaces, so a reply is counted once when its row is appended.
- `ScrollEndpoints.tsx`: presentational top/bottom buttons plus badge; takes `enabled`, `lastScroll`, `atLatest`, `newMessageCount`, `onJumpToLatest`, `onJumpToOldest`.
- `ChatScrollRail.tsx` (main surface): mounts `ScrollEndpoints`, keeps topic sections, owns the jump wiring through the scroll store.
- `AgentThreadView.tsx` (thread surface): own scroll owner and `atEnd` follow logic; mounts `ScrollEndpoints`; keeps an in-memory tally anchored to the newest row; re-anchors when inside the 80 px band; clears the pre-load anchor when the reader jumps to the top.
- `MessageNavigation.tsx`: unchanged legacy `ScrollToLatestButton` and `scrollToLatestMessage` / `preferredMessageScrollBehavior`.
- Flags live in `localStorage`; no store, IPC, or server state participates.

## 3. Data Schema or API Contracts

No API, IPC, database, or persisted-profile change.

- Flag: `localStorage["openbot:chat-scroll-navigation"]`, only the exact value `"on"` enables it; missing, different, or unreadable means off.
- In-memory only: `NewMessageTally { count, anchorId }`, `lastScroll`, `atLatest`, `following`. Nothing is persisted.
- Additive i18n keys in `packages/i18n/src/messages/en/chat.ts` (`chat.newMessages.jump`, `chat.scrollRail.goLatest`, `chat.scrollRail.goOldest`); other locales fall back to English through `PartialTranslation`.
- Additive package export for `ScrollEndpoints` in `packages/ui/package.json`.

## Interaction contract (architect rulings)

- Top/bottom endpoints render whenever `lastScroll > 0`, independent of `sections.length` and `MIN_SECTIONS = 2`: `ChatScrollRail` renders `ScrollEndpoints` outside its `rail.shown` gate, so no synthetic section is needed.
- Hysteresis: enter the near-bottom zone at 80 px, show the indicator only after 120 px from the bottom; clear at 80 px. The tally stops accumulating as soon as the reader is inside the 80 px band, even while the 48 px follow threshold has not been crossed yet. `updateScrollFade` uses the shared `NEAR_ENTER_PX` constant.
- Jump ownership: main surface top endpoint → `leaveLatest()` + `onLoadOlder()`; main surface bottom endpoint → `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()`. No raw `scrollTo` for the bottom action. Thread surface owns its own equivalents (`atEnd`/`following`, `loadOlder`, `loadLatest`, `scrollToLatestMessage`).
- Discontinuous history: reuse `onLoadOlder` for top and `onLoadLatest` + `scrollToLatestMessage` for bottom; add no third load path.
- Mutual exclusivity: while the flag is on, the new badge replaces `ScrollToLatestButton` on continuous history. On the main surface the floating button stays available for discontinuous history because it is the only load-latest path there; the thread hides it because its bottom endpoint covers that case.
- Counter trigger: one count per agent reply row appended while the reader is away from the bottom; streaming updates of an existing row never add another. Thinking, plan, subagent, memory, silent-answer and user rows are excluded on both surfaces.
- Badge cap: `99+` applies to the new badge; the accessible label keeps the full count. The legacy `ScrollToLatestButton`, which is only reachable with the flag off, keeps its existing full-count label unchanged (`N-1` behavior).
- Reduced motion: instant jump; `prefers-reduced-motion` resolves the scroll behavior to `auto`.
- Accessibility: keyboard reachable, labelled for screen readers, no focus trap, 44 by 44 px touch targets; focus is per surface — composer on the main and direct surfaces (existing calls), unchanged control focus on the thread.
- Surfaces: desktop and web share the SolidJS component; mobile is a separate React Native implementation behind its own flag and is gated by a prerequisite mobile design ticket.

## Fail-safe defaults

- Flag missing or provider unreachable: disabled path (previous behavior).
- Indicator state is in-memory only; never persisted.
- If load-older fails, keep the current window and show no false "all history loaded" claim.

## In scope

- Main conversation surface: endpoints and badge mounted through `ChatScrollRail`, independent of `MIN_SECTIONS`.
- Thread surfaces: `AgentThreadView` (full thread and side thread) mounts the shared `ScrollEndpoints` under the same flag, with an in-memory unread-reply tally and the same 80/120 hysteresis. It keeps its own scroll owner and `atEnd` follow logic; `ChatScrollRail` stays on the main conversation only.

## Out of scope

- Fixing #17512 (root cause is the `ResizeObserver` glide in `conversation-scope.ts`, a protected file). This feature adds a regression test only.
- Mobile implementation in this issue; it needs its own design ticket, flag, tests, and rollout gate.
- API, database, IPC, persisted-profile, or provider-CLI changes.
- Replacing the legacy floating button label with a `99+` variant; that control is unchanged while the flag is off.

## Checkpoint

- [ ] **Stage 2 spec reviewed**
