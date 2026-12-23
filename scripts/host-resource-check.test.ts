import { describe, expect, it } from "vitest";
import { evaluateResources, overallLevel, type ResourceSample } from "./host-resource-check";

const GIB = 1024 ** 3;

function sample(overrides: Partial<ResourceSample> = {}): ResourceSample {
  return {
    memoryTotalBytes: 15 * GIB,
    memoryAvailableBytes: 11 * GIB,
    swapTotalBytes: 2 * GIB,
    swapFreeBytes: 2 * GIB,
    loadAverage1m: 2,
    cpuCount: 4,
    diskTotalBytes: 145 * GIB,
    diskFreeBytes: 100 * GIB,
    ...overrides,
  };
}

function level(sampleValue: ResourceSample, name: string): string {
  return evaluateResources(sampleValue).find((check) => check.name === name)?.level ?? "missing";
}

describe("host resource checks", () => {
  it("reports a calm host as ok", () => {
    expect(overallLevel(evaluateResources(sample()))).toBe("ok");
  });

  it("warns when available memory is low and is critical below 10%", () => {
    expect(level(sample({ memoryAvailableBytes: 2.5 * GIB }), "memory")).toBe("warn");
    expect(level(sample({ memoryAvailableBytes: 1 * GIB }), "memory")).toBe("critical");
  });

  it("warns when swap use passes 50% and is critical at 80%", () => {
    expect(level(sample({ swapFreeBytes: 0.8 * GIB }), "swap")).toBe("warn");
    expect(level(sample({ swapFreeBytes: 0.2 * GIB }), "swap")).toBe("critical");
  });

  it("reads load per CPU, not the raw load", () => {
    expect(level(sample({ loadAverage1m: 32, cpuCount: 4 }), "load")).toBe("critical");
    expect(level(sample({ loadAverage1m: 8, cpuCount: 8 }), "load")).toBe("ok");
  });

  it("warns when the disk passes 80% and is critical at 90%", () => {
    expect(level(sample({ diskFreeBytes: 20 * GIB }), "disk")).toBe("warn");
    expect(level(sample({ diskFreeBytes: 10 * GIB }), "disk")).toBe("critical");
  });

  it("ignores swap when the host has none", () => {
    expect(level(sample({ swapTotalBytes: 0, swapFreeBytes: 0 }), "swap")).toBe("ok");
  });
});
