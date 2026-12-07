import type {
  ModelAuditBaselineSummary,
  ModelAuditFindingView,
  ModelAuditOpenedEvent,
  ModelAuditRestoreResult,
  ModelAuditSettings,
  ModelAuditSnapshot,
} from "@openbot/contracts/ipc";
import {
  decodeList,
  decodeRecord,
  nullableString,
  requiredBoolean,
  requiredNumber,
  requiredString,
} from "@openbot/contracts/ipc-decoding";
import type { DynamicRecord } from "@openbot/contracts/runtime-values";

function decodeCountMap(value: unknown, label: string): Record<string, number> {
  const record = decodeRecord(value, label);
  const counts: Record<string, number> = {};
  for (const [key, count] of Object.entries(record)) {
    if (typeof count !== "number" || !Number.isFinite(count)) throw new Error(`Invalid ${label}.`);
    counts[key] = count;
  }
  return counts;
}

function decodeBaselineSummary(value: unknown): ModelAuditBaselineSummary {
  const summary = decodeRecord(value, "model audit baseline summary");
  return {
    findingCount: requiredNumber(summary, "findingCount"),
    byKind: decodeCountMap(summary.byKind, "baseline kinds"),
    byReason: decodeCountMap(summary.byReason, "baseline reasons"),
  };
}

function decodeFinding(record: DynamicRecord): ModelAuditFindingView {
  const kind = record.kind;
  if (kind !== "drift" && kind !== "fallback") throw new Error("Invalid model audit finding kind.");
  return {
    findingId: requiredString(record, "findingId"),
    occurrence: requiredNumber(record, "occurrence"),
    kind,
    agentId: requiredString(record, "agentId"),
    currentProvider: nullableString(record, "currentProvider"),
    currentModel: nullableString(record, "currentModel"),
    expectedProvider: nullableString(record, "expectedProvider"),
    expectedModel: nullableString(record, "expectedModel"),
    reason: requiredString(record, "reason"),
    actorKind: requiredString(record, "actorKind"),
    initiatingAgentId: nullableString(record, "initiatingAgentId"),
    changedAt: nullableString(record, "changedAt"),
    detectedAt: requiredString(record, "detectedAt"),
    lastSeenAt: requiredString(record, "lastSeenAt"),
    baseline: requiredBoolean(record, "baseline"),
  };
}

export function decodeModelAuditSettings(value: unknown): ModelAuditSettings {
  const settings = decodeRecord(value, "model audit settings");
  return {
    enabled: requiredBoolean(settings, "enabled"),
    intervalMs: requiredNumber(settings, "intervalMs"),
  };
}

export function decodeModelAuditSnapshot(value: unknown): ModelAuditSnapshot {
  const snapshot = decodeRecord(value, "model audit snapshot");
  const baselineSummary = snapshot.baselineSummary;
  return {
    ...decodeModelAuditSettings(snapshot),
    baselineAt: nullableString(snapshot, "baselineAt"),
    lastAuditAt: nullableString(snapshot, "lastAuditAt"),
    lastSweepAt: nullableString(snapshot, "lastSweepAt"),
    systemNotice: nullableString(snapshot, "systemNotice"),
    baselineSummary: baselineSummary === null ? null : decodeBaselineSummary(baselineSummary),
    findings: decodeList(snapshot.findings, "model audit findings", decodeFinding),
  };
}

export function decodeModelAuditRestoreResult(value: unknown): ModelAuditRestoreResult {
  const result = decodeRecord(value, "model audit restore result");
  return {
    agentId: requiredString(result, "agentId"),
    provider: requiredString(result, "provider"),
    model: requiredString(result, "model"),
  };
}

export function decodeModelAuditOpenedEvent(value: unknown): ModelAuditOpenedEvent {
  const opened = decodeRecord(value, "opened model audit");
  return { agentId: nullableString(opened, "agentId") };
}
