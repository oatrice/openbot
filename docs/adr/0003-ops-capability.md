# ADR 0003 — Where operations live: one command surface, no all-powerful identity

- Status: Accepted in part / built in part. The gateway (#66) went live on 2026-12-07;
  #67 and #68 remain open. On 2026-12-11 `ops-agent@openbot-ops-2026.iam.gserviceaccount.com`
  (Ops VM remote hands) was granted `roles/run.invoker` on the gateway only, so the
  Ops VM can call the fixed `restart` action under the #51 gate. No direct
  reset/stop permission was granted to the Ops VM.
- Date: 2026-12-07
- Decider: owner (board), drafted by Advisor (OatRice)

## Context

The owner wants to issue work from one place (the agent on GCE) instead of switching between the
MacBook and the server. Two risks were named: the server is a single point of failure, and a
prompt injection or jailbreak must not be able to delete or reconfigure GCP.

Facts verified on 2026-12-07 from the running container:

| Check | Result |
| --- | --- |
| Metadata server reachable | yes |
| Attached service account | `openbot-vm@openbot-prod-2026.iam.gserviceaccount.com` |
| Token scopes | `devstorage.read_write`, `logging.write`, `monitoring.write` |
| Compute API call with that token | `403 insufficient authentication scopes` |

So the missing piece is not a machine with `gcloud`; it is an identity that may call compute, and
that identity is exactly what must not be all-powerful.

Existing pieces:

- `oatricedev/ops` is the operational source of truth: restart gate, runbooks, policy.
- #39 describes an `openbot-ops` VM as a **human** interactive workstation replacing flaky Cloud
  Shell. It is deliberately deferred until the cutover drill completes. Its purpose is not agent
  automation.
- The 2026-12-06 proposal recommended deferring that VM and named the real top risk: the new
  project had no production snapshot.

## Options considered

1. **Grant `cloud-platform` to the production VM and install `gcloud`.** One stolen prompt equals
   the instance SA, which today would be broad.
2. **A narrow ops gateway** with a fixed action set, invoked by the agent.
3. **A separate ops VM used by the agent as a proxy shell.**
4. **CI job with Workload Identity Federation** as an alternative execution path.

## Decision

1. **One command surface: the chat.** The owner issues work where they already talk to the agent.
2. **The agent never receives a cloud shell.** It calls a gateway with four fixed actions:
   `status`, `snapshot`, `restart`, `logs`. There is no delete, no IAM, no billing, no firewall.
3. **The gateway runs on Cloud Run** with its own service account limited to get/start/stop,
   snapshot creation and log read. It survives the production VM being down, which is what makes
   `restart` useful at all.
4. **Destructive actions stay human**: deleting instances, changing IAM, billing or firewall, and
   moving projects. They run from the Mac or the #39 ops VM, never through the agent.
5. **#39 stays deferred and, if built, serves people only.** It is not the agent's execution path.
6. **`oatricedev/ops` holds the runbooks and policy** for both paths, so an incident has one place
   to read.
7. **Prevention is part of the design**, not a follow-up: snapshot schedule, synthetic checks, SLO,
   and a monthly restore drill.

## Consequences

- A fully jailbroken agent can create snapshots and restart the VM. It cannot delete the VM, change
  IAM, or touch billing. Rate limits and alerts cap even that.
- One more small service to own, with no host to patch, and near-zero cost while idle.
- The owner keeps destructive power, which is the point: those actions are rare and irreversible.
- If the gateway is down, operations fall back to the MacBook, and the runbook must be good enough
  to follow without the agent.

## Rejected options

- **`cloud-platform` scope plus `gcloud` on the production VM**: requires a reboot to change scopes,
  and leaves the production host one stolen prompt away from deleting itself.
- **Ops VM as the agent's proxy shell**: it does not solve the identity problem (a write-capable SA
  on that VM can still delete production); it adds a host, a key and a monthly cost.
- **CI job with WIF**: kept as a fallback for scheduled work, but a pipeline queue is the wrong path
  for "restart it now".

## Rollback

Nothing is built yet. If the gateway ships: disable it with its kill switch, then delete the Cloud
Run service. The production VM keeps its current scopes throughout, so no reboot and no IAM change
is required to revert. ADR 0002 and the control-plane tables are unaffected.

## Open questions

- Whether the owner wants a synchronous gateway or is content with a manual snapshot button.
- Who owns patching the gateway image.
- Cost: Cloud Run idle is near zero; the security value does not depend on the paid tier.