#!/usr/bin/env bash
# OpenBot ops guest runner.
#
# Polls one metadata slot for a fixed command written by the ops gateway and
# runs it. There is no shell input, no argument passing, and no free text. The
# accepted canonical forms are:
#   {"id":"<id>","action":"diag|logs|prune|restart","target":"<target>"}
#   {"id":"<id>","action":"update-app-asar","target":"openbot","releaseId":"...","sha256":"...","version":"..."}
# with fixed key order and no extra characters. During the rolling update the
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

RELEASE_ID_RE='^release-[0-9]{4}-[0-9]{2}-[0-9]{2}[a-z0-9-]{0,32}$'
SHA256_RE='^[a-f0-9]{64}$'
VERSION_RE='^[0-9A-Za-z._-]{1,40}$'
# Fixed base; releaseId maps under this dir only. No free-form path.
OPS_RELEASE_BASE="${OPS_RELEASE_BASE:-/srv/openbot/data/OpenBot/Shared/ops}"
OPS_BACKUP_DIR="${OPS_BACKUP_DIR:-/srv/openbot/data/OpenBot/Shared/ops/backups}"
OPS_MIN_DISK_FREE_KB="${OPS_MIN_DISK_FREE_KB:-5242880}" # 5G

raw="$(curl -fsS --max-time 5 -H 'Metadata-Flavor: Google' "$METADATA_URL" 2>/dev/null || true)"
[[ -n "$raw" ]] || exit 0

release_id=""
expected_sha256=""
expected_version=""

