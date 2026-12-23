import { lstat, readdir, rm, statfs } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

const MIB = 1024 * 1024;
const DEFAULT_ROOT = "/tmp/opencode";
const DEFAULT_KEEP = ["*.db", "*.db-wal", "*.db-shm", "*.sqlite", "*.sqlite-wal", "*.sqlite-shm"];
const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionEntry {
  name: string;
  path: string;
  sizeBytes: number;
  newestMtimeMs: number;
  readable: boolean;
}

export interface RetentionPolicy {
  minAgeMs: number;
  activeWindowMs: number;
  keep: readonly string[];
}

export type RetentionReason = "protected" | "unreadable" | "active" | "recent" | "within-target" | "expired";

export interface RetentionDecision extends RetentionEntry {
  action: "delete" | "keep";
  reason: RetentionReason;
}

export interface DiskUsage {
  totalBytes: number;
  freeBytes: number;
}

export interface CleanupPlan {
  decisions: RetentionDecision[];
  reclaimBytes: number;
  neededBytes: number;
  diskUsedPercent: number;
}

export function matchesPattern(name: string, pattern: string): boolean {
  if (!pattern.includes("*")) return name === pattern;
  const parts = pattern.split("*");
  let rest = name;
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? "";
    if (part === "") continue;
    const at = rest.indexOf(part);
    if (at === -1) return false;
    if (index === 0 && !pattern.startsWith("*") && at !== 0) return false;
    rest = rest.slice(at + part.length);
  }
  return pattern.endsWith("*") || rest === "";
}

export function decideRetention(
  entries: readonly RetentionEntry[],
  policy: RetentionPolicy,
  now: number,
): RetentionDecision[] {
  return entries.map((entry) => {
    if (!entry.readable) return { ...entry, action: "keep", reason: "unreadable" };
    if (policy.keep.some((pattern) => matchesPattern(entry.name, pattern)))
      return { ...entry, action: "keep", reason: "protected" };
    if (entry.newestMtimeMs > now - policy.activeWindowMs) return { ...entry, action: "keep", reason: "active" };
    if (entry.newestMtimeMs > now - policy.minAgeMs) return { ...entry, action: "keep", reason: "recent" };
    return { ...entry, action: "delete", reason: "expired" };
  });
}

export function planCleanup(
  entries: readonly RetentionEntry[],
  policy: RetentionPolicy,
  disk: DiskUsage,
  targetPercent: number,
  now: number,
  force = false,
): CleanupPlan {
  const decisions = decideRetention(entries, policy, now);
  const usedBytes = Math.max(0, disk.totalBytes - disk.freeBytes);
  const diskUsedPercent = disk.totalBytes > 0 ? (usedBytes / disk.totalBytes) * 100 : 0;
  const neededBytes =
    force || disk.totalBytes <= 0 ? 0 : Math.max(0, usedBytes - (targetPercent / 100) * disk.totalBytes);
  const expired = decisions
    .filter((decision) => decision.action === "delete")
    .sort((left, right) => left.newestMtimeMs - right.newestMtimeMs);
  let reclaimBytes = 0;
  for (const decision of expired) {
    if (!force && reclaimBytes >= neededBytes) {
      decision.action = "keep";
      decision.reason = "within-target";
      continue;
    }
    reclaimBytes += decision.sizeBytes;
  }
  return { decisions, reclaimBytes, neededBytes, diskUsedPercent };
}

async function measure(path: string, name: string): Promise<RetentionEntry> {
  try {
    const info = await lstat(path);
    let sizeBytes = info.size;
    let newestMtimeMs = info.mtimeMs;
    let readable = true;
    if (info.isDirectory()) {
      const walked = await walk(path);
      sizeBytes = walked.sizeBytes;
      newestMtimeMs = Math.max(newestMtimeMs, walked.newestMtimeMs);
      readable = walked.readable;
    }
    return { name, path, sizeBytes, newestMtimeMs, readable };
  } catch {
    return { name, path, sizeBytes: 0, newestMtimeMs: 0, readable: false };
  }
}

