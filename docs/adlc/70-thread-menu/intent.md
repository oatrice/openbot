# ADLC Intent — Thread menu first open

- **Issue:** #70 (`[Perf][Android]: Thread dropdown takes too long to open on the first tap`)
- **Type:** brownfield
- **Owner of code:** Head of Engineering (OatRice). This document is written by the Board Advisor and changes no code.
- **Status:** Stage 1 revised after adversarial review (`review.md`). Awaiting re-review, then Checkpoint 1.

## Problem
On Android, the first tap on the thread title pill in the phone chat header leaves the pill unchanged for a noticeable moment before the menu appears. Later taps are faster. The owner reports this as a real, repeated annoyance in daily use.

## Why it happens (hypothesis, not yet measured)
The menu subtree is built only after the first press, and the popover waits for a native position measurement before it opens. Both sit on the tap path. Row count grows with the number of open threads.

## Users
The owner, on Android, in a chat with several open threads.

## Scope decision (from review A-01)
`apps/mobile/src/shared/components/menu-view.android.tsx` is not a chat component: it is imported by 45 files and instantiated 38 times, including one menu per task row and one per failed message row. Changing it unconditionally would change every Android menu in the app.

**Decision: header-only opt-in.** The existing component gains an optional `premount` flag that defaults to off. Only a new chat-scoped wrapper passes it. The other 37 call sites keep today's lazy mount, byte for byte.

The iOS path cannot accept the flag: `apps/mobile/src/shared/components/menu-view.tsx` re-exports the third-party `@expo/ui/community/menu` component verbatim, so an extra prop would either fail typecheck or leak to a native view. The wrapper therefore has two platform files, and only the Android one forwards `premount`.

## Success
1. First open after the chat becomes interactive meets p95 under 100 ms on a physical device.
2. Every later open in the same chat meets p95 under 50 ms (absolute, not a comparison).
3. Chat open time does not regress beyond the numeric budget in `spec.md`.
4. Nothing visible changes: same rows, order, icons, dividers, placement rules, and accessibility labels.

## Negative constraints — MUST NOT TOUCH
- The iOS menu path (`@expo/ui` native menu). Different implementation, out of scope.
- Every Android `MenuView` call site except the chat header keeps today's lazy mount.
- Menu contents, wording, order, and the rows for threads.
- The loading/feedback state in #74, and the menu invariants now filed as #76 (back handling, reduced motion, closed-state accessibility).
- Analytics privacy contract: no thread titles, agent names, or message content in any event.
- `packages/contracts`, IPC, and the Team API.
- Upstream-owned files at `adlc/` (repository root). This work uses `docs/adlc/70-thread-menu/`.
- No new dependency, no second state library, no second linter.

## Non-goals
Kotlin or Compose Multiplatform (#73), chat open latency (#69/#72), redesigning the menu, animating inside it.

## Rollout and rollback
The change ships behind an OTA staged rollout (`bun run mobile:ota:rollout -- --platform android --rollout 5|25|100`; rollback is `bun run mobile:ota:rollback -- --platform android`) at 5% → 25% → 100%. `git revert` restores the old behaviour; there is no stored state or migration.

## Gate
The owner chose **C + A**: the fix may be written now, but merge requires real-device before/after numbers. Instrumented and emulator figures set direction only.

## Open questions
- Whether a closed, pre-mounted `heroui-native` menu renders portal content or exposes accessibility nodes. If it does, pre-mounting is rejected for this design and the issue returns to the table.
- The owner's device model, Android version, and refresh rate.
