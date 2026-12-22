import type { OpenBotMigration } from "./migration";
import { isDynamicRecord } from "./runtime-values";

export const V88_MODEL_AUDIT_SQL = `
  CREATE TABLE IF NOT EXISTS model_approved_models (
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    added_at TEXT NOT NULL,
    added_by TEXT NOT NULL,
    PRIMARY KEY (provider, model)
  );

  CREATE TABLE IF NOT EXISTS agent_model_expectations (
    agent_id TEXT PRIMARY KEY,
    provider TEXT,
    model TEXT,
    critical INTEGER NOT NULL DEFAULT 0 CHECK(critical IN (0, 1)),
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS model_audit_state (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    baseline_at TEXT,
    last_audit_at TEXT,
    last_sweep_at TEXT,
    system_notice TEXT
  );

  CREATE TABLE IF NOT EXISTS model_audit_findings (
    finding_id TEXT NOT NULL,
    occurrence INTEGER NOT NULL CHECK(occurrence >= 1),
    kind TEXT NOT NULL CHECK(kind IN ('drift', 'fallback')),
    agent_id TEXT NOT NULL,
    current_provider TEXT,
    current_model TEXT,
    expected_provider TEXT,
    expected_model TEXT,
    reason TEXT NOT NULL,
    evidence_json TEXT NOT NULL DEFAULT '{}',
    actor_kind TEXT NOT NULL,
    initiating_agent_id TEXT,
    changed_at TEXT,
    detected_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    baseline INTEGER NOT NULL DEFAULT 0 CHECK(baseline IN (0, 1)),
    resolved_at TEXT,
    PRIMARY KEY (finding_id, occurrence)
  );

  CREATE INDEX IF NOT EXISTS model_audit_findings_agent
    ON model_audit_findings(agent_id, resolved_at);
  CREATE INDEX IF NOT EXISTS model_audit_findings_open
    ON model_audit_findings(resolved_at, last_seen_at);

  CREATE TABLE IF NOT EXISTS model_audit_alerts (
    alert_key TEXT PRIMARY KEY,
    finding_id TEXT,
    occurrence INTEGER,
    agent_id TEXT,
    kind TEXT NOT NULL,
    summary_json TEXT,
    status TEXT NOT NULL CHECK(status IN ('pending', 'sending', 'sent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
    claimed_at TEXT,
    claimed_by TEXT,
    sent_at TEXT,
    last_error TEXT
  );

  CREATE INDEX IF NOT EXISTS model_audit_alerts_status
    ON model_audit_alerts(status, attempts);

  CREATE TABLE IF NOT EXISTS agent_change_previews (
    preview_id TEXT PRIMARY KEY,
    initiating_agent_id TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK(
      status IN ('pending', 'confirmed', 'applying', 'applied', 'failed', 'cancelled', 'expired')
    ),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    confirmed_at TEXT,
    confirmed_by TEXT,
    cancelled_at TEXT,
    applying_at TEXT,
    used_at TEXT,
    result_json TEXT
  );

  CREATE INDEX IF NOT EXISTS agent_change_previews_status
    ON agent_change_previews(status, expires_at);

  CREATE TABLE IF NOT EXISTS model_change_log (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id TEXT NOT NULL,
    previous_provider TEXT,
    previous_model TEXT,
    previous_effort TEXT,
    next_provider TEXT,
    next_model TEXT,
    next_effort TEXT,
    initiating_agent_id TEXT,
    source TEXT NOT NULL DEFAULT 'unknown' CHECK(source IN ('tool', 'auto', 'owner', 'unknown')),
    occurred_at TEXT NOT NULL,
    detail_json TEXT
  );

  CREATE INDEX IF NOT EXISTS model_change_log_agent
    ON model_change_log(agent_id, sequence);
`;

export const migration: OpenBotMigration = {
  version: 88,
  name: "model-audit",
  up: (db) => {
    db.exec(V88_MODEL_AUDIT_SQL);
    const columns = db.prepare("PRAGMA table_info(projection_agent_routines)").all();
    if (!columns.some((existing) => isDynamicRecord(existing) && existing.name === "check_script")) {
      db.exec("ALTER TABLE projection_agent_routines ADD COLUMN check_script TEXT");
    }
  },
};
