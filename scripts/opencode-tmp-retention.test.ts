import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  decideRetention,
  isPathInUse,
  listOpenPaths,
  matchesPattern,
  planCleanup,
  type RetentionEntry,
  type RetentionPolicy,
  resolveRoot,
  scanRoot,
} from "./opencode-tmp-retention";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const GIB = 1024 ** 3;
const NOW = 1_800_000_000_000;

const policy: RetentionPolicy = { minAgeMs: 7 * DAY, activeWindowMs: DAY, keep: ["*.db", "oc.db-wal"] };

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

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

  it("keeps an entry that is older than the minimum age but still live", () => {
    const [decision] = decideRetention([{ ...entry("old-worktree", 30 * DAY), live: ["open-fd"] }], policy, NOW);
    expect(decision?.action).toBe("keep");
    expect(decision?.reason).toBe("live");
  });

  it("protects a worktree name even when nothing touched it for a month", () => {
    const [decision] = decideRetention([entry("wt-202", 30 * DAY)], { ...policy, keep: ["wt-*"] }, NOW);
    expect(decision?.reason).toBe("protected");
  });
});

describe("live detection", () => {
  it("matches the path itself and paths below it, not a sibling with the same prefix", () => {
    const openPaths = ["/tmp/opencode/wt-1/src/a.ts", "/tmp/opencode/wt-10/x"];
    expect(isPathInUse("/tmp/opencode/wt-1", openPaths)).toBe(true);
    expect(isPathInUse("/tmp/opencode/wt-10", openPaths)).toBe(true);
    expect(isPathInUse("/tmp/opencode/wt-2", openPaths)).toBe(false);
  });

  it("reads open descriptors and the working directory from a proc tree", async () => {
    const root = await mkdtemp(join(tmpdir(), "proc-"));
    tempRoots.push(root);
    await mkdir(join(root, "123", "fd"), { recursive: true });
    await symlink("/tmp/opencode/wt-9", join(root, "123", "cwd"));
    await symlink("/tmp/opencode/wt-1/src/a.ts", join(root, "123", "fd", "7"));
    await symlink("/tmp/opencode/wt-1/src/gone.ts (deleted)", join(root, "123", "fd", "8"));
    expect(await listOpenPaths(root)).toEqual([
      "/tmp/opencode/wt-9",
      "/tmp/opencode/wt-1/src/a.ts",
      "/tmp/opencode/wt-1/src/gone.ts",
    ]);
  });

  it("resolves a symlinked root to its real path", async () => {
    const base = await mkdtemp(join(tmpdir(), "root-"));
    tempRoots.push(base);
    const real = join(base, "real");
    await mkdir(real);
    const alias = join(base, "alias");
    await symlink(real, alias);
    expect(await resolveRoot(alias)).toBe(await resolveRoot(real));
  });

  it("protects an entry with a nested git repository", async () => {
    const root = await mkdtemp(join(tmpdir(), "retention-"));
    tempRoots.push(root);
    await mkdir(join(root, "bundle", "inner"), { recursive: true });
    await writeFile(join(root, "bundle", "inner", ".git"), "gitdir: /elsewhere\n");
    await mkdir(join(root, "plain"));
    const entries = await scanRoot(root);
    expect(entries.find((entry) => entry.name === "bundle")?.live).toContain("git-worktree");
    expect(entries.find((entry) => entry.name === "plain")?.live).toEqual([]);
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
