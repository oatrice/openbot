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
pipeline page. `external` means no GitLab job ran. A real pipeline lists the five jobs below.

## Jobs

| Job | Stage | Command | What it proves |
| --- | --- | --- | --- |
| `lint` | lint | `biome check --reporter=summary --max-diagnostics=none .` | Biome accepts the tree and really checked files |
| `typecheck:renderer` | typecheck | `bun run typecheck:renderer` | `tsconfig.web.json` compiles |
| `typecheck:node` | typecheck | `bun run typecheck:node` | `tsconfig.node.json` compiles |
| `build` | build | `bun run build` | the main, preload and renderer bundles compile |
| `test:related` | test | `bun run test:related -- <changed source files>` | the test files that import a changed source file pass |

`typecheck:*`, `build` and `test:related` declare `needs: [lint]`, so they start as soon as lint
finishes instead of waiting for one another's stages. They do not consume lint artifacts, and
`test:related` runs vitest on source files, not on the `build` bundles.

The lint job uses a pinned registry image
(`registry.gitlab.com/oatricedev/openbot/ci/node24-bun1.4.2@sha256:d027f187…`) containing Node 24,
Bun 1.4.2, Biome 2.5.13, and git. It runs the preinstalled Biome and does not run `bun install`.
`typecheck:*`, `build` and `test:related` still use the local runner image `openbot-ci:node24-bun1.4.2`;
pinning those jobs too is a follow-up. They run
`bun install --frozen-lockfile --ignore-scripts` for dependencies, the same install mode the GitHub
typecheck and test jobs use. No job saves a GitLab cache: the `.bun-cache` tree is ~225k small
files, and archiving it outran the job timeout. Bun keeps that cache in `/builds/.bun-cache`
instead, one host directory shared by every job and both concurrency slots and outside the
checkout, so each job installs against it rather than starting from an empty cache.
`test:related` diffs a merge request against its target branch, a push
against the previous commit, and skips with a message when no source file changed. Markdown under
`docs/` and `plans/` alone selects no test.

It deliberately does not run the full suite, E2E, the macOS package, deploy, or anything that
needs a secret. The `build` job compiles the bundles with `electron-vite`; packaging a signed app
still happens on a Mac, not in a Linux container.
It does not change deploy configuration or production secrets.

## Lint false pass (issue #147)

On 2026-12-14 the `openbot-local-docker` runner reported `lint` success on a commit that a clean
checkout rejected with 37 errors. The shared build directory held a 225,444-file `.bun-cache`
(9.7 GB) from other jobs; over the Docker mount biome's file walk aborted silently with exit 0 and
no output. Mounting an empty directory over `.bun-cache` made the same container report the errors
again in 55 s.

Two guards now prevent that:

- `biome.json` lists `!!.bun-cache` in `files.includes`, and the lint job removes a leftover
  `.bun-cache` before running.
- The job runs biome with `--reporter=summary` and fails unless the output contains
  `Checked N files` with N > 0. A silent abort prints no summary line, so it cannot pass.

## Example pipelines

- First real run, green: <https://gitlab.com/oatricedev/openbot/-/pipelines/3148367491> (merge request !15).
  `lint` 421 s, both typechecks 139–148 s, `test:related` 162 s.
- Red proof: a throwaway merge request changed `src/main/renderer-permissions.ts` so one test failed.
  `test:related` failed with `AssertionError: expected false to be true` and the merge request showed
  `ci_must_pass`, so it could not merge. The probe merge request and branch were removed afterwards.

## Reading a pipeline

- Merge request page, **Pipelines** tab: each job shows its log and how long it took. A real run
  takes minutes, not one second.
- A red `test:related` job prints the changed files it selected and the failing test file.
- Pipeline page, **Source** field: `external` means the job list is not GitLab CI.
- To reproduce a job locally, run its command from the table after `bun install --frozen-lockfile
  --ignore-scripts`. `bun run test:related -- <file>` needs no GitLab variable.

## Merge request pipelines

`workflow: rules` in `.gitlab-ci.yml` runs one pipeline per merge request event
(`CI_PIPELINE_SOURCE=merge_request_event`) and no duplicate branch pipeline while a merge request is
open. On `main` every push still runs. `test:related` refuses to run when a merge-request-event
pipeline has no `CI_MERGE_REQUEST_IID`, so a branch-style single-commit diff cannot pass as the
merge request check. The target branch is fetched in full, so a long-lived merge request still finds
its merge base.

## Required check

The project setting **Merge requests → Merge checks → Pipelines must succeed** makes the pipeline a
required check. It was turned on on 2026-12-03, after the first pipeline passed. A merge
request with a failing job shows `ci_must_pass` and cannot be merged: a throwaway merge request with
one failing test proved this (see the red proof above).

## Troubleshooting

**A job fails pulling the pinned lint image.** Check that the registry digest still exists and that the
runner can authenticate to `registry.gitlab.com`. Re-run the job; if the digest is gone, restore the
previous digest instead of using a floating tag.

**A typecheck/test job fails pulling `openbot-ci:node24-bun1.4.2`.** The image currently exists only
on the local Mac runner. Build it there, or pin it after the dependency cache is warm.

**A lint job fails at `biome`.** Check `biome --version` in the log; it must be 2.5.13. The lint job
uses the binary from the pinned image and intentionally skips `bun install`.

**`test:related` selects nothing on a merge request.** The diff had no source file, or the target
branch was not fetched. The job fetches `origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME` itself; a
shallow clone (`GIT_DEPTH`) must be deep enough to contain the merge base.

**A job spends minutes in `restore_cache` or `archive_cache`.** That job still declares a cache. The
default is `cache: []`; a job that re-adds `.bun-cache` brings back the ~225k-file archive that ran
past the job timeout.

**The pipeline is skipped.** Check **Settings → CI/CD → General pipelines** for a CI/CD configuration
path or a disabled pipeline. The path must be empty so the root `.gitlab-ci.yml` is used.
