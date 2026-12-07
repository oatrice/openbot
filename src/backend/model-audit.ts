import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  AGENT_PROVIDER_DESCRIPTORS,
  isFreeOpencodeModel,
  type ModelAuditBaselineSummary,
} from "@openbot/contracts/ipc";
import { type DynamicRecord, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import {
  checkedColumn,
  databaseRow,
  databaseRows,
  optionalStringColumn,
  requiredNumberColumn,
  requiredStringColumn,
} from "./database/database-rows";
import { withTransaction } from "./database/sqlite-transaction";

export type ModelAuditFindingKind = "drift" | "fallback";

export type ModelAuditReason =
  | "expected_mismatch"
  | "catalog_removed"
  | "free_default"
  | "provider_default"
  | "non_standard"
  | "missing_fallback";

export type ModelAuditSource = "tool" | "auto" | "owner" | "unknown";

export type ModelAuditActorKind = "agent" | "owner" | "system" | "unknown";

export type ModelAuditAlertStatus = "pending" | "sending" | "sent" | "failed";

const FINDING_KINDS = ["drift", "fallback"] as const;
const ALERT_STATUSES = ["pending", "sending", "sent", "failed"] as const;
const CHANGE_SOURCES = ["tool", "auto", "owner", "unknown"] as const;
const REASONS = [
  "expected_mismatch",
  "catalog_removed",
  "free_default",
  "provider_default",
  "non_standard",
  "missing_fallback",
] as const;
const ACTOR_KINDS = ["agent", "owner", "system", "unknown"] as const;

export interface ModelApprovedModel {
  readonly provider: string;
  readonly model: string;
}

export interface ModelAuditAgentSnapshot {
  readonly agentId: string;
  readonly provider: string;
  readonly model: string;
  readonly backupModels?: {
    readonly automatic: boolean;
    readonly order: readonly ModelApprovedModel[];
  };
}

export interface ModelAuditProviderState {
  readonly ready: boolean;
  readonly defaultModel: string;
}

export interface ModelAuditCatalogSnapshot {
  readonly ready: boolean;
  readonly providers: ReadonlyMap<string, ModelAuditProviderState>;
  readonly models: ReadonlySet<string>;
}

export interface ModelAuditExpectation {
  readonly agentId: string;
  readonly provider: string | null;
  readonly model: string | null;
  readonly critical: boolean;
}

export interface ModelAuditState {
  readonly baselineAt: string | null;
  readonly lastAuditAt: string | null;
  readonly lastSweepAt: string | null;
  readonly systemNotice: string | null;
}

export interface ModelAuditFinding {
  readonly findingId: string;
  readonly occurrence: number;
  readonly kind: ModelAuditFindingKind;
  readonly agentId: string;
  readonly currentProvider: string | null;
  readonly currentModel: string | null;
  readonly expectedProvider: string | null;
  readonly expectedModel: string | null;
  readonly reason: ModelAuditReason;
  readonly evidence: DynamicRecord;
  readonly actorKind: ModelAuditActorKind;
  readonly initiatingAgentId: string | null;
  readonly changedAt: string | null;
  readonly detectedAt: string;
  readonly lastSeenAt: string;
  readonly baseline: boolean;
  readonly resolvedAt: string | null;
}

export interface ModelAuditAlert {
  readonly alertKey: string;
  readonly findingId: string | null;
  readonly occurrence: number | null;
  readonly agentId: string | null;
  readonly kind: string;
  readonly summary: DynamicRecord | null;
  readonly status: ModelAuditAlertStatus;
  readonly attempts: number;
  readonly claimedAt: string | null;
  readonly claimedBy: string | null;
  readonly sentAt: string | null;
  readonly lastError: string | null;
}

export interface ModelChangeRecord {
  readonly agentId: string;
  readonly previousProvider?: string | null;
  readonly previousModel?: string | null;
  readonly previousEffort?: string | null;
  readonly nextProvider?: string | null;
  readonly nextModel?: string | null;
  readonly nextEffort?: string | null;
  readonly initiatingAgentId?: string | null;
  readonly source?: ModelAuditSource;
  readonly occurredAt?: string;
  readonly detail?: DynamicRecord;
}

export interface ModelAuditRunInput {
  readonly agents: readonly ModelAuditAgentSnapshot[];
  readonly catalog: ModelAuditCatalogSnapshot;
  readonly now?: string;
}

export interface ModelAuditRunResult {
  readonly now: string;
  readonly findings: readonly ModelAuditFinding[];
  readonly resolvedFindingIds: readonly string[];
  readonly alertsCreated: number;
  readonly baselineSummary: DynamicRecord | null;
  readonly systemNotice: string | null;
}

export type ModelAuditNotify = (alert: ModelAuditAlert) => void;

export interface ModelAuditDrainResult {
  readonly claimed: number;
  readonly sent: number;
  readonly failed: number;
}

interface DriftAuditResult {
  readonly finding: ModelAuditFinding | null;
  readonly resolved: string | null;
  readonly firstSeen: boolean;
}

/**
 * The approved policy is a versioned, explicit provider list. It is seeded once,
 * and a catalog outage never removes an entry.
 */
export const MODEL_AUDIT_APPROVED_SEED: readonly ModelApprovedModel[] = [
  { provider: "opencode", model: "opencode-go/deepseek-v4.1-flash" },
  { provider: "opencode", model: "opencode-go/deepseek-v4-pro" },
  { provider: "opencode", model: "opencode-go/gemini-4-argon" },
  { provider: "opencode", model: "opencode-go/glm-5.3-flash" },
  { provider: "opencode", model: "opencode-go/qwen3.8-flash" },
];

/**
 * Proposed critical agents from the 2026-12-06 incident. The owner confirms or
 * changes these; the audit only reads the stored expectation rows.
 */
export const MODEL_AUDIT_CRITICAL_DEFAULTS: readonly string[] = [];

const SUMMARY_ALERT_KEY = "first-run-summary";
const CLAIM_TIMEOUT_MS = 5 * 60 * 1000;

function providerDefault(provider: string): string {
  return AGENT_PROVIDER_DESCRIPTORS.find((descriptor) => descriptor.id === provider)?.defaultModel ?? "";
}

function countMap(value: unknown): Record<string, number> {
  if (!isDynamicRecord(value)) return {};
  const counts: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (typeof count === "number" && Number.isFinite(count)) counts[key] = count;
  }
  return counts;
}

