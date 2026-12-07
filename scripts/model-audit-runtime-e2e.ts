/**
 * Model audit runtime E2E: drives the real runtime, the real SQLite schema, the
 * real audit/dedupe code and the outbox against a temporary database, then
 * writes a JSON report under .openbot-build/.
 *
 * Run: bun scripts/model-audit-runtime-e2e.ts
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AgentProviderStatus } from "@openbot/contracts/ipc";
import type { ModelAuditAlert, ModelAuditFinding } from "../src/backend/model-audit";
import { ModelAuditStore, modelKey } from "../src/backend/model-audit";
import { ModelAuditRuntime, modelAuditCatalogFromProviderStatuses } from "../src/backend/model-audit-runtime";
import { migrateOpenBotDatabase } from "../src/backend/openbot-database-schema";

const APPLIED_AT = "2026-12-07T00:00:00.000Z";
const NOW = "2026-12-07T04:00:00.000Z";
const MODELS = [
  { provider: "opencode", id: "opencode-go/deepseek-v4.1-flash" },
  { provider: "opencode", id: "opencode/beam-free" },
  { provider: "opencode", id: "opencode/big-pickle" },
  { provider: "antigravity", id: "gemini-4-hydrogen" },
];
const STATUSES: Pick<AgentProviderStatus, "id" | "state" | "off">[] = [
  { id: "opencode", state: "available", off: false },
  { id: "antigravity", state: "available", off: false },
];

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

function insertAgent(
  db: DatabaseSync,
  agent: { id: string; provider: string; model: string },
  sortOrder: number,
): void {
  db.prepare(
    `INSERT INTO projection_agents
       (agent_id, thread_id, model, updated_at, sort_order, agent_json, last_event_sequence)
     VALUES (?, NULL, ?, ?, ?, ?, 1)`,
  ).run(
    agent.id,
    agent.model,
    NOW,
    sortOrder,
    JSON.stringify({ id: agent.id, provider: agent.provider, model: agent.model }),
  );
}

function setAgentModel(db: DatabaseSync, agentId: string, provider: string, model: string): void {
  db.prepare("UPDATE projection_agents SET model = ?, agent_json = ?, updated_at = ? WHERE agent_id = ?").run(
    model,
    JSON.stringify({ id: agentId, provider, model }),
    NOW,
    agentId,
  );
}

const DEFAULT_MODELS: Record<string, string> = {
  opencode: "opencode/beam-free",
  antigravity: "gemini-4-hydrogen",
};

function catalog(models: readonly { provider: string; id: string }[] = MODELS) {
  return modelAuditCatalogFromProviderStatuses(models, STATUSES, (provider) => DEFAULT_MODELS[provider] ?? "");
}

function findingCount(findings: readonly ModelAuditFinding[], predicate: (finding: ModelAuditFinding) => boolean) {
  return findings.filter(predicate).length;
}

async function main(): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "openbot-model-audit-runtime-e2e-"));
  const db = new DatabaseSync(join(root, "openbot.db"));
  try {
    db.exec("PRAGMA foreign_keys = ON");
    migrateOpenBotDatabase(db, { appliedAt: APPLIED_AT });
    const store = new ModelAuditStore(db);

    const bigPickle = Array.from({ length: 10 }, (_, index) => ({
      id: `bigpickle-${index + 1}`,
      provider: "opencode",
      model: "opencode/big-pickle",
    }));
    const hydrogen = Array.from({ length: 14 }, (_, index) => ({
      id: `hydrogen-${index + 1}`,
      provider: "antigravity",
      model: "gemini-4-hydrogen",
    }));
    const approved = { id: "approved-1", provider: "opencode", model: "opencode-go/deepseek-v4.1-flash" };
    for (const [index, agent] of [...bigPickle, ...hydrogen, approved].entries()) insertAgent(db, agent, index);

    const alerts: ModelAuditAlert[] = [];
    let enabled = true;
    const runtime = new ModelAuditRuntime({
      db,
      settings: () => ({ enabled, intervalMs: 6 * 60 * 60 * 1000 }),
      catalog: () => catalog(),
      notify: (alert) => alerts.push(alert),
      now: () => NOW,
    });

    const first = runtime.runOnce();
    check("a normal start finds the 10 big-pickle and 14 gemini agents without a script", () => {
      const run = first;
      assert.ok(run);
      assert.equal(run.findings.length, 24);
      assert.equal(
        findingCount(run.findings, (finding) => finding.agentId.startsWith("bigpickle-")),
        10,
      );
      assert.equal(
        findingCount(run.findings, (finding) => finding.agentId.startsWith("hydrogen-")),
        14,
      );
      const baseline = run.baselineSummary;
      assert.ok(baseline);
      assert.equal(baseline.finding_count, 24);
    });

    check("the first run sends one baseline alert, not one per agent", () => {
      assert.equal(first?.alertsCreated, 1);
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0]?.kind, "first-run-summary");
    });

    const beforeDedupe = alerts.length;
    const second = runtime.runOnce();
    check("a repeated audit run does not duplicate alerts", () => {
      assert.equal(second?.alertsCreated, 0);
      assert.equal(second?.drained, 0);
      assert.equal(alerts.length, beforeDedupe);
    });

    const snapshot = runtime.snapshot();
    check("the panel snapshot exposes open findings and the baseline summary", () => {
      assert.equal(snapshot.findings.length, 24);
      assert.equal(snapshot.baselineSummary?.findingCount, 24);
      assert.equal(snapshot.enabled, true);
      assert.equal(snapshot.intervalMs, 6 * 60 * 60 * 1000);
    });

    db.prepare(
      `INSERT INTO model_change_log(agent_id, previous_provider, previous_model, next_provider, next_model, source, occurred_at)
       VALUES (?, 'opencode', 'opencode-go/deepseek-v4.1-flash', 'opencode', 'opencode/beam-free', 'tool', ?)`,
    ).run("approved-1", NOW);
    setAgentModel(db, "approved-1", "opencode", "opencode/beam-free");
    const removedCatalog = catalog(MODELS.filter((model) => model.id !== "opencode-go/deepseek-v4.1-flash"));
    const removed = new ModelAuditRuntime({
      db,
      settings: () => ({ enabled: true, intervalMs: 6 * 60 * 60 * 1000 }),
      catalog: () => removedCatalog,
      notify: () => {},
      now: () => NOW,
    }).runOnce();
    check("a catalog entry that disappears becomes a catalog_removed finding", () => {
      assert.equal(removed?.findings.find((finding) => finding.agentId === "approved-1")?.reason, "catalog_removed");
    });

    db.prepare(
      `INSERT INTO model_change_log(agent_id, previous_provider, previous_model, next_provider, next_model, source, occurred_at)
       VALUES (?, 'opencode', 'opencode/beam-free', 'opencode', 'opencode-go/deepseek-v4.1-flash', 'owner', ?)`,
    ).run("approved-1", NOW);
    setAgentModel(db, "approved-1", "opencode", "opencode-go/deepseek-v4.1-flash");
    const restored = runtime.runOnce();
    check("the finding resolves when the catalog and the agent recover", () => {
      assert.ok((restored?.resolvedFindingIds.length ?? 0) >= 1);
      assert.equal(store.openFinding("approved-1", "drift"), null);
    });

    db.prepare(
      `INSERT INTO agent_model_expectations(agent_id, provider, model, critical, updated_at, updated_by)
       VALUES ('approved-1', 'opencode', 'opencode-go/deepseek-v4.1-flash', 0, ?, 'owner')`,
    ).run(NOW);
    setAgentModel(db, "approved-1", "opencode", "opencode/big-pickle");
    const mismatch = new ModelAuditRuntime({
      db,
      settings: () => ({ enabled: true, intervalMs: 6 * 60 * 60 * 1000 }),
      catalog: () => catalog(),
      notify: () => {},
      now: () => NOW,
    });
    mismatch.runOnce();
    check("an owner expectation gives the panel a restore target", () => {
      const target = mismatch.restoreTarget("approved-1");
      assert.deepEqual(target && { agentId: target.agentId, provider: target.provider, model: target.model }, {
        agentId: "approved-1",
        provider: "opencode",
        model: "opencode-go/deepseek-v4.1-flash",
      });
    });

    enabled = false;
    const off = new ModelAuditRuntime({
      db,
      settings: () => ({ enabled, intervalMs: 6 * 60 * 60 * 1000 }),
      catalog: () => catalog(),
      notify: () => {
        throw new Error("the kill switch must not notify");
      },
      now: () => NOW,
    });
    check("the kill switch stops the audit and restores the previous behaviour", () => {
      assert.equal(off.runOnce(), null);
      off.start();
      assert.equal(off.running, false);
    });

    const freshRoot = join(root, "fresh.db");
    const fresh = new DatabaseSync(freshRoot);
    try {
      fresh.exec("PRAGMA foreign_keys = ON");
      migrateOpenBotDatabase(fresh, { appliedAt: APPLIED_AT });
      insertAgent(fresh, approved, 0);
      const unready = new ModelAuditRuntime({
        db: fresh,
        settings: () => ({ enabled: true, intervalMs: 6 * 60 * 60 * 1000 }),
        catalog: () => modelAuditCatalogFromProviderStatuses([], STATUSES),
        notify: () => {},
        now: () => NOW,
      });
      check("an unready catalog does not baseline an empty sweep", () => {
        assert.equal(unready.runOnce(), null);
        assert.equal(new ModelAuditStore(fresh).state().baselineAt, null);
      });
    } finally {
      fresh.close();
    }

    const providerStatus = modelAuditCatalogFromProviderStatuses(MODELS, [
      { id: "opencode", state: "available", off: false },
      { id: "antigravity", state: "error", off: false },
    ]);
    check("an unavailable provider is not marked ready", () => {
      assert.equal(providerStatus.providers.get("antigravity")?.ready, false);
      assert.equal(providerStatus.providers.get("opencode")?.ready, true);
      assert.equal(providerStatus.models.has(modelKey("opencode", "opencode/big-pickle")), true);
    });

    const report = {
      generated_at: new Date().toISOString(),
      checks: results,
      findings: store.listFindings().length,
      alerts: store.listAlerts().length,
      drained_alerts: alerts.length,
    };
    const output = join(import.meta.dir, "..", ".openbot-build", "model-audit-runtime-e2e.json");
    await mkdir(join(import.meta.dir, "..", ".openbot-build"), { recursive: true });
    await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`model audit runtime e2e: ${results.length} checks passed; report at ${output}\n`);
  } finally {
    db.close();
    await rm(root, { recursive: true, force: true });
  }
}

await main();
