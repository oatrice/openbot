import type { DatabaseSync } from "node:sqlite";
import {
  AGENT_PROVIDER_DESCRIPTORS,
  type AgentProviderStatus,
  type ModelAuditFindingView,
  type ModelAuditSettings,
  type ModelAuditSnapshot,
} from "@openbot/contracts/ipc";
import {
  type ModelAuditAlert,
  type ModelAuditCatalogSnapshot,
  type ModelAuditFinding,
  type ModelAuditProviderState,
  type ModelAuditRunResult,
  ModelAuditStore,
  modelKey,
  readProjectionAgents,
} from "./model-audit";

/** A catalog that has not arrived yet is retried sooner than the normal sweep. */
const WARMUP_INTERVAL_MS = 60 * 1000;

export interface ModelAuditRuntimeModel {
  readonly provider: string;
  readonly id: string;
}

export interface ModelAuditRuntimeOptions {
  readonly db: DatabaseSync;
  /** Current kill-switch settings. Read on every tick so disabling is immediate. */
  readonly settings: () => ModelAuditSettings;
  /** Live provider catalog with readiness, rebuilt on every tick. */
  readonly catalog: () => ModelAuditCatalogSnapshot;
  /** Owner notification path. One call per alert the store drains. */
  readonly notify: (alert: ModelAuditAlert) => void;
  readonly now?: () => string;
  readonly consumerId?: string;
  readonly onError?: (error: unknown) => void;
}

export interface ModelAuditRuntimeRun extends ModelAuditRunResult {
  readonly drained: number;
}

export interface ModelAuditRestoreTarget {
  readonly agentId: string;
  readonly provider: string;
  readonly model: string;
  readonly findingId: string;
}

/**
 * Builds the audit catalog from the live model list and provider readiness.
 * A provider with at least one listed model but an unavailable status is not
 * ready, so the audit records a system notice instead of a fake drift finding.
 */
export function modelAuditCatalogFromProviderStatuses(
  models: readonly ModelAuditRuntimeModel[],
  statuses: readonly Pick<AgentProviderStatus, "id" | "state" | "off">[],
  defaultModelOf: (provider: string) => string = () => "",
): ModelAuditCatalogSnapshot {
  const statusById = new Map<string, Pick<AgentProviderStatus, "id" | "state" | "off">>(
    statuses.map((status) => [status.id, status]),
  );
  const providers = new Map<string, ModelAuditProviderState>();
  const keys = new Set<string>();
  for (const model of models) {
    const status = statusById.get(model.provider);
    const ready =
      statuses.length === 0 ? false : status === undefined ? true : status.state === "available" && status.off !== true;
    const previous = providers.get(model.provider);
    providers.set(model.provider, {
      ready: (previous?.ready ?? true) && ready,
      defaultModel:
        previous?.defaultModel ||
        defaultModelOf(model.provider) ||
        AGENT_PROVIDER_DESCRIPTORS.find((descriptor) => descriptor.id === model.provider)?.defaultModel ||
        "",
    });
    keys.add(modelKey(model.provider, model.id));
  }
  return {
    ready: keys.size > 0 && [...providers.values()].some((provider) => provider.ready),
    providers,
    models: keys,
  };
}

export function findingView(finding: ModelAuditFinding): ModelAuditFindingView {
  return {
    findingId: finding.findingId,
    occurrence: finding.occurrence,
    kind: finding.kind,
    agentId: finding.agentId,
    currentProvider: finding.currentProvider,
    currentModel: finding.currentModel,
    expectedProvider: finding.expectedProvider,
    expectedModel: finding.expectedModel,
    reason: finding.reason,
    actorKind: finding.actorKind,
    initiatingAgentId: finding.initiatingAgentId,
    changedAt: finding.changedAt,
    detectedAt: finding.detectedAt,
    lastSeenAt: finding.lastSeenAt,
    baseline: finding.baseline,
  };
}

