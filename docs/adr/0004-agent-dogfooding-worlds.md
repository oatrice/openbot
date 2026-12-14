# ADR 0004 — Agent dogfooding worlds: three worlds, one debug plane, a self-built sim

- Status: Proposed. Epic #143 and cards #137–#142 are open; nothing is built; no budget is approved.
- Date: 2026-12-14
- Decider: owner (board); drafted by Advisor (OatRice)
- Consolidates: the four local specs written the same day (agent dogfooding worlds, build target and
  ops sync, notification and device failure plane, fidelity/load/review window) and the seven cards
  listed under "Card index". The cards stay the working detail; this ADR is the decision record.

## Context

The owner wants a simulated world where agents use a delivery platform — web, mobile native,
backend, rider, merchant/POS, reviews, internal tools — in parallel with the real one, so agents can
dogfood and diagnose the bugs that production makes impossible to see: payment callbacks, dispatch
assignment, promo cutoffs, settlement rollovers, push delivery, long-running device degradation.

Two facts shape the whole design:

1. **Production is the wrong place to debug.** Logs are sampled or off, there is no cross-service
   trace, a run cannot be replayed, and changing anything to observe it puts real money and real
   users at risk. The missing capability is a debug plane, not a second app.
2. **There is no access to the Lineman Wongnai codebase or infrastructure.** Anything built here
   must therefore split into a transferable architecture (the harness, the debug plane, the
   invariants) and a self-built system (`delivery-sim`) that proves the harness works.

The bugs that matter share four structures, and fidelity is judged against them, not against a
feature list:

- a money state machine driven by asynchronous PSP callbacks (timeout, duplicate, out-of-order,
  ambiguous success, refund, settlement);
- assignment against a physical world, where an actor (rider, merchant) can disappear mid-flow;
- per-merchant configuration that changes during the day (menu, stock, open/closed, promo);
- several clients observing one order at different times (customer, rider, merchant, admin).

## Decision

### D1. Three worlds, one artifact, separated by identity and config

| World | Data | What an agent may do | Used for |
| --- | --- | --- | --- |
| W0 prod (canary) | real | internal canary accounts only; shadow replay read-only | final fidelity check |
| W1 mirror (staging) | masked or synthetic, prod-shaped topology | full dogfooding | pre-release |
| W2 sim | synthetic, deterministic, virtual clock | chaos and regression | nightly CI |

Hard rules:

1. Same image and config schema in all three worlds. Behaviour differs only through flags that
   receive `world_id` in their evaluation context.
2. `world_id`, `scenario_id`, `actor_id` and `step_id` propagate end to end: HTTP baggage, message
   headers, job metadata, and a nullable DB `origin` column defaulting to `real`.
3. No production PII and no production secret ever enters W1 or W2. Sim credentials cannot reach a
   production endpoint (separate service accounts, egress denied by default).
4. Agents never operate a real user account in W0. Only internal canary accounts, with outbound
   notifications and payments routed to sinks or neutral settlement.
5. Every state-changing action has an audit event, in every world.

### D2. The debug plane is the deliverable, not the simulator

A simulator that fires events and observes `200 OK` reproduces nothing. The value is in:

1. **One trace context across the whole path** — client → API → event bus → worker → PSP callback.
2. **Record and replay** — request, events, clock, RNG seed and config snapshot stored per step;
   replay must be deterministic, which forbids reading the wall clock.
3. **A fault catalog** — duplicate, out-of-order and delayed events; clock skew, timezone and DST;
   midnight rollover; partial failure where a timeout actually succeeded; retry storms and
   backpressure; a dependency down for 30 seconds.
4. **Per-step flag and config snapshot**, or a replay cannot be trusted.
5. **One artifact bundle per finding** — trace, log, state diff, and screenshot or video where a UI
   is involved.
6. **Minimization** — reduce a reproducing scenario to the fewest steps that still reproduce.
7. **Oracles before scenarios.** Money conservation, legal state transitions, no double charge, one
   active rider per order, no negative inventory, no order that dies without an owner. Agents report
   symptoms; oracles catch silent corruption.

### D3. Ops parity is a mutation contract, not an admin UI mirror

Split the tools into three layers and sync only the first:

| Layer | Example | In sim? | How |
| --- | --- | --- | --- |
| Writes state (control plane) | refund, order status change, reassign rider, promo edit, open/close store, force settle | **yes** | the same named command, the same permission, the same audit event |
| Read-only | dashboard, BI, log viewer | no | publish the same metric/log/audit schema; agents read the API |
| Off-screen human work | phone call to the store, POS terminal, back-office spreadsheet | no | model the *effect* as an event, or let a bot play the ops person |

