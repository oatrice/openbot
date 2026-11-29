# ADR 0001 — Flag-gated chat scroll endpoints and reply counter

- Status: Proposed. Issue #18413 is open; no `approved` label yet; no PR is authorized.
- Date: 2026-11-28

## Context

Long conversations have no explicit way to jump to the newest message or to the oldest loaded message. A reader who scrolls up can miss new agent replies; issue #17512 and #18201 report scroll position moving unexpectedly. The existing `ChatScrollRail` already has topic jumps and an `onLoadOlder` callback, but no top/bottom endpoints and no reply counter.

## Decision

1. Extend `ChatScrollRail` on desktop and web rather than adding a second floating-button system.
2. Add "go to latest" and "go to oldest loaded" endpoints. "Go to oldest loaded" reuses `onLoadOlder`; repeated activation loads further pages.
3. Count completed agent replies only, in memory, while the reader is away from the bottom. Clear on return. No auto-scroll.
4. Gate the change behind localStorage key `openbot:chat-scroll-navigation`, default off; missing or unreadable means off.
5. Mobile gets an equivalent behavior contract in its own React Native scroll layer, under its own flag, with its own tests and rollout gate.
6. No API, database, IPC, or persisted-profile changes. Do not modify the follow-latest state machine beyond the minimal hook needed.

## Consequences

- One change covers desktop and web; mobile is a separate implementation.
- The new rail badge and existing `ScrollToLatestButton` must be mutually exclusive when the flag is on.
- Top/bottom endpoints must not depend on `MIN_SECTIONS = 2`, or short conversations lose them.
- Rollout stays blocked until mobile is implemented and tested, and until a maintainer adds `approved` to #18413.

## Deployment & rollback

Flag defaults off with a fail-safe fallback to current behavior. No coordinated client update, data cleanup, migration, or backfill is needed. Disable the flag to roll back; revert the commit if required.

## Scope note — thread surface (2026-11-29, updated)

`AgentThreadView` (full thread and side-thread panel) is a separate scroll owner. It keeps its own `atEnd` follow logic but now mounts the shared `ScrollEndpoints` under the same flag, so a long thread has explicit top/bottom controls even without `newerMessages` pagination. Its badge counts completed agent replies appended while the reader is scrolled up, uses the same 80/120 hysteresis and `99+` cap, and replaces the floating `ScrollToLatestButton` when the flag is on. `ChatScrollRail` remains on the main conversation only. Rollback is the same flag-off fallback; no data cleanup.

## Architect rulings applied (2026-11-28)

Endpoints render whenever `lastScroll > 0`, independent of `MIN_SECTIONS`; hysteresis enters at 80 px and exits at 120 px; top uses `leaveLatest()` + `onLoadOlder()`, bottom uses `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()`; rail badge replaces the floating button; only completed agent replies count; badge caps at `99+`; #17512 stays separate with a regression test only; mobile is gated by a prerequisite design ticket with its own flag and rollout.

## Open questions

Badge semantics for tool/system/streaming messages; numerical hysteresis around `NEAR_PX = 80`; keyboard shortcuts and reduced-motion rules; whether #17512 is fixed here or tracked separately; mobile parity evidence.
