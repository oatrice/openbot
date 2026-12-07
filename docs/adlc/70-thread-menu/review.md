# ADLC Architectural Review Report

- **Target Worktree:** `/data/OpenBot/Shared/worktrees/openbot-adlc-70`
- **Branch:** `adlc/70-thread-menu` (based on `gitlab/main` at `9dc80845b2`)
- **Review Date:** 2026-12-07
- **Verdict:** **APPROVED**

> **Revision 6.** All four E-items are closed. P9 and the spec acceptance row now state the M4
> condition verbatim, M4 compares text and content descriptions only, plan 5.2 carries the literal
> rollout and rollback commands, and P10 is folded into the M4 diff. No High or Medium item remains;
> the residual Low items are documentation hygiene and can be folded into the implementation MR.

## 1. Executive Summary & Scorecard

The contradiction that blocked revision 5 is gone. `eval_harness.md:66` and `spec.md:74` now say the
closed dump must match the `premount`-off baseline apart from timestamps, view ids and empty
containers, with the baseline-free fallback restricted to "no title of a thread other than the active
one and no menu-only label". That is the same condition as `eval_harness.md:42`, and the phrase
"no thread title in the closed accessibility dump" no longer appears in either table (the only
survivor is the old reviewer line in `plan.md`, which this review replaces). M4 now compares text
nodes and content descriptions only and explicitly ignores the empty containers the pre-mounted
`Menu` wrapper adds, so a correct build cannot fail on structure. P10 is folded into the same diff
with no orphan procedure, and plan 5.2 carries commands whose flags match the CLI.

The plan is implementable, testable, measurable and reversible. Approving the documentation phase;
Checkpoint 1 (owner) and Checkpoint 2 (real-device numbers) remain as designed.

| Dimension | Score | Assessment |
| --- | --- | --- |
| Architecture & Modularity | **5/5** | Opt-in seam, platform prop parity, single-accessor placement store, snapshot owned by the lifecycle machine. Nothing left to redesign. |
| Codebase Alignment | **5/5** | Every anchor re-verified at `9dc80845b2`; P9/M4 now match the actual header behaviour; 38/45/37 call-site arithmetic holds. |
| TDD & Test Edge Cases | **4/5** | All five Red tests fail today and can fail again for wrong implementations. Residual: G1/G2 are still labelled "must stay green" though they cannot run before their modules exist. |
| Blast Radius & Safety | **5/5** | Default-off flag, 37 untouched call sites, OTA staged rollout with a working command, P7 long-list memory, P9 now a sound gate. |
| Resource & Token Economics | **4/5** | No model call, no dependency, no timer; egress and memory are gated. Residual: P7's 5 MB is calibrated after the baseline runs. |

## 2. Key Strengths

- **E-01 is closed in both authoritative places.** `eval_harness.md:66` and `spec.md:74` now match
  `eval_harness.md:42` word for word on the condition, including the baseline-free fallback and the
  "secondary evidence" label. The stale assertion is gone; a grep of the three files returns only
  M4's intentional "Do not assert 'no thread title'" sentence.
- **E-02 is closed.** `eval_harness.md:42` compares "text nodes and content descriptions only" and
  ignores "timestamps, view ids, and empty container nodes that the pre-mounted `Menu` wrapper adds".
  That removes the structural false-fail and keeps the check meaningful.
- **E-03 is closed.** `plan.md:57` carries
  `bun run mobile:ota:rollout -- --platform android --rollout 5` (then 25, then 100) and
  `bun run mobile:ota:rollback -- --platform android`. The flags match
  `scripts/mobile-ota.ts:601-606` (platform required) and `:107-114` (rollout 1–100), and the scripts
  exist at `package.json:163-164`. `intent.md:44` and `context_layer.md:44` agree.
- **E-04 is closed.** `eval_harness.md:67` folds P10 into the M4 diff and gives the reason; no
  separate unproven step remains, and the plan's Phase 3.4 no longer stands alone as a methodless gate.
- **The Red set is still honest.** `git ls-files` is empty for `menu-placement.ts`,
  `premount-state.ts`, `thread-menu-actions.ts` and `chat-thread-menu-wiring.test.ts`; no test passes
  on `9dc80845b2`.
