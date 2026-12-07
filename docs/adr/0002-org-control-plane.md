# ADR 0002 — Org control plane: tables are the truth, the board is a mirror

- Status: Proposed. Epic #65 and phases #57–#64 are open; no build has started.
- Date: 2026-12-07
- Decider: owner (board), drafted by Advisor (OatRice)

## Context

Measured on 2026-12-07 against the running org:

| Fact | Value |
| --- | --- |
| Agents | 94 |
| Agents with at least one routine | 3 |
| Routines org-wide | 13 (Advisor 10, Delivery Manager 2, Nova 1 inactive) |
| Routine flows (agent-to-agent links) | 0 |
| C-level / management agents with a standing routine | 0 |
| Shared DB tables | 2 (`standup_reports` 189 rows, `ops_reliability_metrics` 22 rows) |

The org has an org chart but no clock and no memory. Every request starts because the owner
types it, and the owner is also the router, the follow-up mechanism, and the record of what was
decided. That is the reported problem: even top-down delegation still leaves the owner arranging
small work.

## Options considered

1. **Board-first** — GitLab issues as the only tracker for everything.
2. **Table-first with a board mirror** — shared DB holds state; the board carries only items that
   need a repo artifact or an external commitment.
3. **Chat-first** — the status quo.

## Decision

1. **Tables are the source of truth** for tasks, decisions, commitments, bets and risks.
2. **The board is a mirror**, opt-in per item (`board=true`), for work with a deliverable in a repo
   or a promise to someone outside the org.
3. **One intake point** — a request becomes a task row with owner, due and definition of done
   before any work starts.
4. **Every layer gets a heartbeat** — managers and C-level have standing routines, so work
   descends without the owner starting it.
5. **The owner sees a one-page board pack** with five slots; everything else is exception-only.
6. **Gates are routines bound to status transitions**, not ad-hoc reviews by the owner.

## Why not board-first

- 94 agents writing to the GitLab API need 94 credentials or one shared credential; both are worse
  than the shared DB they already use.
- Routine runs every 10 minutes to daily would hit rate limits and add latency to every read.
- The board cannot answer aggregate questions the board pack needs (overdue count, open decisions,
  bets due for review) without paging through issues.
- A board has no place for a heartbeat; routines must live where agents run.

## Consequences

- The board stays readable: only work with a real artifact or an outside commitment appears there.
- Two stores exist, so sync is one-way by default, with a daily reconcile and an explicit rule for
  which side wins per field.
- Orgs stay separate: OatRice and In cats we trust have their own boards; personal and investment
  work never appears on a shared board.
- Routines become load-bearing. A silently failing manager routine makes the layer look autonomous
  while it is not, so a monthly control review is part of the design, not an extra.

## Rollback

Every phase is additive. Tables can be dropped, routines disabled one at a time, and no existing
table (`standup_reports`, `ops_reliability_metrics`) is migrated or altered. Nothing here changes
product code, the database schema of the app, or any API contract.

## Open questions

- Which org runs first (OatRice vs In cats we trust).
- Whether org operations keep living in `oatricedev/openbot` or move to a dedicated board. The
  bot token is a project member only, so a group-level board is not reachable today.
