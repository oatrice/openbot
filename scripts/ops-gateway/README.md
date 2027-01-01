# ops gateway

A small Cloud Run service that lets the OpenBot agent on the production VM and the
Ops VM remote-hands agent run a fixed set of operations, without a shell and
without a direct cloud identity on either VM.

The agent calls one endpoint. Cloud Run checks IAM before the request reaches this
service. The service maps the request to one allowlisted Compute or Logging call.

## Actions

| Action | Calls | Reversible |
| --- | --- | --- |
| `status` | `instances.get` | read only |
| `snapshot` | `disks.createSnapshot` on the boot disk | yes |
| `stop` | `instances.stop` | yes |
| `start` | `instances.start` | yes |
| `restart` | `stop`, wait for `TERMINATED`, `start`, wait for `RUNNING` | yes |
| `logs` | `entries:list` filtered to the instance | read only |
| `diag` | `instances.setMetadata` + guest runner (`df -h`, `docker system df`, `docker ps`) + `entries:list` | read only on the VM |
| `prune` | `instances.setMetadata` + guest runner (`docker image prune -f`, `docker builder prune -f --filter until=168h`) + `entries:list` | removes unused images and build cache older than 7 days |
| `service-logs` | `instances.setMetadata` + guest runner (`docker logs` or `journalctl` for one named service) + `entries:list` | read only |
| `service-restart` | `instances.setMetadata` + guest runner (`docker restart` or `systemctl restart` for one named service) + `entries:list` | yes, but it interrupts the service |
| `update-openbot-app-asar` | `instances.setMetadata` + guest runner (pinned release id + sha256 + version; backup, verify, docker cp, post-check; fail closed) + `entries:list` | yes, via backup restore (no data deletion) |

There is no delete, no IAM, no billing, no firewall, and no free-form command. A
stolen prompt can create snapshots, restart the VM, prune unused images, or
restart one allowlisted service, up to the rate limits; it cannot remove
volumes, containers or data, and it cannot open a shell.

## Request

```bash
curl -sS -X POST "$GATEWAY_URL/v1/act" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"action":"status"}'
```

From the production VM the token comes from the metadata server:

```bash
ID_TOKEN=$(curl -sS -H 'Metadata-Flavor: Google' \
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=$GATEWAY_URL")
```

Every action accepts an optional `instance` field. When it is absent the request
targets `OPS_INSTANCE`. When it is present it must name one of `OPS_INSTANCES`
(comma-separated instance names, all in `OPS_ZONE`); anything else gets 400.

| Action | Body |
| --- | --- |
| `status` | `{}` or `{"instance":"openbot-build-oat3"}` |
| `snapshot` | `{"label":"pre-deploy"}` — `^[a-z0-9][a-z0-9-]{0,39}$`, defaults to `manual` |
| `stop` / `start` / `restart` | `{}` or `{"instance":"..."}` |
| `logs` | `{"lines":100}` — 1 to `OPS_MAX_LOG_LINES` (500) |
| `diag` / `prune` | `{}` or `{"instance":"..."}` — output comes back in `output` |
| `service-logs` | `{"service":"openbot"}` — one of `OPS_SERVICES` |
| `service-restart` | `{"service":"openbot","actor":"oat","reason":"stuck queue","ref":"#21"}` |

Every result carries `target`, the instance name the action ran against.

### Two-step restart

`service-restart` needs `actor`, `reason` and `ref` (each 1-80 chars,
`^[A-Za-z0-9 ._#/-]+$`). The first call without `approvalId` does not restart
anything: it returns a random single-use `approvalId`, a summary and an expiry
(5 minutes). The second call with that `approvalId` executes once and returns the
service status `before` and `after`. The approval request and the confirm call
have separate rate limits (`service-restart-approval` and `service-restart`), so
a flood of first calls cannot block a confirm call that already has an id, and a
rate-limited call does not use up the id. A metadata conflict (HTTP 409 or 412)
on the confirm call keeps the id for a retry, because no command reached the VM. The
id is bound to the action, target, service and the same `actor`, `reason` and
`ref`, so the second call must repeat them. A restart that fails on the VM
returns an error instead of a success status, and a result without an explicit
`failed=0` also counts as an error.

This is a speed bump, not proof that a human approved: a caller that can make the
first call can make the second. Human approval stays in the owner chat. The
`actor`, `reason` and `ref` fields are attribution, not authentication; Cloud Run
IAM logs remain the authoritative caller identity.

