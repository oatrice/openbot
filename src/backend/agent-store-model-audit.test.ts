// @vitest-environment node

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AgentStore } from "./agent-store";
import { runCauseEffect } from "./effect-boundary";
import { ModelAuditStore } from "./model-audit";
import { OpenBotDatabase } from "./openbot-database";

const roots: string[] = [];
const databases: OpenBotDatabase[] = [];

afterEach(async () => {
  for (const database of databases.splice(0)) database.close();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "openbot-model-audit-"));
  roots.push(root);
  const database = new OpenBotDatabase(root);
  databases.push(database);
  const store = new AgentStore(root, join(root, "home"), database);
  await runCauseEffect(store.initialize());
  const agent = await runCauseEffect(
    store.createAgent({
      name: "Audited",
      description: "",
      avatarSeed: "audited",
      avatarHue: null,
    }),
  );
  return { database, store, agent };
}

function countRows(database: OpenBotDatabase): number {
  const row = database.connection.prepare("SELECT COUNT(*) AS count FROM model_change_log").get();
  return Number(row?.count ?? 0);
}

describe("AgentStore model-change audit hook", () => {
  it("appends one row when provider, model, or effort changes", async () => {
    const { database, store, agent } = await setup();
    const updated = await runCauseEffect(
      store.updateAgent(
        {
          agentId: agent.id,
          provider: "claude",
          model: "claude-test-model",
          reasoningEffort: "high",
          changeSource: "tool",
        },
        "agent-initiator",
      ),
    );

    expect(countRows(database)).toBe(1);
    const row = database.connection
      .prepare(
        `SELECT previous_provider, previous_model, previous_effort,
                next_provider, next_model, next_effort,
                initiating_agent_id, source, occurred_at
         FROM model_change_log WHERE agent_id = ? ORDER BY sequence DESC LIMIT 1`,
      )
      .get(agent.id);
    expect(row).toEqual({
      previous_provider: agent.provider,
      previous_model: agent.model,
      previous_effort: agent.reasoningEffort,
      next_provider: "claude",
      next_model: "claude-test-model",
      next_effort: "high",
      initiating_agent_id: "agent-initiator",
      source: "tool",
      occurred_at: updated.updatedAt,
    });
    expect(new ModelAuditStore(database.connection).latestChange(agent.id)).toMatchObject({
      initiatingAgentId: "agent-initiator",
      source: "tool",
      occurredAt: updated.updatedAt,
    });
  });

  it("does not append a row for updates without a model change", async () => {
    const { database, store, agent } = await setup();
    await runCauseEffect(store.updateAgent({ agentId: agent.id, title: "Renamed" }));
    expect(countRows(database)).toBe(0);
  });

  it("keeps the update successful when change logging fails", async () => {
    const { database, store, agent } = await setup();
    database.connection.exec("DROP TABLE model_change_log");
    const updated = await runCauseEffect(
      store.updateAgent({ agentId: agent.id, model: "claude-test-model", changeSource: "owner" }),
    );
    expect(updated.model).toBe("claude-test-model");
  });
});
