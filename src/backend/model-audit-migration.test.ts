// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { buildDatabaseAtVersion, HARNESS_APPLIED_AT, latestAppliedVersion } from "./migration-harness";
import { migration as modelAuditMigration } from "./migrations/0074-model-audit";
import { migrateOpenBotDatabase } from "./openbot-database-schema";

const PREVIOUS_VERSION = modelAuditMigration.version - 1;

const TABLES = [
  "model_approved_models",
  "agent_model_expectations",
  "model_audit_state",
  "model_audit_findings",
  "model_audit_alerts",
  "agent_change_previews",
  "model_change_log",
] as const;

const INDEXES = [
  "model_audit_findings_agent",
  "model_audit_findings_open",
  "model_audit_alerts_status",
  "agent_change_previews_status",
  "model_change_log_agent",
] as const;

const databases: DatabaseSync[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

function databaseAtPrevious(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  db.exec("PRAGMA foreign_keys = ON");
  buildDatabaseAtVersion(db, PREVIOUS_VERSION);
  return db;
}

function names(db: DatabaseSync, type: "table" | "index"): Set<string> {
  return new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = ? ORDER BY name")
      .all(type)
      .map((row) => String(row.name)),
  );
}

describe("0074 model audit migration", () => {
  it("adds the seven audit tables and their small indexes", () => {
    const db = databaseAtPrevious();
    migrateOpenBotDatabase(db, { appliedAt: HARNESS_APPLIED_AT });

    const tables = names(db, "table");
    for (const table of TABLES) expect(tables.has(table), `missing table ${table}`).toBe(true);

    const indexes = names(db, "index");
    for (const index of INDEXES) expect(indexes.has(index), `missing index ${index}`).toBe(true);
    expect(latestAppliedVersion(db)).toBe(modelAuditMigration.version);
  });

  it("keeps existing rows and does not index the large event table", () => {
    const db = databaseAtPrevious();
    db.prepare(
      `INSERT INTO orchestration_events
         (event_id, command_id, aggregate_type, aggregate_id, event_type, occurred_at, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run("event-1", "command-1", "agents", "agents", "agent.updated", "2026-01-01T00:00:00.000Z", "{}");
    const eventIndexesBefore = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'orchestration_events'")
        .all()
        .map((row) => String(row.name)),
    );

    migrateOpenBotDatabase(db, { appliedAt: HARNESS_APPLIED_AT });

    expect(db.prepare("SELECT COUNT(*) AS count FROM orchestration_events").get()).toEqual({ count: 1 });
    const eventIndexesAfter = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'orchestration_events'")
        .all()
        .map((row) => String(row.name)),
    );
    expect(eventIndexesAfter).toEqual(eventIndexesBefore);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("is a no-op when the migration already ran", () => {
    const db = databaseAtPrevious();
    migrateOpenBotDatabase(db, { appliedAt: HARNESS_APPLIED_AT });
    db.prepare(
      `INSERT INTO model_change_log (agent_id, next_provider, next_model, source, occurred_at)
       VALUES ('agent-1', 'opencode', 'opencode-go/deepseek-v4.1-flash', 'owner', '2026-12-06T00:00:00.000Z')`,
    ).run();

    migrateOpenBotDatabase(db, { appliedAt: "2026-12-07T00:00:00.000Z" });

    expect(db.prepare("SELECT COUNT(*) AS count FROM model_change_log").get()).toEqual({ count: 1 });
    expect(latestAppliedVersion(db)).toBe(modelAuditMigration.version);
  });

  it("rolls the whole migration back when a table cannot be created", () => {
    const db = databaseAtPrevious();
    db.exec("CREATE TABLE model_audit_findings (placeholder INTEGER)");

    expect(() => migrateOpenBotDatabase(db, { appliedAt: HARNESS_APPLIED_AT })).toThrow();

    expect(latestAppliedVersion(db)).toBe(PREVIOUS_VERSION);
    const columns = db
      .prepare("PRAGMA table_info(model_audit_findings)")
      .all()
      .map((row) => String(row.name));
    expect(columns).toEqual(["placeholder"]);
    const tables = names(db, "table");
    for (const table of TABLES) {
      if (table === "model_audit_findings") continue;
      expect(tables.has(table), `table ${table} leaked from a failed migration`).toBe(false);
    }
  });

  it("creates every table on a new install", () => {
    const db = new DatabaseSync(":memory:");
    databases.push(db);
    db.exec("PRAGMA foreign_keys = ON");

    migrateOpenBotDatabase(db, { appliedAt: HARNESS_APPLIED_AT });

    const tables = names(db, "table");
    for (const table of TABLES) expect(tables.has(table), `missing table ${table}`).toBe(true);
    expect(latestAppliedVersion(db)).toBe(modelAuditMigration.version);
  });
});
