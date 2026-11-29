# ADLC Stage 2 — Specification

## Boundary

- **Deterministic SDLC**: all behavior described here is ordinary UI logic — scroll position, event handlers, counters, visibility rules. No LLM call is on the hot path.
- **Probabilistic ADLC**: not applicable. There is no model call, summary, or prompt template in scope. If a future proposal adds AI-generated labels, that part must be split into a separate probabilistic artifact.

## User stories and acceptance criteria

### US1 — Return to the latest message

```gherkin
Given a conversation with messages below the viewport
When the reader activates "Go to latest"
Then the view scrolls via setStickToLatest(true) + scrollToLatestMessage
And clearNewMessages() clears the counter
And the reader's previous position is not restored automatically
And keyboard focus returns to the composer
```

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
When a completed agent reply is appended
Then the view does not jump to the bottom
And the indicator count increases by one
And streaming deltas, thinking rows, and user-authored messages do not increment it
Given the reader returns within 80 px of the bottom
Then the indicator clears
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

## Interaction contract (architect rulings)

- Top/bottom endpoints render whenever `lastScroll > 0`, independent of `sections.length` and `MIN_SECTIONS = 2`; use a synthetic endpoint if the topic list has fewer than two sections.
- Hysteresis: enter the near-bottom zone at 80 px, show the indicator only after 120 px from the bottom; clear at 80 px. `updateScrollFade` must use the same constant.
- Jump ownership: top endpoint → `leaveLatest()` + `onLoadOlder()`; bottom endpoint → `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()`. No raw `scrollTo` for the bottom action.
- Discontinuous history: reuse `onLoadOlder` for top and `onLoadLatest` + `scrollToLatestMessage` for bottom; add no third load path.
- Mutual exclusivity: while the flag is on, the rail badge replaces `ScrollToLatestButton` entirely; when off, the floating button is unchanged.
- Counter trigger: completed agent replies only, never streaming deltas or thinking rows; reuse `tallyNewMessages` semantics on desktop/web.
- Badge cap: display `99+` in both the rail badge and the floating button; the screen-reader label keeps the full count.
- Reduced motion: instant jump; `prefers-reduced-motion` resolves the scroll behavior to `auto`.
- Accessibility: keyboard reachable, labelled for screen readers, no focus trap, 44 by 44 px touch targets.
- Surfaces: desktop and web share the SolidJS component; mobile is a separate React Native implementation behind its own flag and is gated by a prerequisite mobile design ticket.

## Fail-safe defaults

- Flag missing or provider unreachable: disabled path (previous behavior).
- Indicator state is in-memory only; never persisted.
- If load-older fails, keep the current window and show no false "all history loaded" claim.

## Out of scope

- Fixing #17512 (root cause is the `ResizeObserver` glide in `conversation-scope.ts`, a protected file). This feature adds a regression test only.
- Mobile implementation in this issue; it needs its own design ticket, flag, tests, and rollout gate.
- Thread surface (`AgentThreadView` inside `ConversationThread` / side thread). It already auto-follows while `atEnd` and shows `ScrollToLatestButton` only when `newerMessages` pagination exists; it has no unread-reply badge and no explicit bottom affordance while scrolled up. `ChatScrollRail` is not mounted there, so this issue changes the main conversation surfaces only. Thread parity needs its own flag-gated ticket and tests and must not be claimed as covered here.
- API, database, IPC, persisted-profile, or provider-CLI changes.

## Checkpoint

- [ ] **Stage 2 spec reviewed**
