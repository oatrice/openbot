# Host resource guard

This runbook keeps the OpenBot host below its memory and disk limits. It covers the automatic turn
limit, the `/tmp/opencode` retention, the resource check, and the rollback. Related issue:
[#252](https://gitlab.com/oatricedev/openbot/-/work_items/252).

## What protects the host

| Guard | Where | When it runs |
| --- | --- | --- |
| Automatic turn limit | `src/main/server-memory.ts` | Always. It limits the agent turns that run at the same time |
| `/tmp/opencode` retention | `scripts/opencode-tmp-retention.ts` | From a timer or by hand |
| Resource check | `scripts/host-resource-check.ts` | From a timer or by hand |

## Automatic turn limit

The turn limit is the number of agent turns that the drain scheduler starts at the same time. The
server memory guard reads `/proc/meminfo` every 5 seconds.

- The total memory sets the tier: 2 turns up to 5 GiB, 8 turns up to 10 GiB, 16 turns above 10 GiB.
- One running turn reserves 1 GiB. The limit is the smaller of the tier and the available memory in
  GiB, with a minimum of 1.
- When available memory drops, the limit drops before the OOM killer acts.

An owner or an admin can set a fixed limit in Server Settings > Turn limits, or through the Team API
`host-turn-limits` setting. A fixed limit replaces the automatic value. `null` restores the automatic
value.

Verification:

```sh
bunx vitest run src/main/server-memory.test.ts
```

## `/tmp/opencode` retention

The script scans the top-level entries of `/tmp/opencode`. It never deletes the root, a database
file (`*.db`, `*.db-wal`, `*.db-shm`, `*.sqlite*`), an entry changed in the active window, or an entry
younger than the minimum age. It deletes the oldest expired entries only until the disk is below the
target percent.

```sh
# Dry run: show every entry and what it would delete.
bun scripts/opencode-tmp-retention.ts

# Apply, with defaults: 7 days minimum age, 1 day active window, 80% disk target.
bun scripts/opencode-tmp-retention.ts --apply

# Keep more names and use a lower target.
bun scripts/opencode-tmp-retention.ts --keep wt-advisor-202 --target-percent 75 --apply

# Machine-readable output for a monitor.
bun scripts/opencode-tmp-retention.ts --json
```

Options: `--root`, `--min-age-days`, `--active-hours`, `--keep` (a comma list, repeatable),
`--target-percent`, `--apply`, `--force`, `--json`. `OPENBOT_TMP_ROOT` and `OPENBOT_TMP_KEEP` set the
same defaults.

Always read the dry-run list before the first `--apply`. The active window protects a worktree only
when something in it changed in that window.

## Resource check

The script reads memory, swap, load, and disk. It exits 0 when all are OK, 1 on a warning, and 2 on a
critical value.

| Signal | Warning | Critical |
| --- | --- | --- |
| Available memory | 20% or less | 10% or less |
| Swap used | 50% or more | 80% or more |
| Load for each CPU | 1.5 or more | 3 or more |
| Disk used | 80% or more | 90% or more |

```sh
bun scripts/host-resource-check.ts
bun scripts/host-resource-check.ts --json
bun scripts/host-resource-check.ts --path /srv/openbot/instance-1/data
```

Connect the output to the existing alert system of the host. For a simple timer, keep the exit code
in the unit result, or send the output to the log and the syslog alert:

```ini
# /etc/systemd/system/openbot-resource-check.service
[Unit]
Description=OpenBot host resource check

[Service]
Type=oneshot
User=openbot
WorkingDirectory=/opt/OpenBot
ExecStart=/usr/bin/env bun scripts/host-resource-check.ts
```

```ini
# /etc/systemd/system/openbot-resource-check.timer
[Unit]
Description=Run the OpenBot host resource check every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
```

```sh
systemctl daemon-reload
systemctl enable --now openbot-resource-check.timer
systemctl list-timers openbot-resource-check.timer
```

Use the same pattern for `opencode-tmp-retention.ts --apply`. Use a lower frequency, for example
every 6 hours, so the scan cost stays small.

## Rollback

1. Stop the timers: `systemctl disable --now openbot-resource-check.timer openbot-tmp-retention.timer`.
2. Remove the units and run `systemctl daemon-reload`. The scripts do nothing when no timer runs
   them.
3. Restore the fixed turn limit: in Server Settings > Turn limits, set the value that you had before,
   or set `turnLimit` to `null` through the Team API to use the automatic value again.
4. To undo the automatic memory rule, check out the previous release, or set a fixed turn limit
   that is equal to the old value (16 for a host above 10 GiB).
5. Check that no process is left: `pgrep -af 'host-resource-check|opencode-tmp-retention'`.

The retention script deletes data. A rollback cannot restore a deleted entry. Keep a copy of a
folder that you may need again, for example with `cp -a /tmp/opencode/<name> /data/backup/`.

## Audit of 2026-12-23 (main VM)

The values were read from this host at 14:55 ICT. The owner already approved the removal of two
demo/issue copies (about 10 GiB). This list needs owner approval before any deletion.

| Path | Size | Risk |
| --- | --- | --- |
| `/tmp/opencode/upstream-work` | 9.8 GiB | Low: an old upstream checkout. Confirm that no agent uses it |
| `/tmp/opencode/wt-advisor-202` | 4.6 GiB | High: a live worktree of a routine. Do not delete |
| `/tmp/opencode/oc2.db` | 1.4 GiB | None: a database. The retention script protects it |
| `/tmp/opencode/oc.db` | 1.4 GiB | None: a database. The retention script protects it |
| `/tmp/opencode/npm-global` | 412 MiB | Medium: installed tools may use it |
| `/tmp/opencode/vs-share`, `vs-demo` | 473 MiB | Low: demo output |
| `/tmp/opencode/release-oat3` | 279 MiB | Low: an old release worktree. Confirm that no agent uses it |
| `/tmp/opencode/zerogpu-venv`, `modal-lib`, `kaggle-*` | 400 MiB | Low: old tool environments |

The host had 21 GiB free (86% used), 11 GiB available memory, and 1.6 GiB of 2.0 GiB swap used. The
swap use is the first signal to watch: it is above the 80% critical threshold.