- **The design respects the codebase.** Header-only opt-in, `menu-view.tsx` untouched, per-row
  `MenuView` call sites unaffected, and the active-title exception matches
  `chat-header.tsx:111,159-161` exactly.

## 3. Risks, Blind Spots & Missing Edge Cases

### 1. Residual Low items (non-blocking)

**Severity: Low**

**Observation and recommendation.**

- **`plan.md:3`** still opens with "no implementation code until Checkpoint 1 is signed" and then
  says "the fix may be written now". The second clause matches `intent.md:47` (C+A). Reword the first
  to "no merge until Checkpoint 2".
- **`plan.md:5`** says "three adversarial rounds — … C-01…C-03 (third)". There have been five
  reviews, and revision 3 carried C-01…C-05. Update the line or point at `revision-notes.md`.
- **`eval_harness.md:24-29`** labels G1/G2 "Regression tests (must stay green)", but neither can run
  before its module exists. Call them parity fixtures that join the suite after implementation.
- **G2** claims "no accidental state leak between chats" while calling one store twice; use two
  stores or drop the parenthetical (`eval_harness.md:29`).
- **G1** claims "dividers", but separators are rendered in `OpenedMenu`
  (`menu-view.android.tsx:334`), not by the builder; P8's screenshots cover them
  (`eval_harness.md:28`).
- **P7** (`eval_harness.md:64`) is calibrated after the baseline runs and `spec.md:72` omits the
  5 MB figure. Freeze the number before the after-build and mirror it in the spec.
- **`plan.md:19` (1.4)** does not list the snapshot API that R4 asserts (`eval_harness.md:19`).
- **`spec.md:79`** does not say that `resolve(newInputs)` records the invalidation reason, which R2
  requires (`eval_harness.md:17`).
- **`spec.md:20`** says the call site "uses the wrapper instead of `MenuView`" while two header menus
  keep it; say "for the thread menu".
- **`eval_harness.md:67`** says "labels and content descriptions are text nodes"; content
  descriptions are attributes, not text. M4 already covers both, so reword to "text and content-desc
  entries".
- **`plan.md:57`** gives the full command for 5 % and shorthand ("then `25`, then `100`") for the
  rest. Spell out all three, or say "same command with `--rollout 25` / `--rollout 100`".

None of these affects a gate, a test's ability to fail, or a rollback step.

## 4. Required Action Items

No blocking items. The following are optional clean-ups for the implementation MR:

- [ ] **F-01 (Low):** Reword `plan.md:3` to "no merge until Checkpoint 2"; update the round count in
      `plan.md:5`.
- [ ] **F-02 (Low):** Relabel G1/G2 as parity fixtures; fix G2's isolation claim and G1's divider
      wording (`eval_harness.md:24-29`).
- [ ] **F-03 (Low):** Freeze the P7 threshold before the after-build and mirror it in `spec.md:72`.
- [ ] **F-04 (Low):** Add the snapshot to `plan.md:19`, state the reason recording in `spec.md:79`,
      and narrow `spec.md:20`.
- [ ] **F-05 (Low):** Reword the P10 row and spell out the three rollout commands.

**Status of E-01…E-04.** E-01 **closed** — `eval_harness.md:66` and `spec.md:74` match M4; the stale
phrase is absent from both. E-02 **closed** — `eval_harness.md:42` compares text and content
descriptions only and ignores empty containers. E-03 **closed** — `plan.md:57` carries the commands
with the flags the CLI requires. E-04 **closed** — `eval_harness.md:67` folds P10 into the M4 diff.

## 5. Architectural Verdict

**Status: APPROVED.**

The document set is internally consistent on every gate that decides the work: the scope is opt-in
and bounded, the Red tests fail on the base commit, the placement contract is stateful and testable,
the closed-state gate can neither false-reject on the active title nor false-pass on idle children,
the rollout and rollback commands are executable, and the two remaining human checkpoints govern
approval and merge. The residual Lows are wording and bookkeeping, not architecture.

**Architect sign-off:** Sixth-pass review against `9dc80845b2` by **DeepSeek V4.1 Flash 1017**
(`deepseek-v4.1-flash`, provider `opencode-go`) on 2026-12-07. No implementation file, test or
contract was modified by this review.
