import { readFile, statfs } from "node:fs/promises";
import { cpus } from "node:os";

export type ResourceLevel = "ok" | "warn" | "critical";
export interface ResourceSample {
  memoryTotalBytes: number;
  memoryAvailableBytes: number;
  swapTotalBytes: number;
  swapFreeBytes: number;
  loadAverage1m: number;
  cpuCount: number;
  diskTotalBytes: number;
  diskFreeBytes: number;
}

export interface ResourceThresholds {
  memoryAvailableWarnPercent: number;
  memoryAvailableCriticalPercent: number;
  swapUsedWarnPercent: number;
  swapUsedCriticalPercent: number;
  loadWarnPerCpu: number;
  loadCriticalPerCpu: number;
  diskUsedWarnPercent: number;
  diskUsedCriticalPercent: number;
}

export interface ResourceCheck {
  name: "memory" | "swap" | "load" | "disk";
  level: ResourceLevel;
  value: number;
  warn: number;
  critical: number;
  unit: "percent" | "per-cpu";
}

export const DEFAULT_THRESHOLDS: ResourceThresholds = {
  memoryAvailableWarnPercent: 20,
  memoryAvailableCriticalPercent: 10,
  swapUsedWarnPercent: 50,
  swapUsedCriticalPercent: 80,
  loadWarnPerCpu: 1.5,
  loadCriticalPerCpu: 3,
  diskUsedWarnPercent: 80,
  diskUsedCriticalPercent: 90,
};

function lowLevel(value: number, warn: number, critical: number): ResourceLevel {
  if (value <= critical) return "critical";
  if (value <= warn) return "warn";
  return "ok";
}

function highLevel(value: number, warn: number, critical: number): ResourceLevel {
  if (value >= critical) return "critical";
  if (value >= warn) return "warn";
  return "ok";
}

function percent(part: number, whole: number): number {
  return whole > 0 ? (part / whole) * 100 : 0;
}

export function evaluateResources(
  sample: ResourceSample,
  thresholds: ResourceThresholds = DEFAULT_THRESHOLDS,
): ResourceCheck[] {
  const memoryAvailable = percent(sample.memoryAvailableBytes, sample.memoryTotalBytes);
  const swapUsed =
    sample.swapTotalBytes > 0 ? percent(sample.swapTotalBytes - sample.swapFreeBytes, sample.swapTotalBytes) : 0;
  const loadPerCpu = sample.loadAverage1m / Math.max(1, sample.cpuCount);
  const diskUsed = percent(sample.diskTotalBytes - sample.diskFreeBytes, sample.diskTotalBytes);
  return [
    {
      name: "memory",
      level: lowLevel(
        memoryAvailable,
        thresholds.memoryAvailableWarnPercent,
        thresholds.memoryAvailableCriticalPercent,
      ),
      value: memoryAvailable,
      warn: thresholds.memoryAvailableWarnPercent,
      critical: thresholds.memoryAvailableCriticalPercent,
      unit: "percent",
    },
    {
      name: "swap",
      level: highLevel(swapUsed, thresholds.swapUsedWarnPercent, thresholds.swapUsedCriticalPercent),
      value: swapUsed,
      warn: thresholds.swapUsedWarnPercent,
      critical: thresholds.swapUsedCriticalPercent,
      unit: "percent",
    },
    {
      name: "load",
      level: highLevel(loadPerCpu, thresholds.loadWarnPerCpu, thresholds.loadCriticalPerCpu),
      value: loadPerCpu,
      warn: thresholds.loadWarnPerCpu,
      critical: thresholds.loadCriticalPerCpu,
      unit: "per-cpu",
    },
    {
      name: "disk",
      level: highLevel(diskUsed, thresholds.diskUsedWarnPercent, thresholds.diskUsedCriticalPercent),
      value: diskUsed,
      warn: thresholds.diskUsedWarnPercent,
      critical: thresholds.diskUsedCriticalPercent,
      unit: "percent",
    },
  ];
}

export function overallLevel(checks: readonly ResourceCheck[]): ResourceLevel {
  if (checks.some((check) => check.level === "critical")) return "critical";
  if (checks.some((check) => check.level === "warn")) return "warn";
  return "ok";
}

function kib(text: string, name: string): number {
  const match = new RegExp(`^${name}:\\s+(\\d+) kB$`, "m").exec(text);
  return match?.[1] ? Number(match[1]) * 1024 : 0;
}

async function readSample(path: string): Promise<ResourceSample> {
  const [meminfo, swaps, load, info] = await Promise.all([
    readFile("/proc/meminfo", "utf8"),
    readFile("/proc/swaps", "utf8").catch(() => ""),
    readFile("/proc/loadavg", "utf8"),
    statfs(path),
  ]);
  const swapLine = swaps.split("\n")[1]?.trim().split(/\s+/);
  const swapTotal = swapLine?.[2] ? Number(swapLine[2]) * 1024 : 0;
  const swapUsed = swapLine?.[3] ? Number(swapLine[3]) * 1024 : 0;
  return {
    memoryTotalBytes: kib(meminfo, "MemTotal"),
    memoryAvailableBytes: kib(meminfo, "MemAvailable"),
    swapTotalBytes: swapTotal,
    swapFreeBytes: Math.max(0, swapTotal - swapUsed),
    loadAverage1m: Number(load.split(" ")[0] ?? 0),
    cpuCount: cpus().length,
    diskTotalBytes: info.blocks * info.bsize,
    diskFreeBytes: info.bavail * info.bsize,
  };
}

function format(check: ResourceCheck): string {
  const value = check.unit === "percent" ? `${check.value.toFixed(0)}%` : check.value.toFixed(2);
  const threshold = check.level === "critical" ? check.critical : check.warn;
  return `${check.level.toUpperCase()} ${check.name} ${value} (threshold ${threshold}${check.unit === "percent" ? "%" : " per CPU"})`;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const json = argv.includes("--json");
  const pathIndex = argv.indexOf("--path");
  const path = pathIndex === -1 ? "/" : (argv[pathIndex + 1] ?? "/");
  const checks = evaluateResources(await readSample(path));
  const level = overallLevel(checks);
  if (json) {
    process.stdout.write(`${JSON.stringify({ level, checks }, null, 2)}\n`);
  } else {
    process.stdout.write(`Host resources: ${level}\n`);
    for (const check of checks) process.stdout.write(`${format(check)}\n`);
  }
  if (level === "critical") process.exitCode = 2;
  else if (level === "warn") process.exitCode = 1;
}

if (import.meta.main) await main();
