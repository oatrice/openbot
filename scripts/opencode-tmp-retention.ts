import { lstat, readdir, readlink, realpath, rm, statfs } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

const MIB = 1024 * 1024;
const DEFAULT_ROOT = "/tmp/opencode";
const DEFAULT_KEEP = [
  "*.db",
  "*.db-wal",
  "*.db-shm",
  "*.sqlite",
  "*.sqlite-wal",
  "*.sqlite-shm",
  "wt-*",
  "npm-global",
  "venv",
  "*-venv",
];
const DAY_MS = 24 * 60 * 60 * 1000;

export type LiveReason = "open-fd" | "git-worktree";

export interface RetentionEntry {
  name: string;
  path: string;
  sizeBytes: number;
  newestMtimeMs: number;
  readable: boolean;
  /** Why a process may still use the entry. A live entry is never deleted, even with --force. */
  live?: readonly LiveReason[];
}

export interface RetentionPolicy {
  minAgeMs: number;
  activeWindowMs: number;
  keep: readonly string[];
}

export type RetentionReason = "protected" | "unreadable" | "live" | "active" | "recent" | "within-target" | "expired";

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
    if (entry.live && entry.live.length > 0) return { ...entry, action: "keep", reason: "live" };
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

export function isPathInUse(target: string, openPaths: Iterable<string>): boolean {
  const prefix = target.endsWith(sep) ? target : `${target}${sep}`;
  for (const openPath of openPaths) if (openPath === target || openPath.startsWith(prefix)) return true;
  return false;
}

/**
 * Every path that a process on this host has open, from /proc/<pid>/fd and /proc/<pid>/cwd.
 * Processes of another user are skipped when their descriptors are not readable,
 * so run the retention as the user that runs the agents (or as root).
 */
export async function listOpenPaths(procRoot = "/proc"): Promise<string[]> {
  const paths: string[] = [];
  const pids: string[] = await readdir(procRoot).catch(() => []);
  for (const pid of pids) {
    if (!/^\d+$/.test(pid)) continue;
    const processDir = join(procRoot, pid);
    const cwd = await readlink(join(processDir, "cwd")).catch(() => null);
    if (cwd) paths.push(cwd.replace(/ \(deleted\)$/, ""));
    const fds = await readdir(join(processDir, "fd")).catch(() => null);
    if (!fds) continue;
    for (const fd of fds) {
      const link = await readlink(join(processDir, "fd", fd)).catch(() => null);
      if (link) paths.push(link.replace(/ \(deleted\)$/, ""));
    }
  }
  return paths;
}

export async function resolveRoot(root: string): Promise<string> {
  return realpath(root).catch(() => resolve(root));
}

async function measure(path: string, name: string, openPaths: readonly string[]): Promise<RetentionEntry> {
  try {
    const info = await lstat(path);
    let sizeBytes = info.size;
    let newestMtimeMs = info.mtimeMs;
    let readable = true;
    const live: LiveReason[] = [];
    if (info.isDirectory()) {
      const walked = await walk(path);
      sizeBytes = walked.sizeBytes;
      newestMtimeMs = Math.max(newestMtimeMs, walked.newestMtimeMs);
      readable = walked.readable;
      if (walked.hasGit) live.push("git-worktree");
    }
    if (isPathInUse(path, openPaths)) live.push("open-fd");
    return { name, path, sizeBytes, newestMtimeMs, readable, live };
  } catch {
    return { name, path, sizeBytes: 0, newestMtimeMs: 0, readable: false, live: [] };
  }
}

async function walk(
  path: string,
): Promise<{ sizeBytes: number; newestMtimeMs: number; readable: boolean; hasGit: boolean }> {
  let sizeBytes = 0;
  let newestMtimeMs = 0;
  let readable = true;
  let hasGit = false;
  const entries = await readdir(path, { withFileTypes: true }).catch(() => null);
  if (!entries) return { sizeBytes, newestMtimeMs, readable: false, hasGit };
  for (const entry of entries) {
    if (entry.name === ".git") hasGit = true;
    const child = join(path, entry.name);
    try {
      const info = await lstat(child);
      newestMtimeMs = Math.max(newestMtimeMs, info.mtimeMs);
      if (entry.isDirectory()) {
        const walked = await walk(child);
        sizeBytes += walked.sizeBytes;
        newestMtimeMs = Math.max(newestMtimeMs, walked.newestMtimeMs);
        readable = readable && walked.readable;
        hasGit = hasGit || walked.hasGit;
      } else {
        sizeBytes += info.size;
      }
    } catch {
      readable = false;
    }
  }
  return { sizeBytes, newestMtimeMs, readable, hasGit };
}

export async function scanRoot(root: string, openPaths: readonly string[] = []): Promise<RetentionEntry[]> {
  const names = await readdir(root);
  const entries: RetentionEntry[] = [];
  for (const name of names) entries.push(await measure(join(root, name), name, openPaths));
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
  const root = await resolveRoot(options.root);
  const info = await statfs(root);
  const openPaths = await listOpenPaths();
  const entries = await scanRoot(root, openPaths);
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
      `${JSON.stringify({ root, apply: options.apply, diskUsedPercent: plan.diskUsedPercent, reclaimBytes: plan.reclaimBytes, deleting: deleting.map(({ name, sizeBytes, reason }) => ({ name, sizeBytes, reason })), live: entries.filter((entry) => entry.live?.length).map(({ name, live }) => ({ name, live })) }, null, 2)}\n`,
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