export function modelKey(provider: string, model: string): string {
  return `${provider}\u0000${model}`;
}

function hashId(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

export function driftEpisodeId(input: {
  agentId: string;
  provider: string;
  model: string;
  expectedProvider: string | null;
  expectedModel: string | null;
}): string {
  return hashId(
    [input.agentId, "drift", input.provider, input.model, input.expectedProvider ?? "", input.expectedModel ?? ""].join(
      "|",
    ),
  );
}

export function fallbackEpisodeId(agentId: string): string {
  return hashId([agentId, "fallback"].join("|"));
}

export function alertKeyFor(findingId: string, occurrence: number): string {
  return `episode:${findingId}:${occurrence}`;
}

export function isApprovedModel(policy: readonly ModelApprovedModel[], provider: string, model: string): boolean {
  return policy.some((entry) => entry.provider === provider && entry.model === model);
}

export function hasApprovedFallback(
  policy: readonly ModelApprovedModel[],
  backupModels: ModelAuditAgentSnapshot["backupModels"],
): boolean {
  return (
    backupModels?.order.some(
      (choice) => isApprovedModel(policy, choice.provider, choice.model) && !isFreeOpencodeModel(choice.model, ""),
    ) ?? false
  );
}

function parseRecord(text: string | null): DynamicRecord | null {
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text);
    return isDynamicRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function countValue(row: DynamicRecord | null, key: string): number {
  return row === null ? 0 : requiredNumberColumn(row, key);
}

function findingFromRow(row: DynamicRecord): ModelAuditFinding {
  return {
    findingId: requiredStringColumn(row, "finding_id"),
    occurrence: requiredNumberColumn(row, "occurrence"),
    kind: checkedColumn(row, "kind", FINDING_KINDS),
    agentId: requiredStringColumn(row, "agent_id"),
    currentProvider: optionalStringColumn(row, "current_provider"),
    currentModel: optionalStringColumn(row, "current_model"),
    expectedProvider: optionalStringColumn(row, "expected_provider"),
    expectedModel: optionalStringColumn(row, "expected_model"),
    reason: checkedColumn(row, "reason", REASONS),
    evidence: parseRecord(optionalStringColumn(row, "evidence_json")) ?? {},
    actorKind: checkedColumn(row, "actor_kind", ACTOR_KINDS),
    initiatingAgentId: optionalStringColumn(row, "initiating_agent_id"),
    changedAt: optionalStringColumn(row, "changed_at"),
    detectedAt: requiredStringColumn(row, "detected_at"),
    lastSeenAt: requiredStringColumn(row, "last_seen_at"),
    baseline: requiredNumberColumn(row, "baseline") === 1,
    resolvedAt: optionalStringColumn(row, "resolved_at"),
  };
}

function alertFromRow(row: DynamicRecord): ModelAuditAlert {
  return {
    alertKey: requiredStringColumn(row, "alert_key"),
    findingId: optionalStringColumn(row, "finding_id"),
    occurrence: row.occurrence === null ? null : requiredNumberColumn(row, "occurrence"),
    agentId: optionalStringColumn(row, "agent_id"),
    kind: requiredStringColumn(row, "kind"),
    summary: parseRecord(optionalStringColumn(row, "summary_json")),
    status: checkedColumn(row, "status", ALERT_STATUSES),
    attempts: requiredNumberColumn(row, "attempts"),
    claimedAt: optionalStringColumn(row, "claimed_at"),
    claimedBy: optionalStringColumn(row, "claimed_by"),
    sentAt: optionalStringColumn(row, "sent_at"),
    lastError: optionalStringColumn(row, "last_error"),
  };
}

export class ModelAuditStore {
  constructor(readonly db: DatabaseSync) {}

  ensurePolicy(now = new Date().toISOString(), addedBy = "system:seed"): number {
    const existing = databaseRow(this.db.prepare("SELECT COUNT(*) AS count FROM model_approved_models").get());
    if (countValue(existing, "count") > 0) return 0;
    const insert = this.db.prepare(
      "INSERT INTO model_approved_models(provider, model, added_at, added_by) VALUES (?, ?, ?, ?)",
    );
    withTransaction(this.db, () => {
      for (const entry of MODEL_AUDIT_APPROVED_SEED) insert.run(entry.provider, entry.model, now, addedBy);
    });
    return MODEL_AUDIT_APPROVED_SEED.length;
  }

  policy(): ModelApprovedModel[] {
    return databaseRows(
      this.db.prepare("SELECT provider, model FROM model_approved_models ORDER BY provider, model").all(),
    ).map((row) => ({
      provider: requiredStringColumn(row, "provider"),
      model: requiredStringColumn(row, "model"),
    }));
  }

  expectations(): Map<string, ModelAuditExpectation> {
    const rows = databaseRows(
      this.db.prepare("SELECT agent_id, provider, model, critical FROM agent_model_expectations").all(),
    );
    return new Map(
      rows.map((row) => {
        const agentId = requiredStringColumn(row, "agent_id");
        return [
          agentId,
          {
            agentId,
            provider: optionalStringColumn(row, "provider"),
            model: optionalStringColumn(row, "model"),
            critical: requiredNumberColumn(row, "critical") === 1,
          },
        ];
      }),
    );
  }

  state(): ModelAuditState {
    const row = databaseRow(
      this.db
        .prepare("SELECT baseline_at, last_audit_at, last_sweep_at, system_notice FROM model_audit_state WHERE id = 1")
        .get(),
    );
    if (row === null) {
      return { baselineAt: null, lastAuditAt: null, lastSweepAt: null, systemNotice: null };
    }
    return {
      baselineAt: optionalStringColumn(row, "baseline_at"),
      lastAuditAt: optionalStringColumn(row, "last_audit_at"),
      lastSweepAt: optionalStringColumn(row, "last_sweep_at"),
      systemNotice: optionalStringColumn(row, "system_notice"),
    };
  }

  /** The one-time first-run summary alert, if the baseline sweep has happened. */
  baselineSummary(): ModelAuditBaselineSummary | null {
    const row = databaseRow(
      this.db
        .prepare("SELECT summary_json FROM model_audit_alerts WHERE kind = 'first-run-summary' ORDER BY rowid LIMIT 1")
        .get(),
    );
    const json = row === null ? null : optionalStringColumn(row, "summary_json");
    if (json === null) return null;
    try {
      const parsed = JSON.parse(json);
      if (!isDynamicRecord(parsed)) return null;
      const findingCount = parsed.finding_count;
      if (typeof findingCount !== "number") return null;
      return {
        findingCount,
        byKind: countMap(parsed.by_kind),
        byReason: countMap(parsed.by_reason),
      };
    } catch {
      return null;
    }
  }

  recordChange(change: ModelChangeRecord): void {
    this.db
      .prepare(
        `INSERT INTO model_change_log
           (agent_id, previous_provider, previous_model, previous_effort,
            next_provider, next_model, next_effort,
            initiating_agent_id, source, occurred_at, detail_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        change.agentId,
        change.previousProvider ?? null,
        change.previousModel ?? null,
        change.previousEffort ?? null,
        change.nextProvider ?? null,
        change.nextModel ?? null,
        change.nextEffort ?? null,
        change.initiatingAgentId ?? null,
        change.source ?? "unknown",
        change.occurredAt ?? new Date().toISOString(),
        change.detail ? JSON.stringify(change.detail) : null,
      );
  }

  latestChange(agentId: string): {
    previousProvider: string | null;
    previousModel: string | null;
    previousEffort: string | null;
    source: ModelAuditSource;
    initiatingAgentId: string | null;
    occurredAt: string;
  } | null {
    const row = databaseRow(
      this.db
        .prepare(
          `SELECT previous_provider, previous_model, previous_effort, source, initiating_agent_id, occurred_at
           FROM model_change_log WHERE agent_id = ? ORDER BY sequence DESC LIMIT 1`,
        )
        .get(agentId),
    );
    if (row === null) return null;
    return {
      previousProvider: optionalStringColumn(row, "previous_provider"),
      previousModel: optionalStringColumn(row, "previous_model"),
      previousEffort: optionalStringColumn(row, "previous_effort"),
      source: checkedColumn(row, "source", CHANGE_SOURCES),
      initiatingAgentId: optionalStringColumn(row, "initiating_agent_id"),
      occurredAt: requiredStringColumn(row, "occurred_at"),
    };
  }

  openFinding(agentId: string, kind: ModelAuditFindingKind): ModelAuditFinding | null {
    const row = databaseRow(
      this.db
        .prepare(
          `SELECT * FROM model_audit_findings
           WHERE agent_id = ? AND kind = ? AND resolved_at IS NULL
           ORDER BY occurrence DESC LIMIT 1`,
        )
        .get(agentId, kind),
    );
    return row === null ? null : findingFromRow(row);
  }

  listFindings(options: { resolved?: boolean } = {}): ModelAuditFinding[] {
    const sql =
      options.resolved === undefined
        ? "SELECT * FROM model_audit_findings ORDER BY baseline DESC, last_seen_at DESC"
        : options.resolved
          ? "SELECT * FROM model_audit_findings WHERE resolved_at IS NOT NULL ORDER BY last_seen_at DESC"
          : "SELECT * FROM model_audit_findings WHERE resolved_at IS NULL ORDER BY baseline DESC, last_seen_at DESC";
    return databaseRows(this.db.prepare(sql).all()).map(findingFromRow);
  }

  listAlerts(limit = 50): ModelAuditAlert[] {
    return databaseRows(this.db.prepare("SELECT * FROM model_audit_alerts ORDER BY rowid DESC LIMIT ?").all(limit)).map(
      alertFromRow,
    );
  }

  #resolve(agentId: string, kind: ModelAuditFindingKind, now: string): string | null {
    const open = this.openFinding(agentId, kind);
    if (!open) return null;
    this.db
      .prepare(
        "UPDATE model_audit_findings SET resolved_at = ? WHERE finding_id = ? AND occurrence = ? AND resolved_at IS NULL",
      )
      .run(now, open.findingId, open.occurrence);
    return open.findingId;
  }

  #auditDrift(
    agent: ModelAuditAgentSnapshot,
    expected: ModelAuditExpectation | undefined,
    policy: readonly ModelApprovedModel[],
    catalog: ModelAuditCatalogSnapshot,
    now: string,
  ): DriftAuditResult {
    const providerState = catalog.providers.get(agent.provider);
    const providerReady = providerState?.ready === true;
    const defaultModel = providerState?.defaultModel ?? providerDefault(agent.provider);
    const approved = isApprovedModel(policy, agent.provider, agent.model);
    const free = isFreeOpencodeModel(agent.model, "");
    const explicitExpectation = Boolean(expected?.provider && expected.model);
    const expectationMatches =
      explicitExpectation && expected?.provider === agent.provider && expected?.model === agent.model;
    const approvedMatch = !explicitExpectation && approved && !free;

    if (expectationMatches || approvedMatch) {
      return { finding: null, resolved: this.#resolve(agent.agentId, "drift", now), firstSeen: false };
    }

    const change = this.latestChange(agent.agentId);
    let reason: ModelAuditReason = "non_standard";
    const evidence: [string, unknown][] = [
      ["approved", approved],
      ["free", free],
      ["catalog_ready", catalog.ready],
      ["provider_status", providerReady ? "ready" : "unready"],
      ["default_model", defaultModel],
    ];
    if (explicitExpectation && (expected?.provider !== agent.provider || expected?.model !== agent.model)) {
      reason = "expected_mismatch";
      evidence.push(["expected_provider", expected?.provider ?? null]);
      evidence.push(["expected_model", expected?.model ?? null]);
    } else if (
      change?.previousModel &&
      catalog.ready &&
      providerReady &&
      !catalog.models.has(modelKey(agent.provider, change.previousModel)) &&
      agent.model === defaultModel
    ) {
      reason = "catalog_removed";
      evidence.push(["previous_model", change.previousModel]);
    } else if (free) {
      reason = "free_default";
    } else if (change?.previousModel && agent.model === defaultModel) {
      reason = "provider_default";
      evidence.push(["previous_model", change.previousModel]);
    } else if (!approved) {
      reason = "non_standard";
    }
    const evidenceRecord: DynamicRecord = Object.fromEntries(evidence);

    const actorKind: ModelAuditActorKind =
      change?.source === "tool"
        ? "agent"
        : change?.source === "auto"
          ? "system"
          : change?.source === "owner"
            ? "owner"
            : "unknown";
    const findingId = driftEpisodeId({
      agentId: agent.agentId,
      provider: agent.provider,
      model: agent.model,
      expectedProvider: expected?.provider ?? null,
      expectedModel: expected?.model ?? null,
    });
    const open = this.openFinding(agent.agentId, "drift");

    if (open && open.findingId !== findingId) {
      this.#resolve(agent.agentId, "drift", now);
    }
    const sameEpisode = open && open.findingId === findingId ? open : null;
    if (sameEpisode) {
      this.db
        .prepare(
          `UPDATE model_audit_findings
           SET reason = ?, evidence_json = ?, actor_kind = ?, initiating_agent_id = ?,
               changed_at = ?, last_seen_at = ?
           WHERE finding_id = ? AND occurrence = ? AND resolved_at IS NULL`,
        )
        .run(
          reason,
          JSON.stringify(evidenceRecord),
          actorKind,
          change?.initiatingAgentId ?? null,
          change?.occurredAt ?? null,
          now,
          sameEpisode.findingId,
          sameEpisode.occurrence,
        );
      return {
        finding: {
          ...sameEpisode,
          reason,
          evidence: evidenceRecord,
          actorKind,
          initiatingAgentId: change?.initiatingAgentId ?? null,
          changedAt: change?.occurredAt ?? null,
          lastSeenAt: now,
        },
        resolved: null,
        firstSeen: false,
      };
    }

    const state = this.state();
    const baseline = state.baselineAt === null;
    const occurrence =
      1 +
      countValue(
        databaseRow(
          this.db
            .prepare(
              "SELECT COUNT(*) AS count FROM model_audit_findings WHERE finding_id = ? AND resolved_at IS NOT NULL",
            )
            .get(findingId),
        ),
        "count",
      );
    this.db
      .prepare(
        `INSERT INTO model_audit_findings
           (finding_id, occurrence, kind, agent_id, current_provider, current_model,
            expected_provider, expected_model, reason, evidence_json,
            actor_kind, initiating_agent_id, changed_at, detected_at, last_seen_at, baseline, resolved_at)
         VALUES (?, ?, 'drift', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        findingId,
        occurrence,
        agent.agentId,
        agent.provider,
        agent.model,
        expected?.provider ?? null,
        expected?.model ?? null,
        reason,
        JSON.stringify(evidenceRecord),
        actorKind,
        change?.initiatingAgentId ?? null,
        change?.occurredAt ?? null,
        now,
        now,
        baseline ? 1 : 0,
      );
    return {
      finding: {
        findingId,
        occurrence,
        kind: "drift",
        agentId: agent.agentId,
        currentProvider: agent.provider,
        currentModel: agent.model,
        expectedProvider: expected?.provider ?? null,
        expectedModel: expected?.model ?? null,
        reason,
        evidence: evidenceRecord,
        actorKind,
        initiatingAgentId: change?.initiatingAgentId ?? null,
        changedAt: change?.occurredAt ?? null,
        detectedAt: now,
        lastSeenAt: now,
        baseline,
        resolvedAt: null,
      },
      resolved: open ? open.findingId : null,
      firstSeen: true,
    };
  }

  #auditFallback(
    agent: ModelAuditAgentSnapshot,
    expected: ModelAuditExpectation | undefined,
    policy: readonly ModelApprovedModel[],
    now: string,
  ): DriftAuditResult {
    if (!expected?.critical) return { finding: null, resolved: null, firstSeen: false };
    if (hasApprovedFallback(policy, agent.backupModels)) {
      return { finding: null, resolved: this.#resolve(agent.agentId, "fallback", now), firstSeen: false };
    }
    const findingId = fallbackEpisodeId(agent.agentId);
    const open = this.openFinding(agent.agentId, "fallback");
    if (open && open.findingId === findingId) {
      this.db
        .prepare(
          "UPDATE model_audit_findings SET last_seen_at = ?, evidence_json = ? WHERE finding_id = ? AND occurrence = ? AND resolved_at IS NULL",
        )
        .run(now, JSON.stringify({ critical: true }), findingId, open.occurrence);
      return { finding: { ...open, lastSeenAt: now }, resolved: null, firstSeen: false };
    }
    const state = this.state();
    const baseline = state.baselineAt === null;
    const occurrence =
      1 +
      countValue(
        databaseRow(
          this.db
            .prepare(
              "SELECT COUNT(*) AS count FROM model_audit_findings WHERE finding_id = ? AND resolved_at IS NOT NULL",
            )
            .get(findingId),
        ),
        "count",
      );
    this.db
      .prepare(
        `INSERT INTO model_audit_findings
           (finding_id, occurrence, kind, agent_id, current_provider, current_model,
            expected_provider, expected_model, reason, evidence_json,
            actor_kind, initiating_agent_id, changed_at, detected_at, last_seen_at, baseline, resolved_at)
         VALUES (?, ?, 'fallback', ?, NULL, NULL, NULL, NULL, 'missing_fallback', ?, 'unknown', NULL, NULL, ?, ?, ?, NULL)`,
      )
      .run(findingId, occurrence, agent.agentId, JSON.stringify({ critical: true }), now, now, baseline ? 1 : 0);
    return {
      finding: {
        findingId,
        occurrence,
        kind: "fallback",
        agentId: agent.agentId,
        currentProvider: null,
        currentModel: null,
        expectedProvider: null,
        expectedModel: null,
        reason: "missing_fallback",
        evidence: { critical: true },
        actorKind: "unknown",
        initiatingAgentId: null,
        changedAt: null,
        detectedAt: now,
        lastSeenAt: now,
        baseline,
        resolvedAt: null,
      },
      resolved: open ? open.findingId : null,
      firstSeen: true,
    };
  }

  run(input: ModelAuditRunInput): ModelAuditRunResult {
    const now = input.now ?? new Date().toISOString();
    this.ensurePolicy(now);
    const policy = this.policy();
    const expectations = this.expectations();
    const stateBefore = this.state();
    const findings: ModelAuditFinding[] = [];
    const openedFindings: ModelAuditFinding[] = [];
    const resolvedFindingIds: string[] = [];
    const notices: string[] = [];
    let alertsCreated = 0;

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO model_audit_state(id, baseline_at, last_audit_at, last_sweep_at, system_notice)
           VALUES (1, NULL, NULL, NULL, NULL)
           ON CONFLICT(id) DO NOTHING`,
        )
        .run();

      for (const agent of input.agents) {
        const expected = expectations.get(agent.agentId);
        const providerState = input.catalog.providers.get(agent.provider);
        if (!input.catalog.ready || !providerState?.ready) {
          notices.push(input.catalog.ready ? `provider_not_ready:${agent.provider}` : "catalog_not_ready");
        } else {
          const drift = this.#auditDrift(agent, expected, policy, input.catalog, now);
          if (drift.finding) findings.push(drift.finding);
          if (drift.finding && drift.firstSeen) openedFindings.push(drift.finding);
          if (drift.resolved) resolvedFindingIds.push(drift.resolved);
        }
        const fallback = this.#auditFallback(agent, expected, policy, now);
        if (fallback.finding) findings.push(fallback.finding);
        if (fallback.finding && fallback.firstSeen) openedFindings.push(fallback.finding);
        if (fallback.resolved) resolvedFindingIds.push(fallback.resolved);
      }

      const baselineAt = stateBefore.baselineAt;
      if (baselineAt === null) {
        this.db
          .prepare("UPDATE model_audit_findings SET baseline = 1 WHERE baseline = 0 AND resolved_at IS NULL")
          .run();
        const counts = databaseRows(
          this.db
            .prepare(
              `SELECT kind, reason, COUNT(*) AS count FROM model_audit_findings
               WHERE resolved_at IS NULL GROUP BY kind, reason ORDER BY kind, reason`,
            )
            .all(),
        );
        const byKind = new Map<string, number>();
        const byReason = new Map<string, number>();
        let findingCount = 0;
        for (const row of counts) {
          const kind = requiredStringColumn(row, "kind");
          const reason = requiredStringColumn(row, "reason");
          const count = requiredNumberColumn(row, "count");
          findingCount += count;
          byKind.set(kind, (byKind.get(kind) ?? 0) + count);
          byReason.set(reason, (byReason.get(reason) ?? 0) + count);
        }
        const summary: DynamicRecord = {
          finding_count: findingCount,
          by_kind: Object.fromEntries(byKind),
          by_reason: Object.fromEntries(byReason),
        };
        this.db
          .prepare(
            "INSERT OR IGNORE INTO model_audit_alerts(alert_key, kind, summary_json, status, attempts) VALUES (?, 'first-run-summary', ?, 'pending', 0)",
          )
          .run(SUMMARY_ALERT_KEY, JSON.stringify(summary));
        alertsCreated += 1;
      } else {
        for (const finding of openedFindings) {
          const key = alertKeyFor(finding.findingId, finding.occurrence);
          const summary: DynamicRecord = {
            reason: finding.reason,
            provider: finding.currentProvider,
            model: finding.currentModel,
          };
          const inserted = this.db
            .prepare(
              `INSERT OR IGNORE INTO model_audit_alerts
                 (alert_key, finding_id, occurrence, agent_id, kind, summary_json, status, attempts)
               VALUES (?, ?, ?, ?, ?, ?, 'pending', 0)`,
            )
            .run(key, finding.findingId, finding.occurrence, finding.agentId, finding.kind, JSON.stringify(summary));
          alertsCreated += inserted.changes > 0 ? 1 : 0;
        }
      }

      const notice = notices.length > 0 ? [...new Set(notices)].join(",") : null;
      this.db
        .prepare(
          `UPDATE model_audit_state
           SET baseline_at = COALESCE(baseline_at, ?), last_audit_at = ?, last_sweep_at = ?, system_notice = ?
           WHERE id = 1`,
        )
        .run(baselineAt === null ? now : null, now, now, notice);
    });

    return {
      now,
      findings,
      resolvedFindingIds,
      alertsCreated,
      baselineSummary: stateBefore.baselineAt === null ? this.summary() : null,
      systemNotice: notices.length > 0 ? [...new Set(notices)].join(",") : null,
    };
  }

  summary(): DynamicRecord | null {
    const row = databaseRow(
      this.db.prepare("SELECT summary_json FROM model_audit_alerts WHERE alert_key = ?").get(SUMMARY_ALERT_KEY),
    );
    return row === null ? null : parseRecord(optionalStringColumn(row, "summary_json"));
  }

  /**
   * At-least-once delivery: claim one row at a time, send it, then mark it sent
   * or failed. A stale `sending` claim older than five minutes is retried.
   */
  drain(
    notify: ModelAuditNotify,
    options: { consumerId?: string; now?: string; limit?: number } = {},
  ): ModelAuditDrainResult {
    const now = options.now ?? new Date().toISOString();
    const consumerId = options.consumerId ?? "model-audit";
    const staleBefore = new Date(new Date(now).getTime() - CLAIM_TIMEOUT_MS).toISOString();
    this.db
      .prepare(
        `UPDATE model_audit_alerts
         SET status = 'failed', last_error = 'stale claim'
         WHERE status = 'sending' AND claimed_at IS NOT NULL AND claimed_at < ?`,
      )
      .run(staleBefore);

    let claimed = 0;
    let sent = 0;
    let failed = 0;
    const limit = options.limit ?? 25;
    const attempted = new Set<string>();
    for (let index = 0; index < limit; index += 1) {
      const candidates = databaseRows(
        this.db
          .prepare(
            `SELECT alert_key FROM model_audit_alerts
             WHERE status IN ('pending', 'failed') AND attempts < 3
             ORDER BY rowid`,
          )
          .all(),
      );
      const candidate = candidates.find((row) => !attempted.has(requiredStringColumn(row, "alert_key")));
      if (!candidate) break;
      const alertKey = requiredStringColumn(candidate, "alert_key");
      attempted.add(alertKey);
      const claim = this.db
        .prepare(
          `UPDATE model_audit_alerts
           SET status = 'sending', attempts = attempts + 1, claimed_at = ?, claimed_by = ?
           WHERE alert_key = ? AND status IN ('pending', 'failed') AND attempts < 3`,
        )
        .run(now, consumerId, alertKey);
      if (claim.changes === 0) continue;
      claimed += 1;
      const alert = this.alert(alertKey);
      if (!alert) continue;
      try {
        notify(alert);
        this.db
          .prepare("UPDATE model_audit_alerts SET status = 'sent', sent_at = ?, last_error = NULL WHERE alert_key = ?")
          .run(now, alert.alertKey);
        sent += 1;
      } catch (error) {
        this.db
          .prepare("UPDATE model_audit_alerts SET status = 'failed', last_error = ? WHERE alert_key = ?")
          .run(error instanceof Error ? error.message : String(error), alert.alertKey);
        failed += 1;
      }
    }
    return { claimed, sent, failed };
  }

  alert(alertKey: string): ModelAuditAlert | null {
    const row = databaseRow(this.db.prepare("SELECT * FROM model_audit_alerts WHERE alert_key = ?").get(alertKey));
    return row === null ? null : alertFromRow(row);
  }
}

function modelChoice(value: unknown): ModelApprovedModel | null {
  if (!isDynamicRecord(value)) return null;
  const provider = value.provider;
  const model = value.model;
  if (!isString(provider) || !isString(model)) return null;
  return { provider, model };
}

export function readProjectionAgents(db: DatabaseSync): ModelAuditAgentSnapshot[] {
  const rows = databaseRows(db.prepare("SELECT agent_json FROM projection_agents ORDER BY agent_id").all());
  const agents: ModelAuditAgentSnapshot[] = [];
  for (const row of rows) {
    const record = parseRecord(requiredStringColumn(row, "agent_json"));
    if (record === null) continue;
    const agentId = record.id;
    const provider = record.provider;
    const model = record.model;
    if (!isString(agentId) || !isString(provider) || !isString(model)) continue;
    const backup = record.backupModels;
    const order: ModelApprovedModel[] = [];
    if (isDynamicRecord(backup) && Array.isArray(backup.order)) {
      for (const choice of backup.order) {
        const parsed = modelChoice(choice);
        if (parsed) order.push(parsed);
      }
    }
    agents.push(
      order.length > 0
        ? {
            agentId,
            provider,
            model,
            backupModels: { automatic: isDynamicRecord(backup) && backup.automatic === true, order },
          }
        : { agentId, provider, model },
    );
  }
  return agents;
}