/**
 * Powers the model-audit camera at runtime: one immediate sweep once the live
 * catalog is ready, then the configured interval. The store owns findings and
 * alerts; this class only builds the snapshot, drains the outbox, and exposes
 * the open findings for the owner panel.
 */
export class ModelAuditRuntime {
  readonly #db: DatabaseSync;
  readonly #settings: ModelAuditRuntimeOptions["settings"];
  readonly #catalog: ModelAuditRuntimeOptions["catalog"];
  readonly #notify: ModelAuditRuntimeOptions["notify"];
  readonly #now: () => string;
  readonly #consumerId: string;
  readonly #onError: (error: unknown) => void;
  #timer: ReturnType<typeof setTimeout> | null = null;
  /** True while a tick is running, so a reentrant start/restart cannot nest a tick. */
  #ticking = false;
  /** The latest start/stop intent, so a tick that is superseded does not reschedule. */
  #wanted = false;

  constructor(options: ModelAuditRuntimeOptions) {
    this.#db = options.db;
    this.#settings = options.settings;
    this.#catalog = options.catalog;
    this.#notify = options.notify;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#consumerId = options.consumerId ?? "model-audit-runtime";
    this.#onError = options.onError ?? (() => {});
  }

  get running(): boolean {
    return this.#timer !== null;
  }

  /** Runs immediately, then on the configured interval. No-op when disabled. */
  start(): void {
    this.#wanted = true;
    if (!this.#settings().enabled || this.#timer !== null) return;
    this.#tick();
  }

  stop(): void {
    this.#wanted = false;
    if (this.#timer === null) return;
    clearTimeout(this.#timer);
    this.#timer = null;
  }

  /** Applies a settings change without waiting for a restart. */
  restart(): void {
    this.stop();
    this.start();
  }

  runOnce(): ModelAuditRuntimeRun | null {
    if (!this.#settings().enabled) return null;
    try {
      const now = this.#now();
      const store = new ModelAuditStore(this.#db);
      const catalog = this.#catalog();
      const state = store.state();
      // First run must not baseline an empty catalog: wait for provider readiness.
      if (!catalog.ready && state.baselineAt === null) return null;
      const result = store.run({ agents: readProjectionAgents(this.#db), catalog, now });
      const drain = store.drain(this.#notify, { consumerId: this.#consumerId, now });
      return { ...result, drained: drain.sent };
    } catch (error) {
      this.#onError(error);
      return null;
    }
  }

  snapshot(): ModelAuditSnapshot {
    const store = new ModelAuditStore(this.#db);
    const state = store.state();
    return {
      ...this.#settings(),
      baselineAt: state.baselineAt,
      lastAuditAt: state.lastAuditAt,
      lastSweepAt: state.lastSweepAt,
      systemNotice: state.systemNotice,
      baselineSummary: store.baselineSummary(),
      findings: store.listFindings({ resolved: false }).map(findingView),
    };
  }

  /** The expected model for restoring an open drift finding, or null when none is actionable. */
  restoreTarget(agentId: string): ModelAuditRestoreTarget | null {
    const finding = new ModelAuditStore(this.#db).openFinding(agentId, "drift");
    if (!finding?.expectedProvider || !finding.expectedModel) return null;
    return {
      agentId,
      provider: finding.expectedProvider,
      model: finding.expectedModel,
      findingId: finding.findingId,
    };
  }

  #tick(): void {
    if (this.#ticking) return;
    this.#ticking = true;
    try {
      this.#timer = null;
      const run = this.runOnce();
      const settings = this.#settings();
      if (!settings.enabled || !this.#wanted) return;
      const delay = run === null ? Math.min(settings.intervalMs, WARMUP_INTERVAL_MS) : settings.intervalMs;
      this.#timer = setTimeout(() => this.#tick(), delay);
      this.#timer.unref?.();
    } finally {
      this.#ticking = false;
    }
  }
}