`GET /healthz` returns `{"ok":true}` and needs no body. On a `run.app` domain the
frontend answers `/healthz` itself with 404 before the request reaches the
container, so use `POST /v1/act` with `{"action":"status"}` as the readiness
probe. `/healthz/` and every other path do reach the container.

## Configuration

| Variable | Meaning |
| --- | --- |
| `OPS_PROJECT` | project id, required |
| `OPS_ZONE` | zone, required |
| `OPS_INSTANCE` | default instance name, required |
| `OPS_INSTANCES` | comma-separated allowlist of target instance names. Defaults to `OPS_INSTANCE`. All must be in `OPS_ZONE`. |
| `OPS_INSTANCE_ACTIONS` | per-instance action allowlist, e.g. `openbot-vm=status,logs,diag,service-logs;openbot-build-oat3=status,logs,diag`. An instance that the explicit config does not name allows nothing (fail closed). Unknown instance or action names fail startup. When unset, legacy behavior is kept and the default instance gets every action. |
| `OPS_SERVICES` | comma-separated service names for `service-logs` and `service-restart`. Default `openbot,cloudflared`. The guest runner hard-codes the same names. |
| `OPS_WRITE_ENABLED` | `true` enables `snapshot`, `stop`, `start`, `restart`, `diag`, `prune`, `service-logs`, `service-restart`. Default `false`. |

Writes default off so a misconfigured deploy cannot restart production.

## Guest commands (`diag`, `prune`, `service-logs`, `service-restart`)

The gateway runs on Cloud Run and talks to the GCP API only, so it cannot read
disk or Docker state inside the VM. Instead it writes one instance metadata slot
(`ops-command`) with a fixed command, and a guest runner on the VM polls that
slot, runs hard-coded commands, and prints the output to the journal (which the
Ops Agent ships to Cloud Logging). The gateway reads the output back by the
correlation id and then clears the slot.

- The slot is exactly
  `{"id":"<id>","action":"diag|logs|prune|restart","target":"<target>"}` with that
  key order. The guest runner rejects anything else and runs each id at most once.
  During a rolling update it also accepts the old `{"id","action":"diag|prune"}`
  form; the new gateway never sends it. Deploy the guest first, then the gateway.
- `target` only selects a fixed case branch. Every command is a literal string in
  that branch, so request content never reaches a shell.
- Service registry (one branch per name): `openbot` is the Docker container
  (`docker inspect`, `docker logs`, `docker restart`); `cloudflared` is the
  systemd unit (`systemctl is-active`, `journalctl -u`, `systemctl restart`).
  Adding a service is a code change plus review.
- `prune` is only `docker image prune -f` and
  `docker builder prune -f --filter until=168h`, with `docker system df` before
  and after. It never runs `docker system prune`, `-a`, or removes containers or
  volumes.
- All four actions write metadata, so all stay behind `OPS_WRITE_ENABLED`.
- Service logs may contain sensitive text (tokens can appear in application
  logs). The line count is capped, and access is limited to authorized invokers,
  but the output is not redacted. Treat it as sensitive.

Install on the VM (needs root and Docker access):

```bash
sudo install -m 0755 scripts/ops-gateway/guest/ops-agent.sh /usr/local/bin/openbot-ops-agent
sudo install -m 0644 scripts/ops-gateway/guest/ops-agent.service /etc/systemd/system/ops-agent.service
sudo install -m 0644 scripts/ops-gateway/guest/ops-agent.timer /etc/systemd/system/ops-agent.timer
sudo systemctl daemon-reload
sudo systemctl enable --now ops-agent.timer
```

The gateway service account also needs `compute.instances.setMetadata` on the
target instance **and** `roles/iam.serviceAccountUser` on the target VM's
service account before live use (without `serviceAccountUser`, GCP rejects
`setMetadata` with `SERVICE_ACCOUNT_ACCESS_DENIED`; note that `server.ts` does
not currently surface async `setMetadata` operation errors before polling logs,
so that denial appears as a 180s HTTP 502 timeout).

## Limits

In-memory, per hour: `status` 120, `logs` 60, `snapshot` 4, `stop` 2, `start` 2,
`restart` 2, `diag` 12, `prune` 2, `service-logs` 30, `service-restart` 2,
`service-restart-approval` 3. The
counters live in the process, so deploy with `--max-instances=1` and
`--concurrency=1`. If the service scales out, the effective limit multiplies.
Counters reset when the service restarts, so treat the limit as a guardrail, not
a hard quota.

