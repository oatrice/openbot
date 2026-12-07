# Time to production

This page records how long OpenBot takes from the first owner-authored code commit to the build
running in production. It is a baseline for later releases, not a target: the first build included
project setup, CI, and the first production cutover, so later releases should be faster even
without a process change.

## Baseline

| Item | Value |
| --- | --- |
| Start | 2026-11-28 20:14 ICT, commit `24a64545e0` (chat scroll navigation, the first owner-authored code commit) |
| End | 2026-12-07 07:27 ICT, the build from tag `0.85.0-oat.1` live (`openbot status` reports 0.85.0; container started 00:27:50 UTC) |
| Elapsed | 8 days 11 hours 13 minutes |
| Calendar | 9 days between the dates; 10 days when both the start and end day count |

The 0.83.0 production cutover on 2026-12-05 21:25 ICT (T0 14:07:18Z, T1 14:25:10Z, RTO 17m52s)
was the first cutover, but not the end of this measurement: the first tagged fork build reached
production on 2026-12-07.

## Definition

Use the same definition for every row in the ledger.

- **Start:** the author date of the first owner-authored code commit for the work being measured.
  A docs, plan, or ADR commit does not start the clock. For a release, this is the first
  owner-authored code commit after the previous production release.
- **End:** the first moment the new version answers `openbot status` in production. Not the merge,
  the tag, or the image build.
- **Time zone:** ICT (UTC+7).
- **Report:** elapsed time to the minute, and calendar days separately. Do not compare an elapsed
  time with an inclusive day count.

## Ledger

| Release | Measure | Start (ICT) | Start commit | Production live (ICT) | Elapsed | Calendar days |
| --- | --- | --- | --- | --- | --- | --- |
| 0.85.0-oat.1 | first code to first tagged build | 2026-11-28 20:14 | `24a64545e0` | 2026-12-07 07:27 | 8d 11h 13m | 9 (10 inclusive) |

Add one row per production release. Keep the earlier rows.

## How to update

1. Before the release, record the first owner-authored code commit and its author date:
   `git log --reverse --format='%h %ad %s' --date=iso --author='Anirut' <range>`.
2. After the switch, run `openbot status` and record the version. On the host, record the container
   start: `docker inspect -f '{{.State.StartedAt}}' openbot`.
3. Add the row with the elapsed time and the calendar days. Note any rebase or cherry-pick that
   changed the author date.
4. If a release is a hotfix, label it. A hotfix measured from its branch point is not comparable
   with a release measured from the previous deploy.

## Limits

- Git author dates can be rewritten. Use the commit that landed on the release branch and note a
  rewrite.
- The container start is the earliest reliable record of the switch. The smoke check can end
  minutes later; use the start for consistency.
- The first baseline includes setup and the first cutover. Treat later rows as the comparison that
  matters for whether delivery is getting faster.
