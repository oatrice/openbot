import {
  type ModelAuditSettings,
  type ModelAuditSettingsInput,
  modelAuditSettingsWithDefaults,
} from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { type PreferenceFileFailure, PreferenceStore } from "./preference-file";

export const MODEL_AUDIT_PREFERENCE_FILE = "openbot-model-audit-v1.json";

/** Host setting that powers the runtime audit and doubles as its kill switch. */
export class ModelAuditPreferenceStore {
  readonly #store: PreferenceStore<ModelAuditSettingsInput>;

  constructor(path: string) {
    this.#store = new PreferenceStore<ModelAuditSettingsInput>({
      path,
      defaultValue: {},
      decode: (parsed) => {
        if (!isDynamicRecord(parsed) || parsed.version !== 1) return null;
        return {
          ...(typeof parsed.enabled === "boolean" ? { enabled: parsed.enabled } : {}),
          ...(typeof parsed.intervalMs === "number" && Number.isFinite(parsed.intervalMs)
            ? { intervalMs: parsed.intervalMs }
            : {}),
        };
      },
    });
  }

  load(): Effect.Effect<void, PreferenceFileFailure> {
    return this.#store.load();
  }

  /** Defaults are the safe state: audit on, six-hour sweep. */
  get(): ModelAuditSettings {
    return modelAuditSettingsWithDefaults(this.#store.get());
  }

  readonly set = Effect.fn("ModelAuditPreference.set")((input: ModelAuditSettingsInput) => {
    const next = modelAuditSettingsWithDefaults({ ...this.#store.get(), ...input });
    return this.#store.set(next).pipe(Effect.map(() => this.get()));
  });
}
