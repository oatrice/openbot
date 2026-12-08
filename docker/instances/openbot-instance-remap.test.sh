#!/usr/bin/env bash
# Apply a remap plan to an unpacked backup without root, Docker or sqlite3 CLI.
# A small Python sqlite3 shim stands in for the sqlite3 binary.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
trap 'rm -rf -- "$WORK"' EXIT

STAGE=$WORK/stage
mkdir -p "$STAGE/OpenBot/Agents/agent-old" "$STAGE/OpenBot/Agents/agent-keep" "$WORK/bin"

cat >"$WORK/bin/sqlite3" <<'SH'
#!/usr/bin/env python3
import sqlite3, sys
args = [a for a in sys.argv[1:] if a not in ("-init", "/dev/null", "-batch", "-noheader", "-safe")]
database, query = args[-2], args[-1]
con = sqlite3.connect(database)
try:
    cur = con.execute(query)
    if query.lstrip().upper().startswith("PRAGMA"):
        for row in cur.fetchall():
            print("|".join("" if v is None else str(v) for v in row))
    elif query.lstrip().upper().startswith("UPDATE"):
        con.commit()
    else:
        for row in cur.fetchall():
            print("|".join("" if v is None else str(v) for v in row))
except sqlite3.Error as error:
    print(f"sqlite3 shim: {error}", file=sys.stderr)
    sys.exit(1)
SH
chmod +x "$WORK/bin/sqlite3"

python3 - "$STAGE/openbot.db" <<'PY'
import sqlite3, sys
con = sqlite3.connect(sys.argv[1])
con.executescript(
    """
    CREATE TABLE projection_agents (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE projection_threads (id TEXT, agent_id TEXT);
    CREATE TABLE projection_messages (id TEXT, agent_id TEXT);
    CREATE TABLE agent_routines (id TEXT, owner_agent_id TEXT, note TEXT);
    INSERT INTO projection_agents VALUES ('agent-old', 'Old');
    INSERT INTO projection_agents VALUES ('agent-keep', 'Keep');
    INSERT INTO projection_threads VALUES ('t1', 'agent-old');
    INSERT INTO projection_messages VALUES ('m1', 'agent-old');
    INSERT INTO agent_routines VALUES ('r1', 'agent-old', 'unchanged note');
    INSERT INTO projection_threads VALUES ('t2', 'agent-keep');
    """
)
con.commit()
PY

printf '%s\n' "agent-old" >"$STAGE/OpenBot/instance-id"

PLAN=$WORK/plan.tsv
cat >"$PLAN" <<'EOF'
# OpenBot agent remap plan
# backup instance: inst-a
# local instance: inst-b
# old	new
agent-old	agent-new
EOF

# shellcheck source=docker/instances/openbot-instance
source "$HERE/openbot-instance"
PATH="$WORK/bin:$PATH"
as_owner() { "$@"; }

apply_agent_remap "$STAGE" "$PLAN" "inst-b"

python3 - "$STAGE/openbot.db" <<'PY'
import sqlite3, sys
con = sqlite3.connect(sys.argv[1])
assert con.execute("SELECT id FROM projection_agents WHERE id='agent-new'").fetchone(), "agent row not remapped"
assert con.execute("SELECT agent_id FROM projection_threads WHERE id='t1'").fetchone()[0] == "agent-new", "thread ref not remapped"
assert con.execute("SELECT agent_id FROM projection_messages WHERE id='m1'").fetchone()[0] == "agent-new", "message ref not remapped"
assert con.execute("SELECT owner_agent_id FROM agent_routines WHERE id='r1'").fetchone()[0] == "agent-new", "owner ref not remapped"
assert con.execute("SELECT note FROM agent_routines WHERE id='r1'").fetchone()[0] == "unchanged note", "unrelated text changed"
assert con.execute("SELECT agent_id FROM projection_threads WHERE id='t2'").fetchone()[0] == "agent-keep", "other agent changed"
PY
[ -d "$STAGE/OpenBot/Agents/agent-new" ] || { echo "FAIL: workspace not renamed" >&2; exit 1; }
[ -d "$STAGE/OpenBot/Agents/agent-keep" ] || { echo "FAIL: other workspace removed" >&2; exit 1; }
[ "$(cat "$STAGE/OpenBot/instance-id")" = "inst-b" ] || { echo "FAIL: instance id not rewritten" >&2; exit 1; }

echo "ok: remap rewrote ids, workspace and every agent reference; unrelated data kept"
