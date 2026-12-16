#!/usr/bin/env bash
# OpenBot ops guest runner.
#
# Polls one metadata slot for a fixed command written by the ops gateway and
# runs it. There is no shell input, no argument passing, and no free text: the
# only accepted forms are exactly
#   {"id":"<id>","action":"diag"}
#   {"id":"<id>","action":"prune"}
# Anything else is refused. Each id runs at most once.
#
# Installed on the VM as a systemd timer (see ops-agent.service/ops-agent.timer).

set -euo pipefail

METADATA_URL="${OPS_AGENT_METADATA_URL:-http://metadata.google.internal/computeMetadata/v1/instance/attributes/ops-command}"
STATE_DIR="${OPS_AGENT_STATE_DIR:-/var/lib/openbot-ops-agent}"
LAST_ID_FILE="$STATE_DIR/last-id"

raw="$(curl -fsS --max-time 5 -H 'Metadata-Flavor: Google' "$METADATA_URL" 2>/dev/null || true)"
[[ -n "$raw" ]] || exit 0

if [[ ! "$raw" =~ ^\{\"id\":\"([a-z0-9-]{1,64})\",\"action\":\"(diag|prune)\"\}$ ]]; then
  echo "OPS_AGENT rejected malformed command: ${raw:0:120}"
  exit 0
fi
id="${BASH_REMATCH[1]}"
action="${BASH_REMATCH[2]}"

mkdir -p "$STATE_DIR"
last="$(cat "$LAST_ID_FILE" 2>/dev/null || true)"
[[ "$id" == "$last" ]] && exit 0
# Marked before running: a command that dies halfway is not retried forever.
printf '%s\n' "$id" >"$LAST_ID_FILE"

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
    docker image prune -f 2>&1 | emit || true
    ;;
esac
echo "OPS_RESULT id=$id done"
