import { isDynamicRecord } from "./runtime-values";

export const MODEL_AUDIT_DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const MODEL_AUDIT_MIN_INTERVAL_MS = 60 * 1000;
export const MODEL_AUDIT_MAX_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const MODEL_AUDIT_FINDING_KINDS = ["drift", "fallback"] as const;
export type ModelAuditFindingKind = (typeof MODEL_AUDIT_FINDING_KINDS)[number];

export interface ModelAuditSettings {
  enabled: boolean;
  intervalMs: number;
}

export interface ModelAuditSettingsInput {
  enabled?: boolean;
  intervalMs?: number;
}

export interface ModelAuditBaselineSummary {
  findingCount: number;
  byKind: Record<string, number>;
  byReason: Record<string, number>;
}

export interface ModelAuditFindingView {
  findingId: string;
  occurrence: number;
  kind: ModelAuditFindingKind;
  agentId: string;
  currentProvider: string | null;
  currentModel: string | null;
  expectedProvider: string | null;
  expectedModel: string | null;
  reason: string;
  actorKind: string;
  initiatingAgentId: string | null;
  changedAt: string | null;
  detectedAt: string;
  lastSeenAt: string;
  baseline: boolean;
}

export interface ModelAuditSnapshot extends ModelAuditSettings {
  baselineAt: string | null;
  lastAuditAt: string | null;
  lastSweepAt: string | null;
  systemNotice: string | null;
  baselineSummary: ModelAuditBaselineSummary | null;
  findings: ModelAuditFindingView[];
}

export interface ModelAuditRestoreInput {
  agentId: string;
}

export interface ModelAuditRestoreResult {
  agentId: string;
  provider: string;
  model: string;
}

export interface ModelAuditOpenedEvent {
  agentId: string | null;
}

export function clampModelAuditIntervalMs(value: number): number {
  if (!Number.isFinite(value)) return MODEL_AUDIT_DEFAULT_INTERVAL_MS;
  return Math.min(MODEL_AUDIT_MAX_INTERVAL_MS, Math.max(MODEL_AUDIT_MIN_INTERVAL_MS, Math.round(value)));
}

export function modelAuditSettingsWithDefaults(input: ModelAuditSettingsInput | null): ModelAuditSettings {
  return {
    enabled: input?.enabled ?? true,
    intervalMs:
      input?.intervalMs === undefined ? MODEL_AUDIT_DEFAULT_INTERVAL_MS : clampModelAuditIntervalMs(input.intervalMs),
  };
}

export function isModelAuditSettingsInput(value: unknown): value is ModelAuditSettingsInput {
  if (!isDynamicRecord(value)) return false;
  if (value.enabled !== undefined && typeof value.enabled !== "boolean") return false;
  if (value.intervalMs !== undefined) {
    if (typeof value.intervalMs !== "number" || !Number.isFinite(value.intervalMs)) return false;
    if (value.intervalMs < MODEL_AUDIT_MIN_INTERVAL_MS || value.intervalMs > MODEL_AUDIT_MAX_INTERVAL_MS) return false;
  }
  return true;
}
