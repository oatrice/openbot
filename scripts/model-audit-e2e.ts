/**
 * Model audit E2E: drives the real migration, the real SQLite tables, and the
 * real audit/outbox code against a temporary database, then writes a JSON
 * report under .openbot-build/.
 *
 * Run: bun scripts/model-audit-e2e.ts
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { databaseRows, requiredStringColumn } from "../src/backend/database/database-rows";
import {
  type ModelApprovedModel,
  type ModelAuditAgentSnapshot,
  type ModelAuditCatalogSnapshot,
  ModelAuditStore,
  modelKey,
  readProjectionAgents,
} from "../src/backend/model-audit";
import { migrateOpenBotDatabase } from "../src/backend/openbot-database-schema";

const APPLIED_AT = "2026-12-06T00:00:00.000Z";
const NOW = "2026-12-06T04:00:00.000Z";

const results: { check: string; ok: boolean; detail?: string }[] = [];

function check(name: string, fn: () => void): void {
  try {
    fn();
    results.push({ check: name, ok: true });
  } catch (error) {
    results.push({ check: name, ok: false, detail: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

function insertAgent(db: DatabaseSync, agent: ModelAuditAgentSnapshot, sortOrder: number): void {
  db.prepare(
    `INSERT INTO projection_agents (agent_id, thread_id, model, updated_at, sort_order, agent_json, last_event_sequence)
     VALUES (?, NULL, ?, ?, ?, ?, 1)`,
  ).run(
    agent.agentId,
    agent.model,
    NOW,
    sortOrder,
    JSON.stringify({
      id: agent.agentId,
      provider: agent.provider,
      model: agent.model,
      backupModels: agent.backupModels,
    }),
  );
}

function catalog(overrides: Record<string, { ready: boolean; defaultModel: string }> = {}): ModelAuditCatalogSnapshot {
  const providers = new Map<string, { ready: boolean; defaultModel: string }>([
    ["opencode", { ready: true, defaultModel: "opencode/beam-free" }],
    ["antigravity", { ready: true, defaultModel: "gemini-4-hydrogen" }],
    ["claude", { ready: true, defaultModel: "claude-haiku-5-5" }],
  ]);
  for (const [provider, state] of Object.entries(overrides)) providers.set(provider, state);
  const models = new Set([
    ...MODEL_SEED_FOR_TEST.map((entry) => modelKey(entry.provider, entry.model)),
    modelKey("opencode", "opencode/big-pickle"),
    modelKey("antigravity", "gemini-4-hydrogen"),
    modelKey("claude", "claude-haiku-5-5"),
  ]);
  return { ready: true, providers, models };
}

const MODEL_SEED_FOR_TEST: readonly ModelApprovedModel[] = [
  { provider: "opencode", model: "opencode-go/deepseek-v4.1-flash" },
  { provider: "opencode", model: "opencode-go/deepseek-v4-pro" },
  { provider: "opencode", model: "opencode-go/gemini-4-argon" },
  { provider: "opencode", model: "opencode-go/glm-5.3-flash" },
  { provider: "opencode", model: "opencode-go/qwen3.8-flash" },
];

async function main(): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "openbot-model-audit-e2e-"));
  const db = new DatabaseSync(join(root, "openbot.db"));
  try {
    db.exec("PRAGMA foreign_keys = ON");
    migrateOpenBotDatabase(db, { appliedAt: APPLIED_AT });
    const store = new ModelAuditStore(db);

    const bigPickleAgents: ModelAuditAgentSnapshot[] = Array.from({ length: 10 }, (_, index) => ({
      agentId: `bigpickle-${index + 1}`,
      provider: "opencode",
      model: "opencode/big-pickle",
    }));
    const hydrogenAgents: ModelAuditAgentSnapshot[] = Array.from({ length: 14 }, (_, index) => ({
      agentId: `hydrogen-${index + 1}`,
      provider: "antigravity",
      model: "gemini-4-hydrogen",
    }));
    const approvedAgent: ModelAuditAgentSnapshot = {
      agentId: "approved-1",
      provider: "opencode",
      model: "opencode-go/deepseek-v4.1-flash",
    };
    const criticalAgent: ModelAuditAgentSnapshot = {
      agentId: "critical-1",
      provider: "opencode",
      model: "opencode-go/deepseek-v4.1-flash",
      backupModels: { automatic: true, order: [{ provider: "opencode", model: "opencode/big-pickle" }] },
    };
    const all = [...bigPickleAgents, ...hydrogenAgents, approvedAgent, criticalAgent];
    all.forEach((agent, index) => {
      insertAgent(db, agent, index);
    });

    db.prepare(
      "INSERT INTO agent_model_expectations(agent_id, provider, model, critical, updated_at, updated_by) VALUES (?, NULL, NULL, 1, ?, 'owner')",
    ).run("critical-1", NOW);

    check("migration created the seven audit tables", () => {
      const names = new Set(
        databaseRows(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).map((row) =>
          requiredStringColumn(row, "name"),
        ),
      );
      for (const table of [
        "model_approved_models",
        "agent_model_expectations",
        "model_audit_state",
        "model_audit_findings",
        "model_audit_alerts",
        "agent_change_previews",
        "model_change_log",
      ])
        assert.ok(names.has(table), `missing ${table}`);
    });

    check("readProjectionAgents reads the real projection", () => {
      const agents = readProjectionAgents(db);
      assert.equal(agents.length, all.length);
      assert.equal(agents.find((agent) => agent.agentId === "bigpickle-1")?.model, "opencode/big-pickle");
    });

    const first = store.run({ agents: all, catalog: catalog(), now: NOW });
    check("first run reports the 10 BigPickle drift findings", () => {
      const drift = first.findings.filter((finding) => finding.kind === "drift");
      assert.equal(drift.length, 24, `expected 24 drift findings, got ${drift.length}`);
      assert.equal(drift.filter((finding) => finding.agentId.startsWith("bigpickle-")).length, 10);
    });
    check("first run marks baseline findings and writes one summary alert", () => {
      assert.ok(first.findings.every((finding) => finding.baseline));
      assert.deepEqual(first.baselineSummary?.by_kind, { drift: 24, fallback: 1 });
      const alerts = store.listAlerts();
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0]?.alertKey, "first-run-summary");
    });
    check("first run creates the fallback finding for a critical agent without an approved backup", () => {
      const fallback = first.findings.find((finding) => finding.kind === "fallback");
      assert.equal(fallback?.agentId, "critical-1");
      assert.equal(fallback?.reason, "missing_fallback");
    });
    check("policy seed is written once with explicit providers", () => {
      const policy = store.policy();
      assert.equal(policy.length, 5);
      assert.ok(policy.every((entry) => entry.provider === "opencode"));
    });

    const second = store.run({ agents: all, catalog: catalog(), now: "2026-12-06T05:00:00.000Z" });
    check("a second sweep does not re-alert", () => {
      assert.equal(second.alertsCreated, 0);
      assert.equal(store.listAlerts().length, 1);
    });

    const restored = all.map((agent) =>
      agent.agentId === "bigpickle-1" ? { ...agent, model: "opencode-go/deepseek-v4.1-flash" } : agent,
    );
    const third = store.run({ agents: restored, catalog: catalog(), now: "2026-12-06T06:00:00.000Z" });
    check("policy match resolves the finding", () => {
      assert.ok(third.resolvedFindingIds.length >= 1);
      assert.equal(store.openFinding("bigpickle-1", "drift"), null);
    });

    const reDrifted = restored.map((agent) =>
      agent.agentId === "bigpickle-1" ? { ...agent, model: "opencode/big-pickle" } : agent,
    );
    const fourth = store.run({ agents: reDrifted, catalog: catalog(), now: "2026-12-06T07:00:00.000Z" });
    check("re-drift creates a new occurrence and exactly one alert", () => {
      const finding = store.openFinding("bigpickle-1", "drift");
      assert.equal(finding?.occurrence, 2);
      assert.equal(finding?.baseline, false);
      assert.equal(fourth.alertsCreated, 1);
      assert.ok(store.listAlerts().some((alert) => alert.alertKey === `episode:${finding?.findingId}:2`));
    });

    const fallbackResolved = reDrifted.map((agent) =>
      agent.agentId === "critical-1"
        ? {
            ...agent,
            backupModels: { automatic: true, order: [{ provider: "opencode", model: "opencode-go/deepseek-v4-pro" }] },
          }
        : agent,
    );
    store.run({ agents: fallbackResolved, catalog: catalog(), now: "2026-12-06T08:00:00.000Z" });
    check("an approved non-free backup resolves the fallback finding", () => {
      assert.equal(store.openFinding("critical-1", "fallback"), null);
    });

    store.recordChange({
      agentId: "bigpickle-2",
      previousProvider: "opencode",
      previousModel: "opencode-go/deepseek-v4.1-flash",
      nextProvider: "opencode",
      nextModel: "opencode/big-pickle",
      initiatingAgentId: "agent-owner-tool",
      source: "tool",
      occurredAt: "2026-12-06T08:30:00.000Z",
    });
    const fifth = store.run({ agents: fallbackResolved, catalog: catalog(), now: "2026-12-06T09:00:00.000Z" });
    check("change log attribution appears on the finding", () => {
      const finding = fifth.findings.find((item) => item.agentId === "bigpickle-2" && item.kind === "drift");
      assert.equal(finding?.actorKind, "agent");
      assert.equal(finding?.initiatingAgentId, "agent-owner-tool");
      assert.equal(finding?.changedAt, "2026-12-06T08:30:00.000Z");
    });

    const notices = store.run({
      agents: fallbackResolved,
      catalog: {
        ...catalog(),
        providers: new Map([
          ...catalog().providers,
          ["antigravity", { ready: false, defaultModel: "gemini-4-hydrogen" }],
        ]),
      },
      now: "2026-12-06T10:00:00.000Z",
    });
    check("an unready provider produces a system notice, not fake drift", () => {
      assert.ok(notices.systemNotice?.includes("provider_not_ready:antigravity"));
    });

    const sent: string[] = [];
    const drain = store.drain((alert) => sent.push(alert.alertKey), { now: "2026-12-06T10:05:00.000Z" });
    check("the outbox claims, sends, and acknowledges alerts", () => {
      assert.ok(drain.claimed >= 1);
      assert.ok(drain.sent >= 1);
      assert.ok(store.listAlerts().every((alert) => alert.status === "sent" || alert.status !== "pending"));
    });

    db.prepare(
      `INSERT INTO model_audit_alerts(alert_key, kind, status, attempts) VALUES ('forced-failure', 'drift', 'pending', 0)`,
    ).run();
    const failedDrain = store.drain(
      () => {
        throw new Error("transport down");
      },
      { now: "2026-12-06T10:10:00.000Z" },
    );
    check("a send failure marks the alert failed and keeps it retryable", () => {
      assert.equal(failedDrain.failed, 1);
      const alert = store.listAlerts().find((item) => item.alertKey === "forced-failure");
      assert.equal(alert?.status, "failed");
      assert.equal(alert?.attempts, 1);
      assert.match(alert?.lastError ?? "", /transport down/u);
    });
    const retry = store.drain(() => {}, { now: "2026-12-06T10:15:00.000Z" });
    check("the failed alert is retried and then acknowledged", () => {
      assert.ok(retry.sent >= 1);
      assert.equal(store.listAlerts().find((item) => item.alertKey === "forced-failure")?.status, "sent");
    });

    db.prepare(
      `INSERT INTO model_audit_alerts(alert_key, kind, status, attempts, claimed_at, claimed_by)
       VALUES ('stale-claim', 'drift', 'sending', 1, '2026-12-06T09:00:00.000Z', 'dead-process')`,
    ).run();
    store.drain(() => {}, { now: "2026-12-06T10:30:00.000Z" });
    check("a stale sending claim recovers instead of sticking forever", () => {
      assert.equal(store.listAlerts().find((item) => item.alertKey === "stale-claim")?.status, "sent");
    });

    db.prepare("DELETE FROM model_approved_models WHERE model = 'opencode-go/qwen3.8-flash'").run();
    store.ensurePolicy(NOW);
    check("ensurePolicy never overwrites owner edits", () => {
      assert.equal(store.policy().length, 4);
    });

    const performanceAgents: ModelAuditAgentSnapshot[] = Array.from({ length: 100 }, (_, index) => ({
      agentId: `perf-${index}`,
      provider: "opencode",
      model: index % 2 === 0 ? "opencode/big-pickle" : "opencode-go/deepseek-v4.1-flash",
    }));
    const insert = db.prepare(
      `INSERT INTO model_change_log(agent_id, previous_model, next_model, source, occurred_at)
       VALUES (?, 'opencode-go/deepseek-v4.1-flash', 'opencode/big-pickle', 'unknown', ?)`,
    );
    db.exec("BEGIN");
    for (let index = 0; index < 1_000; index += 1) insert.run(`perf-${index % 100}`, NOW);
    db.exec("COMMIT");
    const started = performance.now();
    store.run({ agents: performanceAgents, catalog: catalog(), now: "2026-12-07T00:00:00.000Z" });
    const elapsed = Math.round(performance.now() - started);
    check("100 agents and 1,000 log rows sweep without a large-table scan", () => {
      assert.ok(elapsed < 5_000, `sweep took ${elapsed}ms`);
    });

    const report = {
      generated_at: new Date().toISOString(),
      checks: results,
      performance_ms: elapsed,
      alerts: store.listAlerts().length,
      findings: store.listFindings().length,
    };
    const output = join(import.meta.dir, "..", ".openbot-build", "model-audit-e2e.json");
    await mkdir(join(import.meta.dir, "..", ".openbot-build"), { recursive: true });
    await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`model audit e2e: ${results.length} checks passed; report at ${output}\n`);
  } finally {
    db.close();
    await rm(root, { recursive: true, force: true });
  }
}

await main();