Reasons: an ops hand-edit is a bug source agents will hit constantly ("ops refunded, then the
webhook arrived"), and a UI mirror rots within two or three months.

A mutation registry lists every command with its input schema, permission, audit payload and state
effect. A weekly gate compares the registry against production audit logs: a command used in
production but missing from sim is a parity failure and opens an issue; a command in sim that
production never uses is dead weight.

### D4. Build `delivery-sim` as its own repository

Do not extend FonTokMai into it. FonTokMai is one vertical with no money, no multi-tenant store
config, no dispatch and no inventory; bending it into a delivery platform means inventing about 80%
of a new system inside a live product. FonTokMai's role is the **first real system the harness is
mounted on** (W1), after the synthetic sim proves the harness.

`delivery-sim` scope for the first slice (Food only):

- order lifecycle with promo and pricing;
- dispatch: match, ETA, accept/reject/timeout/reassign, rider offline;
- merchant and menu with simple stock, prep time, open/closed, POS simulator;
- payment and ledger over a PSP sandbox (timeout, duplicate callback, partial capture, refund,
  settlement file);
- admin control plane from D3;
- three genuinely different clients: web customer, rider PWA, admin console. Native builds come
  later, only if the pilot proves they pay for themselves.

Review, inventory depth, and the Transport and Mart verticals are explicitly deferred: they add
surface, not new failure classes.

Estimated size: 6–10 weeks for a team of two or three, or 3–4 weeks for a cut-down slice (one order
flow, one dispatch, fake PSP, web customer, rider PWA, admin).

### D5. Notifications and device failure split into two classes

**Class A — delivery and routing — can be simulated completely:** dropped push, dead or rotated
token, TTL expiry while queued, `collapse_key` merging two orders into one, normal priority held by
Doze, silent-push throttling, a socket that looks connected but is half-open across a Wi-Fi/4G
switch, reconnect replay that duplicates or loses, provider outage, router sending to the wrong
store.

**Class B — device resource — cannot be produced by a mock.** "Background processes go wrong after
running for hours" is accumulated state, not an event. The real app must run; only the environment
around it (network, clock, world, provider) is simulated. An OEM killer's *symptom* can be staged;
its *cause* cannot, because Xiaomi and Huawei expose no API for it.

Four checkpoints, not one: server sent → provider accepted → **device received** → app or human
responded. The third is the one everyone omits, and it is exactly why production debugging fails:
"the phone never got it" and "the person did not tap" are indistinguishable. A **receipt beacon** in
the debug build, reporting `messageId` and app state, is the single highest-value instrument; it is
used in sim and sampled in production.

Push has two lanes. The **mock lane** is the default: deterministic, quota-free, and able to force
every fault above. The **real lane** (Firebase plus APNs to an emulator with Play services or a real
device) is realistic but neither forcible nor replayable. A **parity test** runs the same scenario
through both and compares the first two checkpoints; when they disagree, the mock is fixed before it
is trusted again. A mock never calibrated against the real lane is a guess.

Oracles measure the end-to-end requirement — "the store responds within X seconds, by any path" —
not "a push returned 200". With push fully disabled the system must still work through polling; an
order nobody answers must escalate rather than vanish; an accept that arrives after reassignment must
be rejected.

Smallest useful pilot: one store on a real low-to-mid-range Android device, one rider (emulator for
the matrix, real device for Doze and OEM killers), six scenarios across two profiles, a three-to-four
hour soak with PSS and socket counts that must not grow monotonically. iOS is out of the first
round: the complaints are Android, and its background rules are stricter.

### D6. Fidelity and load: the mock must be calibrated, and data volume is the gate

Mock is the main lane; the real lane is the calibration. Results from the two are compared on
defined checkpoints, and a disagreement blocks further mock-based conclusions.

For schema, index and promotion-traffic bugs the dividing line is **data volume and traffic shape,
not code**:

- **Catchable:** migrations (run on a prod-shaped copy, then run the N-1 application against it —
  the highest-value single test here), missing index or N+1, pool exhaustion, lock contention, cache
  stampede, frontend render storms.
- **Not catchable:** the absolute "production falls over at N requests per second" number (sim has
  no real CDN, load balancer, quota or autoscaler), bugs triggered by the real data distribution,
  and query plans that differ on small tables.

Conditions that decide whether any of this works: seed millions of rows with real cardinality and
clustered hot keys; shape the load like a promotion (10–100× in 30 seconds with retry
amplification), not uniform high frequency; make the oracle a latency and cost budget, not just
correctness. A CI rule that flags a full scan on a table above a row threshold closes the "forgot the
index" hole cheaply, before any traffic exists.

### D7. The Google review window is pre-distribution test time

The review gate is distribution, not testing. A build waiting for review can be installed on test
devices and emulators directly from the CI artifact with the same key.

Immediately available while waiting: all server-side work (backend, dispatch, PSP, admin,
notification decisions), three-to-four hour soaks, load tests, migration dry runs, and the full
regression pass. Three to 24 hours is enough to **run**, not to **write** new scenarios: the scenario
library and the parity harness must exist before the first submission.

Caveat: Play App Signing re-signing, split APKs and staged rollout make a sideloaded build differ
from what users receive. Results are labelled `pre-distribution` until a real rollout.

### D8. Do not simulate CDN, DNS or load balancer components

Re-implementing them faithfully is impossible (anycast, points of presence, TLS chains, cloud quota,
autoscaling), and the fake yields false confidence. The failures that hurt live at the boundary:
wrong or slow DNS, an expiring certificate, a stale CDN cache after deploy, health-check flapping
during a deploy, a WAF 429 feeding a retry loop, an MTU blackhole.

The method is: real components in staging (or ACME staging), faults injected at the boundary with a
proxy, `netem` or chaos tooling, and invariants asserted in the application — timeout and retry
budget, idempotency, circuit breaker, degraded mode. Tests worth having: serve with the CDN removed
in degraded mode; lose half the fleet without exhausting the error budget; alert 30 days before a
certificate expires. Priority is phase 3, below money, order and notification.

## Card index

| Card | Owns |
| --- | --- |
| [#143](https://gitlab.com/oatricedev/openbot/-/work_items/143) | Epic: the three worlds, minimum components, pilot gate |
| [#137](https://gitlab.com/oatricedev/openbot/-/work_items/137) | Debug plane: trace, record-replay, fault catalog, oracles |
| [#138](https://gitlab.com/oatricedev/openbot/-/work_items/138) | Ops control plane parity: mutation registry, weekly audit gate |
| [#139](https://gitlab.com/oatricedev/openbot/-/work_items/139) | `delivery-sim`: order, dispatch, POS, PSP, admin |
| [#140](https://gitlab.com/oatricedev/openbot/-/work_items/140) | Notification and device failure plane, receipt beacon, two push lanes |
| [#141](https://gitlab.com/oatricedev/openbot/-/work_items/141) | Fidelity, load and the review window |
| [#142](https://gitlab.com/oatricedev/openbot/-/work_items/142) | Internet and cloud edge failures |

## Rollout

| Phase | Content | Exit gate |
| --- | --- | --- |
| 0 | Oracles, scenario spec format, trace and replay skeleton | A fault that has no guard is caught by an oracle |
| 1 | `delivery-sim` first slice, W2 only | Scenarios run nightly in CI; one real bug class reproduces |
| 2 | Notification and device plane, W1 mirror, real push lane | Mock/real parity report with a stated tolerance |
| 3 | Edge faults, load shape, prod canary accounts in W0 | Degraded-mode tests pass; canary writes audited |

Each phase sits behind a platform flag with a per-scenario kill switch. Rolling back means disabling
the world controller, revoking sim service accounts and stopping scenario jobs; W0 needs no data
repair because canary rows are tagged and purged by a separate, owner-approved job.

## Pilot and stop rule

One vertical (Food: order → dispatch → deliver → review), three scenarios: happy path; PSP timeout
with rider cancel and retry; promo cutoff at midnight with a duplicate webhook. Four to six weeks.

Gate: at least five P2-or-worse bugs that manual QA missed; replay success at least 90%; false
positives at most 20%; median time-to-diagnose under 30 minutes; ops mutation coverage complete for
commands used weekly or more in production. Below the gate, stop or narrow to one scenario class —
do not expand scope.

## Consequences

**Gains.** Reproducible findings with a trace bundle attached; a scenario library that becomes the
regression suite; parity gates that keep the mock honest and the ops surface complete; a cheap
index-guard that works before traffic exists; a harness that can be mounted on the next real system
without rewriting it.

**Costs.** A scenario library and parity harness must exist before the first app submission. Seeded
prod-shaped data, a shaped load generator and a device farm are ongoing costs. Determinism is an
engineering constraint that leaks into application code: no wall-clock reads, no unseeded randomness
in paths a scenario touches.

**Risks.** Sim/prod drift; false confidence from an uncalibrated mock; flaky and expensive runs;
privacy, answered by never letting production PII into W1/W2; iOS background limits, documented
rather than pretended. A mock will never prove OEM-killer or Doze timing.

**Non-goals.** Re-implementing cloud components; all three verticals; real payments; full native
builds in the first phase; mirroring admin screens.

**Reversal.** The cards can be closed and `delivery-sim` is a separate repository, so abandoning the
programme leaves no production surface behind. W0 canary accounts and `origin` tagging are the only
prod-side artifacts, and both are removable without data repair.

## Not verified

- Lineman's staging isolation: separate project, Kafka, device farm — unknown, and the tech lead must
  confirm before phase 1.
- The number and permissions of production admin tools; the weekly-gate threshold and command list
  must come from their audit log, not an estimate.
- The real OEM mix for stores and riders, and the size of the device farm.
- The real promotion traffic shape (burst factor, hot-key ratio) and the data distributions that
  trigger the bugs being hunted.
- Whether the POS and rider apps already ship a receipt beacon or a polling fallback; if they do,
  this work halves.
- Which CDN and load balancer are in use, whether the platform is multi-region, and whether
  certificates rotate automatically; the phase-3 test set changes with the answers.
