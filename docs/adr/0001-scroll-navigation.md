# ADR 0001 — Flag-gated chat scroll endpoints and reply counter

- Status: Proposed. Issue #18413 is open; no `approved` label yet; no PR is authorized.
- Date: 2026-11-28

## Context

Long conversations have no explicit way to jump to the newest message or to the oldest loaded message. A reader who scrolls up can miss new agent replies; issue #17512 and #18201 report scroll position moving unexpectedly. The existing `ChatScrollRail` already has topic jumps and an `onLoadOlder` callback, but no top/bottom endpoints and no reply counter.

## Decision

1. Extend `ChatScrollRail` on desktop and web rather than adding a second floating-button system.
2. Add "go to latest" and "go to oldest loaded" endpoints. "Go to oldest loaded" reuses `onLoadOlder`; repeated activation loads further pages.
3. Count agent reply rows once, at append, in memory, while the reader is away from the bottom: thinking, plan, subagent, memory, silent-answer and user rows are excluded, and later streaming updates to an already counted row add nothing. Clear as soon as the reader is inside the 80 px band. No auto-scroll.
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

`AgentThreadView` (full thread and side-thread panel) is a separate scroll owner. It keeps its own `atEnd` follow logic but now mounts the shared `ScrollEndpoints` under the same flag, so a long thread has explicit top/bottom controls even without `newerMessages` pagination. Its badge counts agent reply rows appended while the reader is scrolled up using the same append-time rule, the same 80/120 hysteresis and the same `99+` cap, and hides the floating `ScrollToLatestButton` while the flag is on. `ChatScrollRail` remains on the main conversation only. Rollback is the same flag-off fallback; no data cleanup.

Owner decision 2026-12-07: the per-computer flag is exposed as a Settings switch in the fork, default off; mobile parity stays the condition for default-on.

## Architect rulings applied (2026-11-28)

Endpoints render whenever `lastScroll > 0`, independent of `MIN_SECTIONS`; hysteresis enters at 80 px and exits at 120 px; top uses `leaveLatest()` + `onLoadOlder()`, bottom uses `setStickToLatest(true)` + `scrollToLatestMessage` + `clearNewMessages()`; the new badge replaces the floating button on continuous history; one count per appended agent reply row; badge caps at `99+`; #17512 stays separate with a regression test only; mobile is gated by a prerequisite design ticket with its own flag and rollout.

## Rulings that closed the open questions (2026-11-28, refined 2026-11-29)

- Badge semantics: one count per agent reply row appended; streaming updates to that row add nothing; thinking, plan, subagent, memory, silent-answer and user rows never count.
- Hysteresis: 80 px enter, 120 px exit, clear at 80 px; the tally stops accumulating inside the 80 px band even before the 48 px follow threshold is crossed.
- Mutual exclusivity: the new badge replaces the floating button on continuous history; the floating button stays on the main surface for discontinuous history and is hidden on threads.
- Focus: the main and direct surfaces move focus to the composer after a jump; the thread keeps focus on the control.
- #17512: tracked separately; this change adds a regression test only and does not edit the protected glide.
- Mobile: gated behind its own design ticket, flag, tests and rollout; no parity claim in this issue.
