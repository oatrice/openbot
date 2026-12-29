#!/usr/bin/env bash
# Tests for ops-agent.sh. No Docker, systemd or GCE metadata server needed: a
# local HTTP server serves the metadata slot and stub binaries record calls.

set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
agent="$here/ops-agent.sh"

tmp="$(mktemp -d)"
port=18765
cleanup() {
  if [[ -n "${server_pid:-}" ]]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT

mkdir -p "$tmp/www/instance/attributes" "$tmp/bin" "$tmp/state"
cat >"$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "docker $*" >>"$CALLS"
case "$*" in
  "inspect -f {{.State.Status}} openbot") echo running ;;
  "logs --tail 200 openbot") echo "docker logs --tail 200 openbot"; echo "log line from openbot" ;;
  "restart openbot") echo "docker restart openbot"; echo "openbot"; [[ -z "${FAIL_RESTART:-}" ]] || exit 1 ;;
  "image prune -f") echo "docker image prune -f"; echo "Deleted Images:"; echo "untagged: sha256:abc" ;;
  "builder prune -f --filter until=168h") echo "docker builder prune -f --filter until=168h"; echo "Deleted build cache" ;;
  "system df") echo "docker system df"; echo "TYPE TOTAL ACTIVE SIZE"; echo "Images 10 2 1GB" ;;
  "ps --format table {{.Names}}\t{{.Image}}\t{{.Status}}") echo "docker ps"; echo "openbot openbot:latest Up" ;;
esac
STUB
cat >"$tmp/bin/systemctl" <<'STUB'
#!/usr/bin/env bash
echo "systemctl $*" >>"$CALLS"
case "$1" in
  is-active) echo active ;;
  restart) echo "restarted cloudflared" ;;
esac
STUB
cat >"$tmp/bin/journalctl" <<'STUB'
#!/usr/bin/env bash
echo "journalctl $*" >>"$CALLS"
echo "log line from cloudflared"
STUB
cat >"$tmp/bin/df" <<'STUB'
#!/usr/bin/env bash
echo "Filesystem Size Used Avail Use% Mounted on"
echo "/dev/root 100G 80G 20G 80% /"
STUB
chmod +x "$tmp/bin/docker" "$tmp/bin/systemctl" "$tmp/bin/journalctl" "$tmp/bin/df"

(cd "$tmp/www" && exec python3 -m http.server "$port" --bind 127.0.0.1 >/dev/null 2>&1) &
server_pid=$!
for _ in $(seq 1 50); do
  if curl -s -o /dev/null "http://127.0.0.1:$port/instance/attributes/"; then break; fi
  sleep 0.1
done

run_agent() {
  PATH="$tmp/bin:$PATH" \
    CALLS="$tmp/calls" \
    FAIL_RESTART="${FAIL_RESTART:-}" \
    OPS_AGENT_STATE_DIR="$tmp/state" \
    OPS_AGENT_RESTART_WAIT_SECONDS=2 \
    OPS_AGENT_POLL_SECONDS=0 \
    OPS_AGENT_METADATA_URL="http://127.0.0.1:$port/instance/attributes/ops-command" \
    bash "$agent"
}
set_command() {
  printf '%s' "$1" >"$tmp/www/instance/attributes/ops-command"
}
calls() { cat "$tmp/calls" 2>/dev/null || true; }
reset_calls() { : >"$tmp/calls"; }

fail() { echo "FAIL: $*" >&2; exit 1; }

# 1. diag runs fixed commands and prefixes output with the id.
set_command '{"id":"diag-test1","action":"diag","target":"-"}'
out="$(run_agent)"
[[ "$out" == *"OPS_RESULT id=diag-test1 action=diag start"* ]] || fail "missing start line: $out"
[[ "$out" == *"[diag-test1] Filesystem"* ]] || fail "df output not tagged: $out"
[[ "$out" == *"[diag-test1] docker system df"* ]] || fail "docker system df not run: $out"
[[ "$out" == *"OPS_RESULT id=diag-test1 done"* ]] || fail "missing done line: $out"

# 2. the same id never runs twice.
out="$(run_agent)"
[[ -z "$out" ]] || fail "duplicate id ran again: $out"

# 3. malformed commands are refused and never executed.
set_command '{"id":"diag-x","action":"diag","target":"-","extra":"rm -rf /"}'
out="$(run_agent)"
[[ "$out" == *"rejected malformed command"* ]] || fail "malformed command not rejected: $out"
[[ "$out" != *"Filesystem"* ]] || fail "malformed command executed"

set_command '{"id":"diag-y","action":"shutdown","target":"-"}'
run_agent >/dev/null || fail "unknown action crashed the runner"

# 4. injection in the target is refused before any command runs.
reset_calls
set_command '{"id":"diag-z","action":"logs","target":"openbot; rm -rf /"}'
out="$(run_agent)"
[[ "$out" == *"rejected malformed command"* ]] || fail "injection target not rejected: $out"
[[ -z "$(calls)" ]] || fail "injection target reached a command: $(calls)"

# 5. unknown but well-formed service name is rejected by the registry.
set_command '{"id":"logs-bad","action":"logs","target":"sshd"}'
out="$(run_agent)"
[[ "$out" == *"rejected command"* ]] || fail "unknown service not rejected: $out"
[[ "$out" != *"log line"* ]] || fail "unknown service ran a command"

