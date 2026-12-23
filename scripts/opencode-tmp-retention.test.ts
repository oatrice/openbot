import { describe, expect, it } from "vitest";
import {
  decideRetention,
  matchesPattern,
  planCleanup,
  type RetentionEntry,
  type RetentionPolicy,
} from "./opencode-tmp-retention";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const GIB = 1024 ** 3;
const NOW = 1_800_000_000_000;

const policy: RetentionPolicy = { minAgeMs: 7 * DAY, activeWindowMs: DAY, keep: ["*.db", "oc.db-wal"] };

function entry(name: string, ageMs: number, sizeBytes = GIB): RetentionEntry {
  return { name, path: `/tmp/opencode/${name}`, sizeBytes, newestMtimeMs: NOW - ageMs, readable: true };
}

describe("pattern matching", () => {
  it("matches exact names and star patterns", () => {
    expect(matchesPattern("oc.db", "*.db")).toBe(true);
    expect(matchesPattern("upstream-work", "upstream-*")).toBe(true);
    expect(matchesPattern("my-upstream-work", "upstream-*")).toBe(false);
    expect(matchesPattern("oc2.db", "oc.db")).toBe(false);
  });
});

describe("retention decisions", () => {
  it("protects database files", () => {
    const [decision] = decideRetention([entry("oc2.db", 30 * DAY)], policy, NOW);
    expect(decision?.reason).toBe("protected");
  });

  it("keeps a folder that changed in the last day", () => {
    const [decision] = decideRetention([entry("wt-advisor-202", 2 * HOUR)], policy, NOW);
    expect(decision?.reason).toBe("active");
  });

  it("keeps a folder inside the minimum age", () => {
    const [decision] = decideRetention([entry("old-build", 3 * DAY)], policy, NOW);
    expect(decision?.reason).toBe("recent");
  });

  it("expires a folder that is old and not active", () => {
    const [decision] = decideRetention([entry("upstream-work", 20 * DAY)], policy, NOW);
    expect(decision?.action).toBe("delete");
  });

  it("keeps an entry that it cannot read", () => {
    const [decision] = decideRetention([{ ...entry("locked", 30 * DAY), readable: false }], policy, NOW);
    expect(decision?.action).toBe("keep");
  });
});

describe("cleanup plan", () => {
  const entries = [
    entry("old-a", 30 * DAY, 2 * GIB),
    entry("old-b", 20 * DAY, 2 * GIB),
    entry("oc.db", 30 * DAY, 3 * GIB),
  ];

  it("deletes nothing when the disk is below the target", () => {
    const plan = planCleanup(entries, policy, { totalBytes: 100 * GIB, freeBytes: 50 * GIB }, 80, NOW);
    expect(plan.reclaimBytes).toBe(0);
    expect(plan.decisions.every((decision) => decision.action === "keep")).toBe(true);
  });

  it("reclaims only what the target needs, oldest first", () => {
    const plan = planCleanup(entries, policy, { totalBytes: 100 * GIB, freeBytes: 15 * GIB }, 80, NOW);
    expect(plan.neededBytes).toBe(5 * GIB);
    expect(plan.reclaimBytes).toBe(4 * GIB);
    expect(plan.decisions.filter((decision) => decision.action === "delete").map((decision) => decision.name)).toEqual([
      "old-a",
      "old-b",
    ]);
  });

  it("reclaims every expired entry with force", () => {
    const plan = planCleanup(entries, policy, { totalBytes: 100 * GIB, freeBytes: 50 * GIB }, 80, NOW, true);
    expect(plan.reclaimBytes).toBe(4 * GIB);
  });
});
