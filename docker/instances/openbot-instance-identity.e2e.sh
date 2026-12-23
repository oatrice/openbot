#!/usr/bin/env bash
# Clone A to B and restore A's backup onto B: B must be untouched.
# No Docker or sqlite3 CLI needed; Python's sqlite3 module backs the helper.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
trap 'rm -rf -- "$WORK"' EXIT
DATA=$WORK/data
mkdir -p "$DATA/a/data/OpenBot/Agents/agent-dup" "$DATA/b/data/OpenBot/Agents/agent-dup" "$DATA/b/data/OpenBot/Agents/agent-b-only"

cat >"$WORK/sqlite3.py" <<'PY'
import sqlite3, sys
database, query = sys.argv[1], sys.argv[2]
con = sqlite3.connect(database)
try:
    rows = con.execute(query).fetchall()
except sqlite3.Error:
    rows = []
for row in rows:
    print(row[0] if row[0] is not None else "")
PY

# Two real SQLite databases that share agent-dup, like the two cloned servers.
python3 - "$DATA/a/data/openbot.db" "$DATA/b/data/openbot.db" <<'PY'
import sqlite3, sys
for path, extra in ((sys.argv[1], []), (sys.argv[2], ["agent-b-only"])):
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE projection_agents (id TEXT PRIMARY KEY)")
    con.execute("CREATE TABLE projection_threads (id TEXT, agent_id TEXT)")
    for agent in ["agent-dup", *extra]:
        con.execute("INSERT INTO projection_agents VALUES (?)", (agent,))
    con.execute("INSERT INTO projection_threads VALUES ('t1', 'agent-dup')")
    con.commit()
    con.close()
PY

# shellcheck source=docker/instances/openbot-instance
source "$HERE/openbot-instance"
DATA=$WORK/data
OWNER=$(id -un)
sqlite() { python3 "$WORK/sqlite3.py" "$1" "$2"; }
db_agent_ids() {
  python3 - "$1" <<'PY'
import sqlite3, sys
path = sys.argv[1]
try:
    con = sqlite3.connect(path)
    print("\n".join(row[0] for row in con.execute("SELECT id FROM projection_agents ORDER BY id")))
except sqlite3.Error:
    pass
PY
}
fail() { echo "FAIL: $*" >&2; exit 1; }

id_a=$(instance_id_ensure a)
id_b=$(instance_id_ensure b)
[ "$id_a" != "$id_b" ] || fail "two instances received the same id"

mkdir -p "$WORK/backup-a"
cat >"$WORK/backup-a/manifest.json" <<EOF
{
  "format": "openbot-instance-backup",
  "instanceId": "$id_a",
  "agentIds": ["agent-dup"],
  "dataBytes": 1
}
EOF

before=$(python3 - "$DATA/b/data/openbot.db" <<'PY'
import sqlite3, sys
con = sqlite3.connect(sys.argv[1])
print(con.execute("SELECT group_concat(id, ',') FROM (SELECT id FROM projection_agents ORDER BY id)").fetchone()[0])
PY
)

set +e
output=$( ( restore_instance_guard b "$WORK/backup-a" ) 2>&1 )
status=$?
set -e
[ "$status" -ne 0 ] || fail "restoring A's backup onto B was allowed"
printf '%s' "$output" | grep -q "agent-dup" || fail "collision list does not name agent-dup"

after=$(python3 - "$DATA/b/data/openbot.db" <<'PY'
import sqlite3, sys
con = sqlite3.connect(sys.argv[1])
print(con.execute("SELECT group_concat(id, ',') FROM (SELECT id FROM projection_agents ORDER BY id)").fetchone()[0])
PY
)
[ "$before" = "$after" ] || fail "B's agents changed: $before -> $after"

# A dry-run plan lists a new id for every old id and writes nothing else.
plan=$WORK/remap-plan.tsv
write_remap_plan b "$WORK/backup-a" "$plan"
grep -q "agent-dup" "$plan" || fail "plan does not list agent-dup"
grep -q "backup instance: $id_a" "$plan" || fail "plan does not name the source instance"
after_plan=$(python3 - "$DATA/b/data/openbot.db" <<'PY'
import sqlite3, sys
con = sqlite3.connect(sys.argv[1])
print(con.execute("SELECT group_concat(id, ',') FROM (SELECT id FROM projection_agents ORDER BY id)").fetchone()[0])
PY
)
[ "$before" = "$after_plan" ] || fail "plan generation changed B's agents"

echo "ok: A->B restore refused, collision listed, B keeps $after"
