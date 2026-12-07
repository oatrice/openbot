# Thread menu first-open performance

Status: **prep only** — no baseline and no code change yet. This file is the method and the
record sheet for [#70](https://gitlab.com/oatricedev/openbot/-/issues/70); it must be filled on a
real device before any UI or menu change lands.

## Why

The first tap on the thread title pill mounts the menu tree and waits for `measureInWindow` before
the popover opens (`apps/mobile/src/shared/components/menu-view.android.tsx`, `MenuView.open()` /
`OpenedMenu.open()`). The fork has no measured number for that path, so a fix cannot be judged yet.
[#69](https://gitlab.com/oatricedev/openbot/-/issues/69) produces the baseline;
[#71](https://gitlab.com/oatricedev/openbot/-/issues/71) adds `thread_menu_opened` so later runs
do not depend on frame counting.

## Method

Follow `apps/mobile/CAMERA-PERFORMANCE.md`: the same device and the same build mode for baseline and
after-measure. Dev builds, Metro, and emulators do not count.

- Device: the slowest supported Android phone the owner has. Record model, Android version, refresh
  rate, and whether the device is charging (thermal state matters).
- Build: release build from the commit under test. Record app version, commit SHA, and whether the
  build is the fork or upstream.
- Cycles: 20 opens per run, including the first open after the chat becomes interactive. Clear the
  app between runs; do not count a menu that was already mounted by an earlier tap as "first".
- Rows: run once with 0–1 open threads and once with 20+ open threads. Record the thread count.
- What to time: tap on the thread pill → first visible menu frame. Also record repeat opens and the
  gap between first and repeat.
- How to time before #71 exists: record the screen at the device's native frame rate and count frames
  from the tap highlight to the first menu frame; take p50 and p95 over the 20 cycles.
- After #71: read the `thread_menu_opened` event. `duration_ms` is the tap-to-visible time;
  `opened` is `first` or `repeat`; `threads` is the bucket the menu counted (`0`, `1-5`, `6-20`,
  `21+`). The event is capped at 20 per app session, so a 20-open run fits exactly. Split by
  `opened` and record `event_schema_version` (mobile generation 9 when this was written). Expected
  values: first open inside the #70 budget, repeat opens lower, and no #74 loading UI in the perf build.
- Memory: after 50 open/close cycles, record the app's memory and compare with the start of the run.

## Record sheet

### Baseline (#69 / this card, before any change)

| Field | Value |
| --- | --- |
| Date / tester | TBD |
| Device / Android / Hz | TBD |
| Build (version, SHA, fork/upstream) | TBD |
| Threads in menu | TBD |
| First open p50 / p95 (ms) | TBD |
| Repeat open p50 / p95 (ms) | TBD |
| First − repeat gap (ms) | TBD |
| Memory after 50 cycles | TBD |
| Notes (thermal, charging, other apps) | TBD |

### After (#70 change)

Same device, same build mode, same commit base except the change.

| Field | Value |
| --- | --- |
| Date / tester | TBD |
| Build (version, SHA) | TBD |
| Threads in menu | TBD |
| First open p50 / p95 (ms) | TBD |
| Repeat open p50 / p95 (ms) | TBD |
| First − repeat gap (ms) | TBD |
| Memory after 50 cycles | TBD |
| Change under test (commit / PR) | TBD |

## Acceptance (from #70)

- p95 first open under 100 ms on the release build, 20 opens.
- First and later opens differ by no more than 30 ms.
- 20+ open threads stay inside the same budget.
- No empty or misplaced popover flash; placement still flips above/below the pill.
- Memory after 50 cycles grows by no more than one mounted menu over baseline.

## Gates

1. No UI change before the baseline row above is filled.
2. The after-measure must use the same device and build mode; otherwise the run does not count.
3. [#74](https://gitlab.com/oatricedev/openbot/-/issues/74) (loading state) is a separate change.
   It must not be bundled into the perf PR, and upstream needs an `approved` issue before a PR for it.
4. The upstream PR for the perf fix needs a signed CLA by the owner (PDF to
   `licenses@openbot.run`); this branch does not attempt the upstream step.
