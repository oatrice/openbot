# ADLC Stage 2 — Specification

## Boundary

- **Deterministic SDLC**: all behavior described here is ordinary UI logic — scroll position, event handlers, counters, visibility rules. No LLM call is on the hot path.
- **Probabilistic ADLC**: not applicable. There is no model call, summary, or prompt template in scope. If a future proposal adds AI-generated labels, that part must be split into a separate probabilistic artifact with grounding and fallback rules.

## User stories and acceptance criteria

### US1 — Return to the latest message

```gherkin
Given a conversation with messages below the viewport
When the reader activates "Go to latest"
Then the view scrolls to the newest loaded message
And the new-message indicator is cleared
And the reader's previous position is not restored automatically
```

### US2 — Move toward older history

```gherkin
Given a conversation with unloaded older pages
When the reader activates "Go to oldest loaded"
Then the view scrolls to the top of the loaded window
And the existing load-older callback is invoked
And a further activation can load another page
```

### US3 — Stay put while new replies arrive

```gherkin
Given the reader is more than the near-bottom threshold away from the bottom
When an agent reply is appended
Then the view does not jump to the bottom
And the indicator count increases by one
```

### US4 — Flag off

```gherkin
Given the feature flag is disabled or unreachable
When the chat renders
Then only the existing topic rail is shown
And behavior matches the previous version exactly
```

## Interaction contract

- Near-bottom threshold: start from the existing `NEAR_PX = 80`; add hysteresis so a one-pixel difference does not toggle the indicator.
- Jump animation: reuse the existing `JUMP_MS = 450` timing; use instant scroll when reduced motion is requested.
- Indicator: count agent replies produced after the reader left the near-bottom zone; clear on return.
- Accessibility: buttons are keyboard reachable, labelled for screen readers, and do not steal focus from the composer.
- Surfaces: desktop and web can share the SolidJS component; mobile needs an equivalent behavior contract, not an assumed shared component.

## Fail-safe defaults

- Flag missing or provider unreachable: disabled path (previous behavior).
- Indicator state is in-memory only; never persisted.
- If load-older fails, keep the current window and show no false "all history loaded" claim.

## Checkpoint

- [ ] **Stage 2 spec reviewed**
