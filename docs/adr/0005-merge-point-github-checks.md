# ADR 0005 — Merge point and checks for the fork

- Status: Accepted by the owner (2026-12-08, option A of #90)
- Date: 2026-12-08
- Supersedes: the decision in ADR 0004 (fallback runner VM) and the private-mirror idea in #88

## Context

The GitLab pipeline gate (`only_allow_merge_if_pipeline_succeeds=true`) runs on one self-hosted
runner on the owner's Mac. The runner went offline and every merge request stopped. GitLab Free
cannot accept an external commit status as the merge check, so a GitHub run alone cannot satisfy the
GitLab gate.

## Decision

1. GitLab merge requests stay the merge point.
2. A scheduled GitHub workflow (`sync-gitlab-mrs.yml`, every 10 minutes plus manual dispatch) reads
   the open MR branches from GitLab with a read-only project token, scans each head for secrets,
   and pushes the branch to `oatrice/openbot` with `--force-with-lease` pinned to the SHA read at the
   start. It never pushes `main` or tags. A secret-scan hit fails closed.
3. The fork's `ci.yml` runs on every branch push (`push: branches: ['**']`) as well as pull requests,
   so the synced SHA starts the full GitHub CI.
4. The merger links the GitHub run URL for the head SHA in the MR. The GitLab pipeline gate is turned
   off by the owner after Phase 1 works; from then on, a merged MR is one whose head SHA has a green
   GitHub run reviewed by the merger.
5. Knip stays red on the fork as a known, pre-existing failure tracked by #91; it is not scoped to
   changed files and is not used as a gate.

## Consequences

- GitHub Actions is free for the public fork; the Mac runner is no longer in the merge path.
- A merge is only as good as the link reviewers check: the gate is procedural until the owner
  enables branch protection on the fork and moves merges there.
- The sync needs two GitHub secrets (`GITLAB_SYNC_TOKEN` read + comment, `DEPLOY_KEY_SYNC` write) and
  a deploy key; rotating them is part of the workflow's operation.
- Pushing every MR branch to a public fork requires the secret scan; a hit blocks all syncing until
  the branch is fixed, by design.

## Rollback

Pause or delete the sync workflow and stop relying on the link; the GitLab pipeline gate stays as it
was. No database or production state is involved.
