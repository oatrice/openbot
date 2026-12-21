### Changed

- Sync the fork to upstream stable `v0.92.0` from the `v0.88.0` base. This skips `v0.89.0`, `v0.90.0`, `v0.91.0` and `v0.91.1`, and brings the upstream fixes and features of those releases (approval cards, email links, the telemetry switch, Proactivity, text settings, long-chat performance and many mobile fixes).
- Keep the fork features on top of the sync: Thai interface text, message timestamps, mark-unread, the sticky day header, the scroll endpoints, composer drafts, conversation deep links and conversation links, the update guard and the account service gates.
- Renumber the fork `model-audit` database migration from version 78 to 83, after the upstream migrations 78 to 82.