# 6. logs uses the right mechanism per service.
set_command '{"id":"logs-openbot","action":"logs","target":"openbot"}'
out="$(run_agent)"
[[ "$out" == *"[logs-openbot] log line from openbot"* ]] || fail "openbot logs missing: $out"
calls | grep -q "docker logs --tail 200 openbot" || fail "openbot logs did not use docker logs: $(calls)"
set_command '{"id":"logs-tunnel","action":"logs","target":"cloudflared"}'
out="$(run_agent)"
[[ "$out" == *"[logs-tunnel] log line from cloudflared"* ]] || fail "cloudflared logs missing: $out"
calls | grep -q "journalctl -u cloudflared -n 200 --no-pager" || fail "cloudflared logs did not use journalctl: $(calls)"

# 7. prune runs only the bounded commands, never system prune or -a.
reset_calls
set_command '{"id":"prune-test1","action":"prune","target":"-"}'
out="$(run_agent)"
[[ "$out" == *"[prune-test1] docker image prune -f"* ]] || fail "image prune not run: $out"
[[ "$out" == *"[prune-test1] docker builder prune -f --filter until=168h"* ]] || fail "builder prune not run: $out"
[[ "$out" != *"Filesystem"* ]] || fail "prune ran diag commands"
[[ "$(calls)" != *"system prune"* ]] || fail "prune ran docker system prune"
[[ "$(calls)" != *"prune -a"* ]] || fail "prune used -a"

# 8. restart reports before and after for the docker container.
reset_calls
set_command '{"id":"restart-openbot","action":"restart","target":"openbot"}'
out="$(run_agent)"
[[ "$out" == *"OPS_RESULT id=restart-openbot restart service=openbot before=running after=running"* ]] || fail "restart result wrong: $out"
[[ "$out" == *"[restart-openbot] openbot"* ]] || fail "second restart line lost the id prefix: $out"
calls | grep -q "docker restart openbot" || fail "docker restart not run: $(calls)"

# 9. restart uses systemctl for the systemd unit.
reset_calls
set_command '{"id":"restart-tunnel","action":"restart","target":"cloudflared"}'
out="$(run_agent)"
[[ "$out" == *"OPS_RESULT id=restart-tunnel restart service=cloudflared before=active after=active"* ]] || fail "systemd restart result wrong: $out"
calls | grep -q "systemctl restart cloudflared" || fail "systemctl restart not run: $(calls)"

# 10. the legacy two-key form still works during rollout.
set_command '{"id":"diag-legacy","action":"diag"}'
out="$(run_agent)"
[[ "$out" == *"OPS_RESULT id=diag-legacy action=diag start"* ]] || fail "legacy form not accepted: $out"

# 11. a failed restart is reported once with failed=1, not as success.
reset_calls
set_command '{"id":"restart-fail","action":"restart","target":"openbot"}'
out="$(FAIL_RESTART=1 run_agent)"
[[ "$out" == *"OPS_RESULT id=restart-fail restart service=openbot before=running after=running failed=1"* ]] || fail "failed restart not reported: $out"
[[ "$out" == *"[restart-fail] restart failed:"* ]] || fail "failed restart output not tagged: $out"

# update-app-asar: malformed / path-escape payloads must be rejected by regex.
set_command '{"id":"upd-bad1","action":"update-app-asar","target":"openbot","releaseId":"../../etc","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","version":"1.2.3"}'
out="$(run_agent)"
[[ "$out" == *"OPS_AGENT rejected malformed command"* ]] || fail "expected reject for bad releaseId: $out"

set_command '{"id":"upd-bad2","action":"update-app-asar","target":"openbot","releaseId":"release-2026-12-24","sha256":"NOTHEX","version":"1.2.3"}'
out="$(run_agent)"
[[ "$out" == *"OPS_AGENT rejected malformed command"* ]] || fail "expected reject for bad sha256: $out"

# update-app-asar: valid shape but must fail safely before mutation when artifact proof fails.
set_command '{"id":"upd-fc1","action":"update-app-asar","target":"openbot","releaseId":"release-2026-12-24","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","version":"1.2.3"}'
mkdir -p "$tmp/releases/release-2026-12-24/resources"
printf 'dummy' > "$tmp/releases/release-2026-12-24/resources/app.asar"
printf 'version: 1.2.3
' > "$tmp/releases/release-2026-12-24/MANIFEST.txt"
# sha256 will mismatch (dummy), so it must fail before any copy.
out="$(OPS_AGENT_STATE_DIR="$tmp/state" OPS_AGENT_RESTART_WAIT_SECONDS=2 OPS_AGENT_POLL_SECONDS=0 OPS_AGENT_METADATA_URL="http://127.0.0.1:$port/instance/attributes/ops-command" OPS_RELEASE_BASE="$tmp/releases" OPS_BACKUP_DIR="$tmp/backups" PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" bash "$agent" 2>&1 || true)"
[[ "$out" == *"OPS_RESULT id=upd-fc1 action=update-app-asar start"* ]] || fail "missing start: $out"
[[ "$out" == *"artifact sha256 mismatch"* ]] || fail "expected sha mismatch: $out"
[[ "$out" == *"failed=1"* ]] || fail "expected failure: $out"
[[ "$out" != *"docker cp"* ]] || fail "must not copy on sha mismatch: $(calls)"
[[ "$out" == *"OPS_RESULT id=upd-fc1 done"* ]] || fail "missing done: $out"

echo "ok: ops-agent.sh tests passed"
