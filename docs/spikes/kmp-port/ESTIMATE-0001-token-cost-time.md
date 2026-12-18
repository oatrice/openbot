# ESTIMATE-0001: tokens, cost, time, PM plan, Gantt (v2, real baseline)

- Date: 2026-12-18 (v2) · v1 same day, assumption-based
- Method: bottom-up by work package, scaled from a **measured** public repo
  (`openbot-hub/openbot`, formerly `nightly-labs/openbot`, main @ 2026-12-18,
  shallow clone).
- Confidence: **medium** for the mobile-app proxy, **low** for the wallet app
  itself (private; Phase 0 must measure it).

## 0. Measured baseline (v2)

Repo: 13,314 files, 278 MB checkout. Lines counted per extension, vendored and
binary files excluded:

| Language | Files | Lines |
|---|---:|---:|
| TypeScript | 7,942 | 1,827,520 |
| TSX | 2,338 | 474,355 |
| CSS | 241 | 111,870 |
| Markdown | 365 | 92,215 |
| JSON | 720 | 72,428 |
| Swift | 81 | 16,371 |
| Kotlin | 89 | 14,144 |
| SQL | 131 | 7,040 |
| Shell | 32 | 3,769 |

- TS+TSX total: **~2.30M lines**; all counted code/markup: ~2.46M lines.
- Top dirs by code lines: `packages` 800k · `src` 682k · `apps` 518k ·
  `scripts` 433k.
- **`apps/mobile`** (the closest public proxy for the wallet app): **249,206
  lines** total code = TSX 141,275 + TS 78,199 + Swift 15,522 + Kotlin 14,057
  (+ 153 CSS). Expo SDK 58, React Native 0.88, React 19.3, Skia.
- `apps/mobile/modules`: **20 local Expo native modules** (wear, car-play,
  speech, watch, notifications, share, shortcuts, app-lock, ...).
- **No Kotlin Multiplatform anywhere** in the repo (no `kotlin("multiplatform")`
  in any Gradle/TOML file). The org's current practice is Expo + per-feature
  native modules, not KMP.

What this replaces: v1 assumed the app was 100–200k LOC. Measured proxy for a
mobile app of this org is ~220k TS/TSX + 30k native, i.e. the **upper half** of
v1's assumption. The wallet app itself is private and may differ; if it is
bigger than `apps/mobile`, scale the M/L ranges linearly.

## 1. Assumptions

1. Port scope is expressed as a share of the measured mobile codebase.
2. Token use assumes agent-assisted engineering (large-context models, re-reads,
   retries, failed builds included). Ratio in:out ≈ 6–10:1.
3. Prices are **example unit prices**, not a quote from any provider today.
   Replace them with the provider's current price before committing budget.
4. All money excludes people cost, which dominates (see §5).

## 2. Scenarios (recalibrated on the measured baseline)

| | S — hybrid native modules | M — recommended (ADR-0001 C) | L — full native both platforms |
|---|---|---|---|
| Scope | Hot paths only (~10–15% of mobile code, 25–35k lines) | KMP core + all chains + Android native UI (~55–70%, 130–180k lines) | Rewrite both platforms (~90–100%, 220–280k lines) |
| Calendar time | 3–5 months | 12–16 months | 20–26 months |
| Team | 2 engineers | 3 engineers + QA + PM 0.5 | 5–6 engineers + QA + PM |
| Effort | 45–70 person-weeks | 150–200 person-weeks | 330–460 person-weeks |
| Input tokens | 150–350M | 0.75–2B | 1.8–4.5B |
| Output tokens | 20–50M | 100–280M | 240–600M |
| API cost, small model | ~$25–55 | ~$115–310 | ~$275–690 |
| API cost, mid model | ~$250–600 | ~$1.25k–3.4k | ~$3k–7.5k |
| API cost, frontier model | ~$1.25k–3k | ~$6.3k–17k | ~$15k–37.5k |
| API cost, mixed routing | ~$385–925 | ~$1.9k–5.2k | ~$4.6k–11.5k |

Add 30–50% buffer for retries and failed builds. Ranges are ±50% and widen if
the wallet app is bigger than `apps/mobile`. v1→v2 change: M time 12–14 → 12–16
months, M effort 130–170 → 150–200 pw, token ranges roughly unchanged (v1's
assumption already landed in the right order of magnitude).

## 3. Example unit prices (edit before use)

| Class | Input $/M | Output $/M | Use for |
|---|---|---|---|
| Small | 0.10 | 0.40 | boilerplate, renames, doc polish, test fixtures, file summarization |
| Mid | 1.00 | 5.00 | normal implementation, refactors, tests |
| Frontier | 5.00 | 25.00 | architecture, spike, crypto/signing, hard debugging, reviews |
| Mixed (effective) | 1.50 | 8.00 | 15% frontier + 45% mid + 40% small by token volume |

Mixed also covers "model ผสม" in the ensemble sense: run 2–3 models on the same
critical artifact (ADR, crypto design, security review) and reconcile. That
multiplies cost only on that task (×2–3), not the whole project.

Routing rule: every diff touching keys, signing, storage of secrets goes to a
frontier model **and** a human security reviewer, regardless of routing.

