// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  decodeModelAuditOpenedEvent,
  decodeModelAuditRestoreResult,
  decodeModelAuditSettings,
  decodeModelAuditSnapshot,
} from "./model-audit-decoding";

const snapshot = {
  enabled: true,
  intervalMs: 21_600_000,
  baselineAt: "2026-12-07T00:00:00.000Z",
  lastAuditAt: "2026-12-07T04:00:00.000Z",
  lastSweepAt: null,
  systemNotice: null,
  baselineSummary: { findingCount: 1, byKind: { drift: 1 }, byReason: { free_default: 1 } },
  findings: [
    {
      findingId: "finding-1",
      occurrence: 1,
      kind: "drift",
      agentId: "agent-1",
      currentProvider: "opencode",
      currentModel: "opencode/big-pickle",
      expectedProvider: "opencode",
      expectedModel: "opencode-go/deepseek-v4.1-flash",
      reason: "expected_mismatch",
      actorKind: "agent",
      initiatingAgentId: null,
      changedAt: null,
      detectedAt: "2026-12-07T04:00:00.000Z",
      lastSeenAt: "2026-12-07T04:00:00.000Z",
      baseline: false,
    },
  ],
};

describe("model audit decoding", () => {
  it("decodes a findings snapshot", () => {
    expect(decodeModelAuditSnapshot(snapshot).findings[0]?.agentId).toBe("agent-1");
  });

  it("rejects an unknown finding kind", () => {
    expect(() =>
      decodeModelAuditSnapshot({ ...snapshot, findings: [{ ...snapshot.findings[0], kind: "mystery" }] }),
    ).toThrow();
  });

  it("rejects a non-numeric count map", () => {
    expect(() =>
      decodeModelAuditSnapshot({
        ...snapshot,
        baselineSummary: { ...snapshot.baselineSummary, byKind: { drift: "1" } },
      }),
    ).toThrow();
  });

  it("decodes settings and results", () => {
    expect(decodeModelAuditSettings({ enabled: false, intervalMs: 60_000 })).toEqual({
      enabled: false,
      intervalMs: 60_000,
    });
    expect(decodeModelAuditRestoreResult({ agentId: "agent-1", provider: "opencode", model: "m" })).toEqual({
      agentId: "agent-1",
      provider: "opencode",
      model: "m",
    });
    expect(decodeModelAuditOpenedEvent({ agentId: null })).toEqual({ agentId: null });
  });
});
