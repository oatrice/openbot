### Changed

- Android CI builds now apply the same heartbeat, deadline, and diagnostics handling on version tag pipelines as on branch pipelines (45 minutes for branch builds, 75 minutes for 4-ABI tag builds), and stop early with a clear message when runner disk space is below the safe minimum (8 GB branch, 14 GB tag).
