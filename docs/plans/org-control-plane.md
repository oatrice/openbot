# Org control plane: PRD

Status: plan only. No build has started. Written 2026-12-07. Epic #65.

## 1. Problem

The org has 94 agents and an org chart, but almost no standing work:

- 13 routines across the whole org; only 3 agents have any.
- No routine flow links one agent's output to the next agent's input.
- No C-level or management agent has a routine, so nothing descends on its own.
- The shared database holds only standup reports and reliability metrics: no tasks, no decisions,
  no commitments, no bets, no risks.

The owner therefore does three jobs at once: route work, remember what was decided, and chase
what is late. Time that should go to vision, portfolio, capital, partners and risk goes to
arranging small work.

## 2. Who it is for

| Role | What they need |
| --- | --- |
| Owner (board) | Five things per week, not ninety-four. |
| C-level | Authority to decide, and a queue that arrives without being asked for. |
| Managers | A weekly clock and a list of their team's tasks with due dates. |
| Workers | A task with a definition of done, not a chat message. |

## 3. Goals

- **G1 Single intake.** One request in, one card out, with owner, due and definition of done.
- **G2 Heartbeat.** Every management layer has a standing routine; work descends without the owner.
- **G3 Exception-only visibility.** The owner reads one page and can decide; silence means normal.
- **G4 Durable memory.** Decisions, commitments, bets and risks survive sessions and are queryable.
- **G5 Gates.** Quality checks happen at status transitions, not in the owner's head.

## 4. Non-goals

- Replacing GitLab for code work, reviews or releases.
- Putting personal, investment or customer-identifying data on a shared board.
- Letting agents decide owner-only matters (money, hiring, external promises).
- Building a new UI or dashboard. Chat plus the board is enough for phase 1.

## 5. Success metrics

Baseline is measured in week 0, before any phase ships.

| Metric | Target |
| --- | --- |
| Owner time per week spent routing or assigning work | under 2 hours |
| Work assigned without the owner typing a request | over 70% |
| Overdue work nobody noticed | zero |
| Time to read the board pack | under 10 minutes |
| Items closed without a gate record | zero |

## 6. Scope by phase

| Phase | Card | Ships |
| --- | --- | --- |
| P0 | #57 | Five state tables and their conventions |
| P1 | #58 | Single intake with definition of done |
| P2 | #59 | Manager heartbeat for OatRice management |
| P3 | #60 | C-level weekly review and decision rights |
| P4 | #61 | One-page board pack and the standup → CEO → Advisor flow |
| P5 | #62 | Table to board sync, opt-in per item |
| P6 | #63 | QA, Red Team and CRA gates |
| P7 | #64 | Routine hygiene and the no-news rule |

P0 → P1 → P2 → P4 delivers most of the value; P3, P5, P6 and P7 follow.

## 7. Risks

| Risk | Mitigation |
| --- | --- |
| A routine fails silently and the layer looks autonomous | Monthly control review; every routine has an owner and a last-success check |
| Two sources of truth drift | One-way sync by default, daily reconcile, per-field winner documented |
| Agents message each other endlessly | No-news rule, message budget per layer, exception-only reports |
| Shared tables leak private data | No secrets, no customer PII, no prices or personal balances in shared tables |
| The owner keeps bypassing intake | Measure bypass rate in week 1; if high, fix the card quality, not the owner |

## 8. Open questions

- Which org goes first.
- Whether the control plane gets a dedicated board instead of living in `oatricedev/openbot`.
- Who holds `owner::devops` for these cards long term.
