// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HARNESS_APPLIED_AT } from "./migration-harness";
import type { ModelAuditCatalogSnapshot } from "./model-audit";
import { ModelAuditRuntime } from "./model-audit-runtime";
import { migrateOpenBotDatabase } from "./openbot-database-schema";

const NOT_READY: ModelAuditCatalogSnapshot = { ready: false, providers: new Map(), models: new Set() };

const databases: DatabaseSync[] = [];

function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  migrateOpenBotDatabase(db, { appliedAt: HARNESS_APPLIED_AT });
  return db;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  for (const db of databases.splice(0)) db.close();
});

describe("ModelAuditRuntime scheduling", () => {
  it("keeps a single timer when restart runs inside a tick", () => {
    const db = database();
    let runtime: ModelAuditRuntime;
    let catalogCalls = 0;
    runtime = new ModelAuditRuntime({
      db,
      settings: () => ({ enabled: true, intervalMs: 60_000 }),
      // A settings change triggered from inside a sweep is the reentrant case.
      catalog: () => {
        catalogCalls += 1;
        if (catalogCalls === 1) runtime.restart();
        return NOT_READY;
      },
      notify: () => {},
    });

    runtime.start();

    expect(vi.getTimerCount()).toBe(1);
    runtime.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not reschedule when stop runs inside a tick", () => {
    const db = database();
    let runtime: ModelAuditRuntime;
    let catalogCalls = 0;
    runtime = new ModelAuditRuntime({
      db,
      settings: () => ({ enabled: true, intervalMs: 60_000 }),
      catalog: () => {
        catalogCalls += 1;
        if (catalogCalls === 1) runtime.stop();
        return NOT_READY;
      },
      notify: () => {},
    });

    runtime.start();

    expect(runtime.running).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stays idempotent across repeated restarts", () => {
    const db = database();
    const runtime = new ModelAuditRuntime({
      db,
      settings: () => ({ enabled: true, intervalMs: 60_000 }),
      catalog: () => NOT_READY,
      notify: () => {},
    });

    runtime.start();
    runtime.restart();
    runtime.restart();

    expect(vi.getTimerCount()).toBe(1);
    runtime.stop();
  });
});
