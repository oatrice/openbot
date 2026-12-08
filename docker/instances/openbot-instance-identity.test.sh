#!/usr/bin/env bash
# Unit tests for the instance identity and cross-instance restore guard.
# Runs without Docker or sqlite3: the sqlite helper is replaced by a stub.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
trap 'rm -rf -- "$WORK"' EXIT

DATA=$WORK/data
mkdir -p "$DATA/main/data" "$DATA/main/data/OpenBot/Agents/agent-dup" "$DATA/main/data/OpenBot/Agents/agent-local"
touch "$DATA/main/data/openbot.db"
# shellcheck source=docker/instances/openbot-instance
source "$HERE/openbot-instance"
DATA=$WORK/data   # the script defaults DATA to /srv/openbot

fail() { echo "FAIL: $*" >&2; exit 1; }
OWNER=$(id -un)

# Stable identity: ensure twice returns the same id and writes the file.
first=$(instance_id_ensure main)
second=$(instance_id_ensure main)
[ -n "$first" ] || fail "instance_id_ensure returned an empty id"
[ "$first" = "$second" ] || fail "instance id changed between calls"
[ "$(cat "$DATA/main/data/OpenBot/instance-id")" = "$first" ] || fail "instance id file missing"

# Fake database access: projection_agents + projection_threads.
sqlite() {
  local database=$1 query=$2
  case $query in
    *"name = 'projection_agents'"*) echo 1 ;;
    *"name = 'projection_threads'"*) echo 1 ;;
    *"SELECT id FROM projection_agents"*) printf 'agent-dup\nagent-local\n' ;;
    *"SELECT count(*) FROM"*"agent-dup"*) echo 3 ;;
    *"SELECT count(*) FROM"*) echo 0 ;;
    *) echo "" ;;
  esac
}
export -f sqlite 2>/dev/null || true

make_backup() {
  local folder=$1 instance=$2 agents=$3
  mkdir -p "$folder"
  {
    echo '{'
    echo '  "format": "openbot-instance-backup",'
    echo "  \"instanceId\": \"$instance\","
    echo "  \"agentIds\": [$agents],"
    echo '  "dataBytes": 1'
    echo '}'
  } >"$folder/manifest.json"
}

# Same instance: allowed.
make_backup "$WORK/same" "$first" '"agent-dup"'
( restore_instance_guard main "$WORK/same" ) || fail "same-instance restore was refused"

# N-1 bundle without an instanceId: allowed, as today.
mkdir -p "$WORK/old"
echo '{"format": "openbot-instance-backup", "dataBytes": 1}' >"$WORK/old/manifest.json"
( restore_instance_guard main "$WORK/old" ) || fail "N-1 backup without identity was refused"

# Cross-instance with a colliding agent: refused, lists the id, writes nothing.
make_backup "$WORK/other" "inst-other" '"agent-dup", "agent-new"'
set +e
output=$( ( restore_instance_guard main "$WORK/other" ) 2>&1 )
status=$?
set -e
[ "$status" -ne 0 ] || fail "cross-instance restore was allowed"
printf '%s' "$output" | grep -q "agent-dup" || fail "collision list does not name agent-dup"
printf '%s' "$output" | grep -q "inst-other" || fail "output does not name the source instance"
[ -d "$DATA/main/data/OpenBot/Agents/agent-dup" ] || fail "guard changed the target workspace"

echo "ok: instance identity stable, same-instance and N-1 allowed, cross-instance refused"