if [[ "$raw" =~ ^\{\"id\":\"([a-z0-9-]{1,64})\",\"action\":\"(diag|logs|prune|restart)\",\"target\":\"([a-z0-9-]{1,32})\"\}$ ]]; then
  id="${BASH_REMATCH[1]}"
  action="${BASH_REMATCH[2]}"
  target="${BASH_REMATCH[3]}"
elif [[ "$raw" =~ ^\{\"id\":\"([a-z0-9-]{1,64})\",\"action\":\"(update-app-asar)\",\"target\":\"(openbot)\",\"releaseId\":\"(release-[0-9]{4}-[0-9]{2}-[0-9]{2}[a-z0-9-]{0,32})\",\"sha256\":\"([a-f0-9]{64})\",\"version\":\"([0-9A-Za-z._-]{1,40})\"\}$ ]]; then
  id="${BASH_REMATCH[1]}"
  action="${BASH_REMATCH[2]}"
  target="${BASH_REMATCH[3]}"
  release_id="${BASH_REMATCH[4]}"
  expected_sha256="${BASH_REMATCH[5]}"
  expected_version="${BASH_REMATCH[6]}"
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
  update-app-asar)
    [[ "$target" == "openbot" ]] || reject
    [[ "$release_id" =~ $RELEASE_ID_RE ]] || reject
    [[ "$expected_sha256" =~ $SHA256_RE ]] || reject
    [[ "$expected_version" =~ $VERSION_RE ]] || reject
    ;;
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
  update-app-asar)
    # Pinned, no-shell, no-delete update of OpenBot app.asar inside container `openbot`.
    # All paths/commands are fixed literals; inputs were regex-validated above.
    # Container path evidence (local): Dockerfile copies app to /opt/OpenBot/app and
    # verify-linux-package.ts expects resources/app.asar. CONFIRM on prod before enabling copy.
    CONTAINER_APP_ASAR="/opt/OpenBot/app/resources/app.asar"
    failed=1
    rolled_back=0
    backup_path=""
    before_sha256=""
    after_sha256=""
    before_version=""
    after_version=""
    guardrail_count="unverified"
    status="unknown"

    update_fail() {
      printf '%s\n' "update-app-asar: $1" | emit
      printf 'OPS_RESULT id=%s update-app-asar service=%s before_sha256=%s after_sha256=%s before_version=%s after_version=%s backup=%s guardrail_count=%s status=%s failed=%s rolled_back=%s\n' \
        "$id" "$target" "$before_sha256" "$after_sha256" "$before_version" "$after_version" "$backup_path" "$guardrail_count" "$status" "$failed" "$rolled_back"
    }

    # Prod evidence (2026-12-24 read-only): release dir contains resources/app.asar (MANIFEST).
    artifact_path="$OPS_RELEASE_BASE/$release_id/resources/app.asar"
    # Resolve real path and enforce fixed base (no symlink escape).
    artifact_real="$(realpath -m -- "$artifact_path" 2>/dev/null || python3 -c 'import os,sys; print(os.path.realpath(sys.argv[1]))' "$artifact_path" 2>/dev/null || true)"
    base_real="$(realpath -m -- "$OPS_RELEASE_BASE" 2>/dev/null || python3 -c 'import os,sys; print(os.path.realpath(sys.argv[1]))' "$OPS_RELEASE_BASE" 2>/dev/null || true)"
    if [[ -z "$artifact_real" || -z "$base_real" || "$artifact_real" != "$base_real/"* ]]; then
      update_fail "artifact path escapes allowed base"
      echo "OPS_RESULT id=$id done"; exit 0
    fi
    if [[ ! -f "$artifact_real" || -L "$artifact_real" ]]; then
      update_fail "artifact missing or symlink"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    if command -v sha256sum >/dev/null 2>&1; then
      artifact_sha="$(sha256sum -- "$artifact_real" | awk '{print $1}')"
    else
      artifact_sha="$(shasum -a 256 -- "$artifact_real" | awk '{print $1}')"
    fi
    if [[ "$artifact_sha" != "$expected_sha256" ]]; then
      update_fail "artifact sha256 mismatch"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    if ! service_active openbot; then
      update_fail "container openbot not running"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    # Check free space on the backup-dir mount (not only /). If dir is missing, check parent.
    backup_df_path="$OPS_BACKUP_DIR"
    if [[ ! -d "$OPS_BACKUP_DIR" ]]; then
      backup_df_path="$(dirname -- "$OPS_BACKUP_DIR")"
    fi
    disk_free_kb="$(df -Pk -- "$backup_df_path" 2>/dev/null | awk 'NR==2 {print $4}')"
    if [[ -z "$disk_free_kb" ]] || [[ "$disk_free_kb" -lt "$OPS_MIN_DISK_FREE_KB" ]]; then
      update_fail "insufficient disk free"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    mkdir -p -- "$OPS_BACKUP_DIR"
    if [[ ! -d "$OPS_BACKUP_DIR" || -L "$OPS_BACKUP_DIR" ]]; then
      update_fail "backup dir missing or symlink"
      echo "OPS_RESULT id=$id done"; exit 0
    fi
    ts="$(date -u +%Y%m%dT%H%M%SZ)"
    backup_path="$OPS_BACKUP_DIR/app.asar.${ts}.${expected_sha256:0:8}.bak"
    if [[ -e "$backup_path" || -L "$backup_path" ]]; then
      update_fail "backup path already exists"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    before_sha256="$(docker exec openbot sha256sum "$CONTAINER_APP_ASAR" 2>/dev/null | awk '{print $1}' || true)"
    if [[ ! "$before_sha256" =~ $SHA256_RE ]]; then
      update_fail "cannot read current app.asar sha256"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    # Version proof (deterministic, no image-label guess): expected_version is regex-validated
    # and must match the release MANIFEST version line; content identity is proven by sha256 pin.
    manifest_path="$OPS_RELEASE_BASE/$release_id/MANIFEST.txt"
    manifest_real="$(realpath -m -- "$manifest_path" 2>/dev/null || python3 -c 'import os,sys; print(os.path.realpath(sys.argv[1]))' "$manifest_path" 2>/dev/null || true)"
    if [[ -z "$manifest_real" || "$manifest_real" != "$base_real/"* || ! -f "$manifest_real" || -L "$manifest_real" ]]; then
      update_fail "manifest missing or escapes allowed base"
      echo "OPS_RESULT id=$id done"; exit 0
    fi
    manifest_version="$(awk -F': ' '/^version: /{print $2; exit}' "$manifest_real" | tr -d '\r')"
    if [[ "$manifest_version" != "$expected_version" ]]; then
      update_fail "manifest version mismatch"
      echo "OPS_RESULT id=$id done"; exit 0
    fi
    before_version="unknown-sha256-pinned"

    # Guardrail check (fixed literal marker). Evidence: release-2026-12-24 MANIFEST used
    # TURN_MEMORY_BUDGET_BYTES count = 2; prod current asar also contains this marker family.
    # Require count >= 1 on the artifact before copy and on the installed asar after copy.
    guardrail_count="$( (docker exec openbot grep -ao "TURN_MEMORY_BUDGET_BYTES" "$CONTAINER_APP_ASAR" 2>/dev/null || true) | wc -l | tr -d ' ' )"
    [[ "$guardrail_count" =~ ^[0-9]+$ ]] || guardrail_count="0"
    artifact_guardrail_count="$( (grep -ao "TURN_MEMORY_BUDGET_BYTES" "$artifact_real" 2>/dev/null || true) | wc -l | tr -d ' ' )"
    [[ "$artifact_guardrail_count" =~ ^[0-9]+$ ]] || artifact_guardrail_count="0"
    if [[ "$artifact_guardrail_count" -lt 1 ]]; then
      update_fail "artifact guardrail marker missing (TURN_MEMORY_BUDGET_BYTES count=$artifact_guardrail_count)"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    # Backup before mutation.
    if ! docker cp "openbot:$CONTAINER_APP_ASAR" "$backup_path" 2>/dev/null; then
      update_fail "backup copy failed"
      echo "OPS_RESULT id=$id done"; exit 0
    fi
    if command -v sha256sum >/dev/null 2>&1; then
      backup_sha="$(sha256sum -- "$backup_path" | awk '{print $1}')"
    else
      backup_sha="$(shasum -a 256 -- "$backup_path" | awk '{print $1}')"
    fi
    if [[ "$backup_sha" != "$before_sha256" ]]; then
      update_fail "backup sha mismatch"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    # Pinned copy (only mutation). Copy to temp then move for atomic replacement on same fs.
    tmp_asar="${CONTAINER_APP_ASAR}.tmp.$$"
    if ! docker cp "$artifact_real" "openbot:$tmp_asar" 2>/dev/null; then
      docker exec openbot rm -f -- "$tmp_asar" 2>/dev/null || true
      update_fail "docker cp to container failed"
      echo "OPS_RESULT id=$id done"; exit 0
    fi
    if ! docker exec openbot mv -f -- "$tmp_asar" "$CONTAINER_APP_ASAR" 2>/dev/null; then
      docker exec openbot rm -f -- "$tmp_asar" 2>/dev/null || true
      if docker cp "$backup_path" "openbot:$CONTAINER_APP_ASAR" 2>/dev/null; then
        rolled_back=1
      fi
      update_fail "atomic move in container failed (rollback attempted)"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    after_sha256="$(docker exec openbot sha256sum "$CONTAINER_APP_ASAR" 2>/dev/null | awk '{print $1}' || true)"
    if [[ "$after_sha256" != "$expected_sha256" ]]; then
      if docker cp "$backup_path" "openbot:$tmp_asar" 2>/dev/null && docker exec openbot mv -f -- "$tmp_asar" "$CONTAINER_APP_ASAR" 2>/dev/null; then
        rolled_back=1
      else
        docker exec openbot rm -f -- "$tmp_asar" 2>/dev/null || true
        if docker cp "$backup_path" "openbot:$CONTAINER_APP_ASAR" 2>/dev/null; then
          rolled_back=1
        fi
      fi
      update_fail "post-copy sha mismatch (rollback attempted)"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    after_guardrail_count="$( (docker exec openbot grep -ao "TURN_MEMORY_BUDGET_BYTES" "$CONTAINER_APP_ASAR" 2>/dev/null || true) | wc -l | tr -d ' ' )"
    [[ "$after_guardrail_count" =~ ^[0-9]+$ ]] || after_guardrail_count="0"
    if [[ "$after_guardrail_count" -lt 1 ]]; then
      if docker cp "$backup_path" "openbot:$tmp_asar" 2>/dev/null && docker exec openbot mv -f -- "$tmp_asar" "$CONTAINER_APP_ASAR" 2>/dev/null; then
        rolled_back=1
      else
        docker exec openbot rm -f -- "$tmp_asar" 2>/dev/null || true
        if docker cp "$backup_path" "openbot:$CONTAINER_APP_ASAR" 2>/dev/null; then
          rolled_back=1
        fi
      fi
      guardrail_count="$after_guardrail_count"
      update_fail "post-copy guardrail marker missing (rollback attempted)"
      echo "OPS_RESULT id=$id done"; exit 0
    fi
    guardrail_count="$after_guardrail_count"
    after_version="$expected_version"

    status="$(docker inspect -f '{{.State.Status}}' openbot 2>/dev/null || echo missing)"
    if [[ "$status" != "running" ]]; then
      if docker cp "$backup_path" "openbot:$tmp_asar" 2>/dev/null && docker exec openbot mv -f -- "$tmp_asar" "$CONTAINER_APP_ASAR" 2>/dev/null; then
        rolled_back=1
      else
        docker exec openbot rm -f -- "$tmp_asar" 2>/dev/null || true
        if docker cp "$backup_path" "openbot:$CONTAINER_APP_ASAR" 2>/dev/null; then
          rolled_back=1
        fi
      fi
      update_fail "container not running after copy (rollback attempted)"
      echo "OPS_RESULT id=$id done"; exit 0
    fi

    failed=0
    printf 'OPS_RESULT id=%s update-app-asar service=%s before_sha256=%s after_sha256=%s before_version=%s after_version=%s backup=%s guardrail_count=%s status=%s failed=%s rolled_back=%s restart_required=%s\n' \
      "$id" "$target" "$before_sha256" "$after_sha256" "$before_version" "$after_version" "$backup_path" "$guardrail_count" "$status" "$failed" "$rolled_back" "1"
    ;;
esac
echo "OPS_RESULT id=$id done"
