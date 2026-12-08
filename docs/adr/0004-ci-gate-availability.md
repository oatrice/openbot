# ADR 0004 — Merge gate availability: GitLab stays the gate, a fallback runner keeps it alive

- Status: Accepted by the owner (option B, 2026-12-08). Not built; provisioning waits for a monthly
  cap.
- Date: 2026-12-08
- Decider: owner (board), drafted by Advisor (OatRice)
- Card: #83

## Context

The merge gate is the GitLab pipeline: a merge request cannot merge while it is red. All five jobs
— `lint`, `typecheck:renderer`, `typecheck:node`, `build`, `test:related` — run on one self-hosted
runner, `openbot-local-docker`, on the owner's MacBook.

Two things follow from that.

**It is slow under load.** Queue time across 55 completed jobs from the last 20 `main` pipelines
reached 3,970 s, 3,838 s and 3,065 s; the median is 32 s. One full pipeline is about 27 minutes of
job time: lint 54 s, both typechecks 427 s and 463 s, test 326 s, build 347 s.

**It stops when the laptop stops.** On 2026-12-07 Docker Desktop would not start on that machine and
every open merge request waited for hours.

GitHub Actions runs on the public fork `oatrice/openbot` and builds the Android APK there. It is
free for a public repository and it is not, and must not become, the merge check: a GitHub run is
not a GitLab pipeline result.

## Options considered

1. **Keep one runner and make it stable.** Free, and needed anyway, but not sufficient: a laptop
   sleeps, reboots, and loses its network, so the gate still has one machine.
2. **Put the fallback runner on the production VM.** The assistant's container there has 4 vCPU,
   16 GB, swap already in use, and no Docker socket. A build would compete with the assistant that
   answers the owner. Rejected.
3. **A small dedicated VM with a second project runner, paused by default.** Costs an idle VM and a
   little attention during an outage. Chosen.
4. **Move the gate to GitHub Actions.** Rejected. The earlier green pipeline was an external status
   that finished in under a second and ran nothing (#13); a gate that trusts a status from outside
   GitLab is that hole again.
5. **Turn on GitLab shared runners.** The free allowance of 400 minutes a month is about 14
   pipelines at 27 minutes each, and the project has them disabled today. Not a fallback.

## Decision

1. GitLab stays the gate, and the five jobs keep their commands.
2. A second project runner runs on its own small VM: Docker executor, the same pinned images by
   digest, the same tags as the primary, **paused except during a primary outage**. No normal
   pipeline may land on it.
3. The primary gets the free fixes: Docker Desktop starts at login, and the runner service is
   supervised so a reboot needs no human.
4. GitHub keeps the APK build. It stays outside the gate for the Android artifact only.
5. **Cost gate:** no VM is created before the owner sets a monthly cap, and the first invoice is
   checked against it. The advisor does not provision infrastructure.

## Consequences

- While the primary is down, merges wait for someone to unpause the fallback. It is a manual
  switch by design; automating it later must not turn the fallback into a second always-on gate.
- Both runners must carry the same image digests. A floating tag would make the fallback prove
  something different from the gate.
- An idle VM is still spend. If it stays paused for a quarter, re-evaluate whether the primary
  alone is enough.
- The fallback is only as good as its drill. Registration without one unpaused run is unproven.

## Deployment & rollback

Register the runner paused. For the drill, pause the primary, run one merge-request pipeline on the
fallback, compare the job list and results, then pause the fallback and unpause the primary.
Rollback: delete the runner registration and the VM. The gate returns to the primary with no data
change.

## Not decided here

- VM size and region. The job set must complete `bun install --frozen-lockfile --ignore-scripts` and
  `bun run build` inside the 30-minute job timeout.
- The monthly cost and the owner's cap.
