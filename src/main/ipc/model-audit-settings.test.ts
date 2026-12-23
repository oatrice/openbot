import { describe, expect, it } from "vitest";
import {
  isModelAuditSettingsInput,
  MODEL_AUDIT_MAX_INTERVAL_MS,
  MODEL_AUDIT_MIN_INTERVAL_MS,
} from "../../../packages/contracts/src/ipc-model-audit";

describe("isModelAuditSettingsInput", () => {
  it("accepts the enabled flag alone", () => {
    expect(isModelAuditSettingsInput({ enabled: false })).toBe(true);
  });

  it("accepts an interval inside the supported range", () => {
    expect(isModelAuditSettingsInput({ intervalMs: MODEL_AUDIT_MIN_INTERVAL_MS })).toBe(true);
    expect(isModelAuditSettingsInput({ intervalMs: MODEL_AUDIT_MAX_INTERVAL_MS })).toBe(true);
  });

  it("rejects an interval outside the supported range", () => {
    expect(isModelAuditSettingsInput({ intervalMs: MODEL_AUDIT_MIN_INTERVAL_MS - 1 })).toBe(false);
    expect(isModelAuditSettingsInput({ intervalMs: MODEL_AUDIT_MAX_INTERVAL_MS + 1 })).toBe(false);
  });

  it("rejects a non-finite interval", () => {
    expect(isModelAuditSettingsInput({ intervalMs: Number.POSITIVE_INFINITY })).toBe(false);
    expect(isModelAuditSettingsInput({ intervalMs: Number.NaN })).toBe(false);
  });
});
