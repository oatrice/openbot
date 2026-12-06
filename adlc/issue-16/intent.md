# ADLC Stage 1 — Intent

- **Feature:** openbot GitLab token ownership and storage closure (issue #16)
- **Repository:** `nightly-labs/openbot` (code); working tracker `oatricedev/openbot` (GitLab) issue #16
- **Branch:** `security/issue-16-token-intent`
- **Status:** Draft — Stage 1 sign-off pending owner approval on the issue
- **Date:** 2026-12-06
- **Audit source:** `/data/OpenBot/Shared/openbot-16-token-audit-2026-12-03.md`
- **Artifact location:** `adlc/issue-16/` (the root `adlc/` set belongs to issue #3 and must not be overwritten)

## 1. Problem Statement & Outcome

The 2026-12-03 security audit found that openbot GitLab credentials are not managed by the
agent-creds store and have no complete owner/rotation record. The audit also found an expired
token that was never revoked. Without a single inventory and a revoked-token recovery path,
no one can prove who can act as the openbot bot, when a credential expires, or how to recover
after a revocation.

**Outcome:** every openbot GitLab token is either (a) stored under
`/data/.config/agent-creds/tokens/glab/` with mode 600 and a `_meta.tsv` row, or (b) covered by
a written, owner-approved exception with a reason and expiry. A rotation/recovery runbook exists
and covers the revoked-token case. No secret value appears in the repo, MR, issue, logs, or chat.

## 2. Context & Current Inventory (read-only API, 2026-12-06)

| Name | ID | Type / role | Scopes | Expiry | State | Storage / owner |
|---|---:|---|---|---|---|---|
| `vm-openbot` | 30302228 | project access token, Maintainer (40) | api, read_repository, write_repository | 2027-06-03 | active | not in agent-creds; runtime-injected; creator unverified |
| `openbot-short-live1` | 30181465 | project access token, Maintainer (40) | api, read_repository, write_repository | 2026-12-01 | expired, **not revoked** | not in agent-creds; owner unknown |
| `local-advisor-bot` | 30433388 | project access token, Developer (30) | api, write_repository | 2026-12-13 | active | not in agent-creds; owner unverified; short-lived |
| `local-advisor-bot` | 30433361 | project access token, Developer (30) | api, write_repository | 2026-12-13 | revoked | revoked copy; keep as evidence |

Other credentials (not agent tokens, but part of the inventory):

- Project CI/CD variables: `GIT_CLEAN_FLAGS` only; no token value in a CI variable.
- Devin webhooks: `94006801`, `94010378`; `token_present=true`, `signing_token_present=false`.
  These are external integration secrets with no recorded owner.
- Personal owner PAT (`GITLAB_OATRICE_G1_PAT`) is a recovery credential, not an agent token.

The current owner approval note 4386580724 (2026-12-03) covers triage and dispatch under the
B+C plan; it does **not** cover token rotation, revocation, or creation.

## 3. Permission Boundaries & Constraints

### MUST NOT change

- Do not create, rotate, revoke, or delete any token; do not change token scopes or role.
- Do not change IAM, project membership, CI/CD variables, webhooks, or production settings.
- Do not add any token, client secret, refresh token, app password, or personal data to the repo,
  MR, issue, comments, logs, CI output, or chat.
- Do not merge, deploy, close the issue, or change its milestone.
- Do not overwrite the existing root `adlc/` artifacts (issue #3).
- Do not use real credentials or read personal data; inventory only metadata via read-only API.

### Allowed in this stage

- Read-only GitLab API metadata (token name, id, role, scopes, expiry, state, last-used).
- Create/update `adlc/issue-16/` and open a draft MR on the security branch.
- Ask the owner for Stage 1 approval on the issue; do not proceed without it.

## 4. Acceptance Criteria (from issue #16)

1. Inventory every openbot GitLab token: owner, scopes, expiry, storage.
2. Every token is in the agent-creds store **or** has a documented exception with a reason.
3. Rotation/recovery runbook covers the revoked-token case.
4. No token appears in repo, logs, chat, or CI output.
5. Owner approval is recorded before any token is rotated or revoked.

## 5. Open Questions (for owner / Stage 1)

1. `vm-openbot` is Maintainer and expires 2027-06-03 (beyond the 90-day policy). Move it as-is
   with an exception, or replace it with a Developer/90-day token?
2. Who owns the active `local-advisor-bot` token (expires 2026-12-13), and is it needed after
   that date?
3. Who owns the two Devin webhook secrets, and how are they rotated?
4. Where exactly is `GITLAB_TOKEN` injected for agents (host env, runtime credential store, or
   both), and who can update it? The audit could not confirm the creator (audit events 403).
5. Is a documented exception acceptable for `vm-openbot`, or is store migration mandatory before
   the issue can close?

## 6. Non-goals

- Actual token rotation/revocation/creation.
- Production deployment, IAM changes, or membership changes.
- Reading mailbox contents or any personal data.
- Changing openbot application code or runtime behavior.

## 7. Stage Gate

Stage 1 is complete only when the owner records approval of this intent on issue #16 with a
plain `Status: Approved` line or a checked `- [x] **Checkpoint 1**`. Until then: no spec, no
plan, no implementation, no token action.
