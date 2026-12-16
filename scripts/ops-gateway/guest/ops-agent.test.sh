#!/usr/bin/env bash
# Tests for ops-agent.sh. No Docker and no GCE metadata server needed: a local
# HTTP server serves the metadata slot and stub df/docker binaries record calls.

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
echo "docker $*"
if [[ "$*" == "image prune -f" ]]; then echo "Deleted Images:"; echo "untagged: sha256:abc"; fi
STUB
cat >"$tmp/bin/df" <<'STUB'
#!/usr/bin/env bash
echo "Filesystem Size Used Avail Use% Mounted on"
echo "/dev/root 100G 80G 20G 80% /"
STUB
chmod +x "$tmp/bin/docker" "$tmp/bin/df"

(cd "$tmp/www" && exec python3 -m http.server "$port" --bind 127.0.0.1 >/dev/null 2>&1) &
server_pid=$!
for _ in $(seq 1 50); do curl -fsS "http://127.0.0.1:$port/instance/attributes/nope" >/dev/null 2>&1 || true
  if curl -s -o /dev/null "http://127.0.0.1:$port/instance/attributes/"; then break; fi
  sleep 0.1
done

run_agent() {
  PATH="$tmp/bin:$PATH" \
    OPS_AGENT_STATE_DIR="$tmp/state" \
    OPS_AGENT_METADATA_URL="http://127.0.0.1:$port/instance/attributes/ops-command" \
    bash "$agent"
}
set_command() {
  printf '%s' "$1" >"$tmp/www/instance/attributes/ops-command"
}

fail() { echo "FAIL: $*" >&2; exit 1; }

# 1. diag runs fixed commands and prefixes output with the id.
set_command '{"id":"diag-test1","action":"diag"}'
out="$(run_agent)"
[[ "$out" == *"OPS_RESULT id=diag-test1 action=diag start"* ]] || fail "missing start line: $out"
[[ "$out" == *"[diag-test1] Filesystem"* ]] || fail "df output not tagged: $out"
[[ "$out" == *"[diag-test1] docker system df"* ]] || fail "docker system df not run: $out"
[[ "$out" == *"OPS_RESULT id=diag-test1 done"* ]] || fail "missing done line: $out"

# 2. the same id never runs twice.
out="$(run_agent)"
[[ -z "$out" ]] || fail "duplicate id ran again: $out"

# 3. malformed commands are refused and never executed.
set_command '{"id":"diag-x","action":"diag","extra":"rm -rf /"}'
out="$(run_agent)"
[[ "$out" == *"rejected malformed command"* ]] || fail "malformed command not rejected: $out"
[[ "$out" != *"Filesystem"* ]] || fail "malformed command executed"

set_command '{"id":"diag-y","action":"shutdown"}'
run_agent >/dev/null || fail "unknown action crashed the runner"

# 4. prune runs only the fixed prune command.
set_command '{"id":"prune-test1","action":"prune"}'
out="$(run_agent)"
[[ "$out" == *"[prune-test1] docker image prune -f"* ]] || fail "prune not run: $out"
[[ "$out" != *"Filesystem"* ]] || fail "prune ran diag commands"

echo "ok: ops-agent.sh tests passed"
