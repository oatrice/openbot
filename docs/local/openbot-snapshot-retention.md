# OpenBot disk snapshot retention — decision

Status: accepted (owner, 2026-12-08)
Scope: production disk `openbot-data`, GCP project `openbot-prod-2026`, region `asia-southeast1`

## Decision

Keep the daily disk snapshot schedule at 13:00 UTC (20:00 ICT) with **7-day retention**.
The earlier 14-day expectation is withdrawn.

## What the monitor reported

On 2026-12-08 the drift check reported:

```
MISMATCH start=13:00 days=1 retain=7 flush=False
expected: 13:00Z / 14 days / guestFlush=false
```

Retention is the value this note settles; the `guestFlush` disagreement stays
open (see below). `days=1` is the daily cycle, not the retention.
The 7-day value was already recorded in `oatricedev/openbot#68` on 2026-12-07
("daily 13:00, retention 7 วัน"), so this was not an undocumented change; the
14-day baseline was stale.

## Evidence and history

- 2026-12-06 cutover postmortem: the policy was restored to 13:00Z / 14 days /
  `guestFlush=true` as a P1 follow-up.
- 2026-12-07 issue #68 note: schedule `openbot-daily-backup-v2` is bound to
  `openbot-data`, daily at 13:00, retention 7 days.
- 2026-12-08 drift alert: actual retention is 7 days (`flush=False`).

The records disagree on retention (and the monitor expected `guestFlush=false`
while the postmortem records `guestFlush=true`; the actual alert says
`flush=False`). This note records the owner's decision so the retention
baseline has one value; `guestFlush` remains a separate open item.

## Consequences

- Recovery window: 7 days of daily snapshots. An incident found later than that
  has no daily restore point. The T0 archive snapshot was scheduled to be kept
  until 2026-12-19 per the drill runbook; check the runbook for its current
  expiry.
- Cost: fewer retained snapshots than a 14-day policy. This note does not
  measure the monthly saving.
- Monitoring: the drift baseline must expect 7 days; otherwise every run reports
  drift against a value the owner no longer wants.

## Open item — guestFlush

`guestFlush=false` means the snapshot does not flush the guest filesystem first,
so a restored disk can be crash-consistent. OpenBot keeps state in SQLite.
Either verify `PRAGMA integrity_check` after every restore drill, or set
`guestFlush=true` if the write pause is acceptable. This decision does not
change that setting.

## Acceptance

- [ ] Drift monitor baseline is 7 days.
- [ ] One restore from a snapshot inside the 7-day window is tested and
      integrity-checked.
- [ ] `#68` links to this record.
