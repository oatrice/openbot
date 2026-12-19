#!/usr/bin/env bash
# OpenBot ops guest runner.
#
# Polls one metadata slot for a fixed command written by the ops gateway and
# runs it. There is no shell input, no argument passing, and no free text. The
# accepted canonical form is exactly
#   {"id":"<id>","action":"diag|logs|prune|restart","target":"<target>"}
# with that key order and no extra characters. During the rolling update the
# old two-key form {"id":"<id>","action":"diag|prune"} is also accepted; the new
# gateway never sends it.
#
# `target` only selects a case branch. Every command is a literal string in
# that branch, so request content never reaches a shell.
#
# Installed on the VM as a systemd timer (see ops-agent.service/ops-agent.timer).

set -euo pipefail

METADATA_URL="${OPS_AGENT_METADATA_URL:-http://metadata.google.internal/computeMetadata/v1/instance/attributes/ops-command}"
STATE_DIR="${OPS_AGENT_STATE_DIR:-/var/lib/openbot-ops-agent}"
RUN_IDS_FILE="$STATE_DIR/run-ids"
LOG_LINES="${OPS_AGENT_LOG_LINES:-200}"
RESTART_WAIT="${OPS_AGENT_RESTART_WAIT_SECONDS:-30}"
POLL_SECONDS="${OPS_AGENT_POLL_SECONDS:-1}"

raw="$(curl -fsS --max-time 5 -H 'Metadata-Flavor: Google' "$METADATA_URL" 2>/dev/null || true)"
[[ -n "$raw" ]] || exit 0

if [[ "$raw" =~ ^\{\"id\":\"([a-z0-9-]{1,64})\",\"action\":\"(diag|logs|prune|restart)\",\"target\":\"([a-z0-9-]{1,32})\"\}$ ]]; then
  id="${BASH_REMATCH[1]}"
  action="${BASH_REMATCH[2]}"
  target="${BASH_REMATCH[3]}"
elif [[ "$raw" =~ ^\{\"id\":\"([a-z0-9-]{1,64})\",\"action\":\"(diag|prune)\"\}$ ]]; then
  # Rollout compatibility only; removed in the next release.
  id="${BASH_REMATCH[1]}"
  action="${BASH_REMATCH[2]}"
  target="-"
else
  echo "OPS_AGENT rejected malformed command: ${raw:0:120}"
  exit 0
fi

reject() {
  echo "OPS_AGENT rejected command: action=$action target=$target"
  exit 0
}

# Fixed service registry. The name selects a branch; it is never interpolated
# into a command. Adding a service is a code change plus review.
service_known() {
  case "$1" in
    openbot | cloudflared) return 0 ;;
    *) return 1 ;;
  esac
}

service_status() {
  case "$1" in
    openbot) docker inspect -f '{{.State.Status}}' openbot 2>/dev/null || echo "missing" ;;
    cloudflared) systemctl is-active cloudflared 2>/dev/null || true ;;
  esac
}

service_active() {
  case "$1" in
    openbot) [[ "$(docker inspect -f '{{.State.Status}}' openbot 2>/dev/null)" == "running" ]] ;;
    cloudflared) [[ "$(systemctl is-active cloudflared 2>/dev/null)" == "active" ]] ;;
  esac
}

service_logs() {
  case "$1" in
    openbot) docker logs --tail "$LOG_LINES" openbot 2>&1 ;;
    cloudflared) journalctl -u cloudflared -n "$LOG_LINES" --no-pager 2>&1 ;;
  esac
}

service_restart() {
  case "$1" in
    openbot) docker restart openbot ;;
    cloudflared) systemctl restart cloudflared ;;
  esac
}

case "$action" in
  diag | prune) [[ "$target" == "-" ]] || reject ;;
  logs | restart) service_known "$target" || reject ;;
  *) reject ;;
esac

mkdir -p "$STATE_DIR"
touch "$RUN_IDS_FILE"
# Serialize runs where flock exists (the VM is Linux); a second overlapping
# run exits instead of racing on the id file. Tests on macOS skip this.
if command -v flock >/dev/null 2>&1; then
  exec 9>"$STATE_DIR/run-ids.lock"
  flock -n 9 || exit 0
fi
# Each id runs at most once, even if the slot is set back to an older value.
if grep -qxF "$id" "$RUN_IDS_FILE"; then
  exit 0
fi
# Marked before running: a command that dies halfway is not retried forever.
printf '%s\n' "$id" >>"$RUN_IDS_FILE"
if [[ "$(wc -l <"$RUN_IDS_FILE")" -gt 1000 ]]; then
  tail -n 1000 "$RUN_IDS_FILE" >"$RUN_IDS_FILE.tmp" && mv "$RUN_IDS_FILE.tmp" "$RUN_IDS_FILE"
fi

# Prefix every line with the id so the gateway can read the output back from
# Cloud Logging by correlation id.
emit() {
  local line
  while IFS= read -r line; do
    printf '[%s] %s\n' "$id" "$line"
  done
}

echo "OPS_RESULT id=$id action=$action start"
case "$action" in
  diag)
    {
      df -h
      docker system df
      docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
    } 2>&1 | emit || true
    ;;
  prune)
    {
      echo "--- docker system df before"
      docker system df
      docker image prune -f
      docker builder prune -f --filter until=168h
      echo "--- docker system df after"
      docker system df
    } 2>&1 | emit || true
    ;;
  logs)
    service_logs "$target" | emit || true
    ;;
  restart)
    before="$(service_status "$target")"
    restart_failed=0
    if restart_output="$(service_restart "$target" 2>&1)"; then
      [[ -z "$restart_output" ]] || printf '%s\n' "$restart_output" | emit
    else
      restart_failed=1
      printf '%s\n' "restart failed: $restart_output" | emit
    fi
    waited=0
    # A failed restart is reported at once instead of waiting out the timeout.
    while ((restart_failed == 0 && waited < RESTART_WAIT)); do
      service_active "$target" && break
      sleep "$POLL_SECONDS"
      waited=$((waited + (POLL_SECONDS > 0 ? POLL_SECONDS : 1)))
    done
    after="$(service_status "$target")"
    printf 'OPS_RESULT id=%s restart service=%s before=%s after=%s failed=%s\n' \
      "$id" "$target" "$before" "$after" "$restart_failed"
    ;;
esac
echo "OPS_RESULT id=$id done"