async function walk(path: string): Promise<{ sizeBytes: number; newestMtimeMs: number; readable: boolean }> {
  let sizeBytes = 0;
  let newestMtimeMs = 0;
  let readable = true;
  const entries = await readdir(path, { withFileTypes: true }).catch(() => null);
  if (!entries) return { sizeBytes, newestMtimeMs, readable: false };
  for (const entry of entries) {
    const child = join(path, entry.name);
    try {
      const info = await lstat(child);
      newestMtimeMs = Math.max(newestMtimeMs, info.mtimeMs);
      if (entry.isDirectory()) {
        const walked = await walk(child);
        sizeBytes += walked.sizeBytes;
        newestMtimeMs = Math.max(newestMtimeMs, walked.newestMtimeMs);
        readable = readable && walked.readable;
      } else {
        sizeBytes += info.size;
      }
    } catch {
      readable = false;
    }
  }
  return { sizeBytes, newestMtimeMs, readable };
}

export async function scanRoot(root: string): Promise<RetentionEntry[]> {
  const names = await readdir(root);
  const entries: RetentionEntry[] = [];
  for (const name of names) entries.push(await measure(join(root, name), name));
  return entries;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * MIB) return `${(bytes / (1024 * MIB)).toFixed(1)} GiB`;
  return `${(bytes / MIB).toFixed(1)} MiB`;
}

interface CliOptions {
  root: string;
  minAgeMs: number;
  activeWindowMs: number;
  keep: string[];
  targetPercent: number;
  apply: boolean;
  force: boolean;
  json: boolean;
}

function parseOptions(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    root: process.env.OPENBOT_TMP_ROOT ?? DEFAULT_ROOT,
    minAgeMs: 7 * DAY_MS,
    activeWindowMs: DAY_MS,
    keep: [...DEFAULT_KEEP, ...(process.env.OPENBOT_TMP_KEEP?.split(",") ?? []).filter(Boolean)],
    targetPercent: 80,
    apply: false,
    force: false,
    json: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const value = () => {
      index += 1;
      const next = argv[index];
      if (next === undefined) throw new Error(`${argument} needs a value.`);
      return next;
    };
    if (argument === "--root") options.root = value();
    else if (argument === "--min-age-days") options.minAgeMs = Number(value()) * DAY_MS;
    else if (argument === "--active-hours") options.activeWindowMs = Number(value()) * 60 * 60 * 1000;
    else if (argument === "--keep") options.keep.push(...value().split(",").filter(Boolean));
    else if (argument === "--target-percent") options.targetPercent = Number(value());
    else if (argument === "--apply") options.apply = true;
    else if (argument === "--force") options.force = true;
    else if (argument === "--json") options.json = true;
    else throw new Error(`Unknown option ${argument}.`);
  }
  if (
    ![options.minAgeMs, options.activeWindowMs, options.targetPercent].every(
      (number) => Number.isFinite(number) && number >= 0,
    )
  )
    throw new Error("The age and percent options must be numbers of zero or more.");
  if (options.minAgeMs < options.activeWindowMs) throw new Error("--min-age-days must be at least --active-hours.");
  return options;
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const root = resolve(options.root);
  const info = await statfs(root);
  const entries = await scanRoot(root);
  const plan = planCleanup(
    entries,
    { minAgeMs: options.minAgeMs, activeWindowMs: options.activeWindowMs, keep: options.keep },
    { totalBytes: info.blocks * info.bsize, freeBytes: info.bavail * info.bsize },
    options.targetPercent,
    Date.now(),
    options.force,
  );
  const deleting = plan.decisions.filter((decision) => decision.action === "delete");
  if (options.apply) {
    for (const decision of deleting) {
      if (!decision.path.startsWith(`${root}${sep}`)) throw new Error(`Refusing to delete ${decision.path}.`);
      await rm(decision.path, { recursive: true, force: true });
    }
  }
  if (options.json) {
    process.stdout.write(
      `${JSON.stringify({ root, apply: options.apply, diskUsedPercent: plan.diskUsedPercent, reclaimBytes: plan.reclaimBytes, deleting: deleting.map(({ name, sizeBytes, reason }) => ({ name, sizeBytes, reason })) }, null, 2)}\n`,
    );
    return;
  }
  process.stdout.write(
    `Disk ${plan.diskUsedPercent.toFixed(0)}% used, target ${options.targetPercent}%${options.apply ? "" : " (dry run)"}\n`,
  );
  for (const decision of plan.decisions)
    process.stdout.write(
      `${decision.action === "delete" ? "delete" : "keep  "} ${decision.name} ${formatBytes(decision.sizeBytes)} ${decision.reason}\n`,
    );
  process.stdout.write(`Reclaim ${formatBytes(plan.reclaimBytes)}${options.apply ? " now" : " with --apply"}\n`);
}

if (import.meta.main) await main();
