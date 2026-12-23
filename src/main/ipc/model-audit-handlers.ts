import {
  clampModelAuditIntervalMs,
  isModelAuditSettingsInput,
  type ModelAuditRestoreInput,
  type ModelAuditRestoreResult,
  type ModelAuditSettingsInput,
} from "@openbot/contracts/ipc";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { ModelAuditRuntime } from "../../backend/model-audit-runtime";
import type { ModelAuditPreferenceStore } from "../model-audit-preference-store";
import { handler, type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";

export interface ModelAuditIpcDependencies {
  runtime: Pick<ModelAuditRuntime, "snapshot" | "restoreTarget" | "runOnce" | "restart">;
  settings: Pick<ModelAuditPreferenceStore, "get" | "set">;
  /** Restores through AgentService.updateAgent so model_change_log records the owner change. */
  restoreModel: (input: { agentId: string; provider: string; model: string }) => Promise<void>;
}

function parseRestore(value: unknown): ModelAuditRestoreInput {
  if (!isDynamicRecord(value) || !isString(value.agentId) || value.agentId.length === 0)
    throw new Error("Invalid model audit restore request.");
  return { agentId: value.agentId };
}

function parseSettings(value: unknown): ModelAuditSettingsInput {
  if (!isDynamicRecord(value)) throw new Error("Invalid model audit settings.");
  // Bound the interval at the boundary too: the store clamps as well, but a
  // caller must never hand an out-of-range interval to the runtime.
  const bounded =
    typeof value.intervalMs === "number" && Number.isFinite(value.intervalMs)
      ? { ...value, intervalMs: clampModelAuditIntervalMs(value.intervalMs) }
      : value;
  if (!isModelAuditSettingsInput(bounded)) throw new Error("Invalid model audit settings.");
  return bounded;
}

export function modelAuditIpcHandlers({
  runtime,
  settings,
  restoreModel,
}: ModelAuditIpcDependencies): Pick<IpcGroupHandlers, "modelAudit"> {
  return {
    modelAudit: {
      findings: handler(() => runtime.snapshot()),
      getSettings: handler(() => settings.get()),
      setSettings: payloadHandler(parseSettings, (input) => {
        const next = runCauseEffect(settings.set(input));
        runtime.restart();
        return next;
      }),
      restore: payloadHandler(parseRestore, async ({ agentId }): Promise<ModelAuditRestoreResult> => {
        const target = runtime.restoreTarget(agentId);
        if (!target) throw new Error("The expected model is not available to restore.");
        try {
          await restoreModel({ agentId, provider: target.provider, model: target.model });
        } finally {
          // Re-sync even when the restore fails, so the panel never keeps stale drift.
          runtime.runOnce();
        }
        return { agentId, provider: target.provider, model: target.model };
      }),
    },
  };
}
