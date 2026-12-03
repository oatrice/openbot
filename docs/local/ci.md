# GitLab CI

`oatricedev/openbot` runs a real pipeline from [`.gitlab-ci.yml`](../../.gitlab-ci.yml). The GitHub
Actions workflows in `.github/workflows/` still exist and remain the upstream source of truth; the
GitLab pipeline is the check a merge request on GitLab must pass.

## Why this exists

Before this pipeline, the GitLab project had no CI configuration. The green pipeline on a merge
request came from an **external status**: a commit status pushed by something outside GitLab. It
turned green in under a second and ran no test. A green pipeline was therefore not evidence that a
merge request built or passed anything. Issue #13 asks for a pipeline that runs code and for this
note, so nobody reads the old signal again.

If a pipeline finishes in seconds and its jobs have no logs, check the pipeline's **source** on the
pipeline page. `external` means no GitLab job ran. A real pipeline lists the four jobs below.

## Jobs

| Job | Stage | Command | What it proves |
| --- | --- | --- | --- |
| `lint` | lint | `bun run lint` | Biome accepts the tree |
| `typecheck:renderer` | typecheck | `bun run typecheck:renderer` | `tsconfig.web.json` compiles |
| `typecheck:node` | typecheck | `bun run typecheck:node` | `tsconfig.node.json` compiles |
| `test:related` | test | `bun run test:related -- <changed source files>` | the test files that import a changed source file pass |

The pipeline installs with `bun install --frozen-lockfile --ignore-scripts`, the same install mode the
GitHub typecheck and test jobs use. `test:related` diffs a merge request against its target branch,
a push against the previous commit, and skips with a message when no source file changed. Markdown
under `docs/` and `plans/` alone selects no test.

It deliberately does not run the full suite, builds, E2E, deploy, or anything that needs a secret.
It does not change deploy configuration or production secrets.

## Reading a pipeline

- Merge request page, **Pipelines** tab: each job shows its log and how long it took. A real run
  takes minutes, not one second.
- A red `test:related` job prints the changed files it selected and the failing test file.
- Pipeline page, **Source** field: `external` means the job list is not GitLab CI.
- To reproduce a job locally, run its command from the table after `bun install --frozen-lockfile
  --ignore-scripts`. `bun run test:related -- <file>` needs no GitLab variable.

## Required check

The project setting **Merge requests → Merge checks → Pipelines must succeed** makes the pipeline a
required check on `main`. It is on only when the pipeline has passed at least once, so a broken CI
configuration cannot block every merge. A merge request with a failing job cannot be merged while
the setting is on.

## Troubleshooting

**A job fails at `npm install --global bun@1.4.2`.** The image or the npm registry is unreachable.
Re-run the job; if it repeats, pin a different `node:24-bookworm` digest or use the `oven/bun` image.

**`test:related` selects nothing on a merge request.** The diff had no source file, or the target
branch was not fetched. The job fetches `origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME` itself; a
shallow clone (`GIT_DEPTH`) must be deep enough to contain the merge base.

**A cache warning appears.** The `bun.lock` cache key changed. The job still installs; only the
first run after a lockfile change is slower.

**The pipeline is skipped.** Check **Settings → CI/CD → General pipelines** for a CI/CD configuration
path or a disabled pipeline. The path must be empty so the root `.gitlab-ci.yml` is used.