## Deploy

`deploy.sh` prints every command and refuses to run without both an explicit
`OPS_PROJECT` env var (no silent default project) and `--yes`. Moved to
`project-83b56f6f-af7d-4907-8ec` (`asia-southeast1`,
`https://ops-gateway-47g3b5xnsa-as.a.run.app`, verified 2027-01-01).

1. Create the service account and the custom role (`OPS_PROJECT=... ./deploy.sh roles --yes`).
2. Build and deploy the service with writes off (`OPS_PROJECT=... ./deploy.sh deploy --yes`).
3. Grant `roles/run.invoker` to the VM and Ops agent service accounts plus `roles/iam.serviceAccountUser` on the target VM SA to the gateway SA (`OPS_PROJECT=... ./deploy.sh grant --yes`). No direct `compute.instances.reset`/`stop` permission is granted to the Ops VM.
4. Smoke test from the VM (`OPS_PROJECT=... ./deploy.sh smoke --yes`).
5. Turn writes on with `gcloud run services update ... --update-env-vars OPS_WRITE_ENABLED=true`.
   `--set-env-vars` would drop `OPS_PROJECT`, `OPS_ZONE` and `OPS_INSTANCE`.

## Kill switch

```bash
gcloud run services update ops-gateway --region asia-southeast1 \
  --update-env-vars OPS_WRITE_ENABLED=false
```

The next request is refused with 403. No redeploy and no VM change.

## Rollback

1. Set `OPS_WRITE_ENABLED=false`.
2. Delete the service: `gcloud run services delete ops-gateway --region asia-southeast1`.
3. Delete the custom role when it is no longer used.

The production VM keeps its current scopes throughout, so no reboot and no IAM
change is needed to revert.

## Audit

Every request writes one JSON line to stdout:

```json
{"kind":"ops-gateway","commandId":"prune-abc123","action":"prune","target":"openbot-vm","service":"","actor":"","reason":"","ref":"","method":"POST","ok":true,"status":200,"ms":412}
```

`commandId` is the guest command id when the action used the guest runner,
otherwise a request id. `actor`, `reason` and `ref` are recorded as `""` when
absent. No token or secret is logged. Cloud Run keeps these lines in Cloud
Logging.

## Tests

`bun test scripts/ops-gateway` — or `bunx vitest run scripts/ops-gateway`.
`bash scripts/ops-gateway/guest/ops-agent.test.sh` covers the guest runner (no Docker,
systemd or metadata server needed).

The suite covers the action allowlist (no destructive action), per-instance and
service allowlists, input validation, the hourly limiter, snapshot naming,
upstream payload parsing, the write-disabled path, restart ordering, rate
limiting before any API call, the approval ledger, the guest command loop
(canonical payload, output correlation, timeout, bounded prune, service restart
before/after), metadata conflict mapping, the audit fields, and the proposed IAM
role having no forbidden permission.

## Authorized invokers (updated 2027-01-01)

| Invoker | Who | Purpose |
| --- | --- | --- |
| `openbot-vm@project-83b56f6f-af7d-4907-8ec.iam.gserviceaccount.com` | agent on the production VM (`openbot-vm`) | status / snapshot / logs / restart from inside prod |
| `ops-agent@project-83b56f6f-af7d-4907-8ec.iam.gserviceaccount.com` | Ops VM remote-hands agent (`ops-vm`) | status / logs / diag, and `service-restart` or VM `restart` only after owner-assigned diagnosis, explicit owner request, and the restart gate (reason, actor, ref) |

The Ops VM keeps only read-only viewer roles on this project; its restart path is
this gateway alone. `iam-role.yaml` documents the proposed split: the Ops VM
service account needs only `run.routes.invoke`, and the Cloud Run gateway
service account holds `compute.instances.get`, `list` and `setMetadata`. The
`setMetadata` permission cannot be limited to the `ops-command` key, so it must
not sit on the Ops VM account. It is not applied; applying IAM is
a separate owner-approved change. To revoke the Ops VM path without touching the production
agent, remove just that binding:

```bash
gcloud run services remove-iam-policy-binding ops-gateway \
  --region asia-southeast1 --project project-83b56f6f-af7d-4907-8ec \
  --member=serviceAccount:ops-agent@project-83b56f6f-af7d-4907-8ec.iam.gserviceaccount.com \
  --role=roles/run.invoker
```