## 4. Work packages (M scenario, scaled to 150–200 pw)

| WP | Work | Effort (pw) | Tokens in | Tokens out |
|---|---|---|---|---|
| P0 | Baseline, profiling, repo map of the real app | 6–8 | 25–60M | 3–6M |
| P1 | KMP spike, 1 chain, bridge | 10–14 | 60–160M | 8–26M |
| P2 | Wallet core: keys, storage, networking | 32–40 | 220–650M | 32–95M |
| P3 | Chain adapters (12 × 3–5 pw) | 36–60 | 270–850M | 42–125M |
| P4 | UI migration (Android Compose first) | 28–40 | 160–620M | 26–105M |
| P5 | QA, security audit, store release | 22–28 | 90–270M | 12–45M |
| PM | Coordination, specs, reviews | 12–16 | 30–110M | 5–22M |
| | **Total** | **150–200** | **0.75–2B** | **100–280M** |

## 5. People cost (the real budget)

Cost = person-months × loaded rate. M is ~35–46 person-months.
Example (label: illustrative rate): at $8k/person-month → $280k–$368k; at
$15k → $525k–$690k. Add: external security audit, device farm, CI runners.

## 6. Model strategy

| Work | Model class | Why |
|---|---|---|
| ADR, spec, architecture, G1 report | Frontier | judgment, trade-offs |
| Crypto, signing, key storage | Frontier + human review | correctness is critical |
| Chain adapters, screens, tests | Mid | volume work with clear patterns |
| Boilerplate, renaming, docs, fixtures | Small | cheap and good enough |
| Final diff review before merge | Frontier (fresh context) | independent check |

Small-only is cheapest (~$300 for M) but needs more retries and human review;
expect 1.5–2× tokens. Frontier-only is ~$17k for M with no quality guarantee.
Mixed is the default: ~70% of frontier quality cost at ~30% of frontier price.

## 7. PM plan

Roles: Sponsor (owner) · PM/coordinator (0.5) · Tech lead · 2–3 engineers · QA ·
external security auditor · chain-SDK specialist (as needed).

Cadence: weekly engineering sync · 2-week sprints · monthly steering with the
metrics below · gate reviews at G0/G1/G2/G4.

Steering metrics: cold start p50/p95 · jank rate · tx sign time per chain ·
parity test pass rate · open RAID items · burn vs plan.

Milestones:

| ID | Milestone | Exit criteria |
|---|---|---|
| M0 | Kickoff + baseline plan | SPEC approved, instrumentation on |
| M1 | G0 baseline | Bottlenecks ranked; go/no-go for KMP |
| M2 | G1 spike | One chain parity + measured speedup; effort/chain |
| M3 | G2 core parity | Core tests green both platforms; no key cross to JS |
| M4 | G3 chain parity | All target chains behind flags; rollback per chain |
| M5 | G4 security sign-off | Audit closed; rollback rehearsed |
| M6 | G6 GA | Store release; metrics meet targets |

RAID (top risks): chain SDK gap · crypto parity bugs · perf gain not
materializing · feature freeze length · team Kotlin/iOS depth · scope creep
toward full rewrite. Each gets an owner and a mitigation in the RAID log.

## 8. Gantt (M scenario)

```mermaid
gantt
    title Nightly wallet → Kotlin (M scenario)
    dateFormat YYYY-MM-DD
    axisFormat %b %y
    section Discovery
    P0 Baseline & profiling        :a0, 2027-01-04, 21d
    P1 KMP spike (1 chain)         :a1, after a0, 42d
    Gate G1 go/no-go              :milestone, g1, after a1, 0d
    section Core
    P2 KMP wallet core            :b1, after g1, 112d
    Gate G2 core parity           :milestone, g2, after b1, 0d
    section UI
    P4a Android Compose UI        :d1, after g1, 126d
    section Chains
    P3 chain adapters batch 1     :c1, after g2, 63d
    P3 chain adapters batch 2     :c2, after c1, 63d
    section iOS + release
    P4b iOS native UI             :d2, after c1, 126d
    P5 QA + security audit        :e1, after d2, 63d
    Gate G4 security sign-off     :milestone, g4, after e1, 0d
    P5b Beta + store release      :e2, after g4, 42d
    Gate G6 GA                    :milestone, g6, after e2, 0d
```

## 9. What the real repo changes in the strategy

1. **Hybrid first is even more justified (S):** the mobile app already ships 20
   Expo native modules in Kotlin and Swift. The team knows how to write native
   code behind Expo; nothing in the repo uses KMP yet, so M requires a new
   discipline, not just new code.
2. **No KMP prior art** in a 2.3M-line TS/TSX codebase: the spike (P1) must prove
   toolchain and crypto interop before any commitment.
3. **Scale is real:** a full port at this codebase size is a 20+ month program
   (L). The board should not approve L without G0/G1 evidence.

## 10. What changes the numbers most

1. Real wallet-app size (Phase 0) — the only number still unknown.
2. Number of chains that lack a Kotlin/Swift/Rust SDK (each may add 2–6 pw).
3. Whether iOS UI must go native (adds ~40–60 pw).
4. Security audit findings (add 2–8 pw).
5. How much of the team is new to Kotlin (add 15–30%).
