import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

export const CLEAN_DEPS_STAMP_RELATIVE_PATH = "node_modules/.cache/openbot-clean-deps.json";

export interface CleanDepsStamp {
  schemaVersion: 1;
  digest: string;
  completedAtMs: number;
}

export interface CleanInstallDepsOptions {
  rootDir?: string;
  mode?: "clean" | "sync";
  runInstall?: (rootDir: string) => void;
  log?: (line: string) => void;
}

export interface CleanInstallDepsResult {
  action: "wiped-and-installed" | "reused-clean-install" | "synced-preserving-stamp" | "synced-invalidating-stamp";
  digest: string;
}

function defaultRunInstall(rootDir: string): void {
  const result = spawnSync("bun", ["install", "--frozen-lockfile", "--ignore-scripts"], {
    cwd: rootDir,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`bun install exited with status ${String(result.status)}`);
  }
}

function collectFilesSorted(directory: string): string[] {
  if (!existsSync(directory)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesSorted(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  results.sort();
  return results;
}

function collectWorkspaceManifests(rootDir: string): string[] {
  const manifests: string[] = [];
  for (const group of ["apps", "packages"]) {
    const groupDir = join(rootDir, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifest = join(groupDir, entry.name, "package.json");
      if (existsSync(manifest)) manifests.push(manifest);
    }
  }
  const remoteManifest = join(rootDir, "remote", "api", "package.json");
  if (existsSync(remoteManifest)) manifests.push(remoteManifest);
  manifests.sort();
  return manifests;
}

export function computeDependencyInputDigest(rootDir: string): string {
  const hash = createHash("sha256");
  const candidateFiles = [
    join(rootDir, "package.json"),
    join(rootDir, "bun.lock"),
    join(rootDir, "bunfig.toml"),
    ...collectWorkspaceManifests(rootDir),
    ...collectFilesSorted(join(rootDir, "patches")),
  ];

  for (const filePath of candidateFiles) {
    if (!existsSync(filePath)) continue;
    const rel = relative(rootDir, filePath).replace(/\\/gu, "/");
    hash.update(`file:${rel}\0`);
    hash.update(readFileSync(filePath));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function readCleanDepsStamp(rootDir: string): CleanDepsStamp | undefined {
  const stampPath = join(rootDir, CLEAN_DEPS_STAMP_RELATIVE_PATH);
  if (!existsSync(stampPath)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(stampPath, "utf8"));
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
    const entries = new Map(Object.entries(raw));
    const schemaVersion = entries.get("schemaVersion");
    const digest = entries.get("digest");
    const completedAtMs = entries.get("completedAtMs");
    if (
      schemaVersion === 1 &&
      typeof digest === "string" &&
      /^[0-9a-f]{64}$/u.test(digest) &&
      typeof completedAtMs === "number" &&
      Number.isFinite(completedAtMs)
    ) {
      return { schemaVersion: 1, digest, completedAtMs };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function maxTreeAnchorMtimeMs(rootDir: string): number {
  let maxMtime = 0;
  for (const anchor of [join(rootDir, "node_modules"), join(rootDir, "node_modules", ".bun")]) {
    if (!existsSync(anchor)) continue;
    const mtime = statSync(anchor).mtimeMs;
    if (mtime > maxMtime) maxMtime = mtime;
  }
  return maxMtime;
}

export function writeCleanDepsStamp(rootDir: string, digest: string): CleanDepsStamp {
  const stampPath = join(rootDir, CLEAN_DEPS_STAMP_RELATIVE_PATH);
  mkdirSync(dirname(stampPath), { recursive: true });
  const completedAtMs = Math.max(Date.now(), Math.ceil(maxTreeAnchorMtimeMs(rootDir)));
  const stamp: CleanDepsStamp = {
    schemaVersion: 1,
    digest,
    completedAtMs,
  };
  writeFileSync(stampPath, `${JSON.stringify(stamp, null, 2)}\n`, "utf8");
  return stamp;
}

export function removeCleanDepsStamp(rootDir: string): void {
  rmSync(join(rootDir, CLEAN_DEPS_STAMP_RELATIVE_PATH), { force: true });
}

export function isCleanInstallReusable(rootDir: string, expectedDigest: string): boolean {
  const nodeModulesDir = join(rootDir, "node_modules");
  if (!existsSync(nodeModulesDir)) return false;
  const stamp = readCleanDepsStamp(rootDir);
  if (!stamp || stamp.digest !== expectedDigest) return false;
  // Allow 50ms filesystem timestamp quantization slack; any real bun install that
  // mutates node_modules or node_modules/.bun without refreshing the stamp shifts mtime past this.
  return maxTreeAnchorMtimeMs(rootDir) <= stamp.completedAtMs + 50;
}

export function wipeAllNodeModules(rootDir: string): void {
  const targets = [join(rootDir, "node_modules"), join(rootDir, "remote", "api", "node_modules")];
  for (const group of ["apps", "packages"]) {
    const groupDir = join(rootDir, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        targets.push(join(groupDir, entry.name, "node_modules"));
      }
    }
  }
  for (const target of targets) {
    rmSync(target, { recursive: true, force: true });
  }
}

export function runCleanInstallDeps(options: CleanInstallDepsOptions = {}): CleanInstallDepsResult {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const mode = options.mode ?? "clean";
  const runInstall = options.runInstall ?? defaultRunInstall;
  const log = options.log ?? ((line: string) => process.stdout.write(`${line}\n`));
  const digest = computeDependencyInputDigest(rootDir);
  const shortDigest = digest.slice(0, 12);

  if (mode === "sync") {
    const reusableBefore = isCleanInstallReusable(rootDir, digest);
    if (!reusableBefore) {
      removeCleanDepsStamp(rootDir);
    }
    runInstall(rootDir);
    if (reusableBefore && existsSync(join(rootDir, "node_modules"))) {
      writeCleanDepsStamp(rootDir, digest);
      return { action: "synced-preserving-stamp", digest };
    }
    removeCleanDepsStamp(rootDir);
    return { action: "synced-invalidating-stamp", digest };
  }

  if (isCleanInstallReusable(rootDir, digest)) {
    log(
      `[clean-install-deps] Verified clean node_modules stamp (${shortDigest}); running fast frozen-lockfile verification.`,
    );
    removeCleanDepsStamp(rootDir);
    runInstall(rootDir);
    writeCleanDepsStamp(rootDir, digest);
    return { action: "reused-clean-install", digest };
  }

  log(
    `[clean-install-deps] Clean stamp missing or dependency inputs changed (${shortDigest}); wiping node_modules for clean install (#179).`,
  );
  wipeAllNodeModules(rootDir);
  runInstall(rootDir);
  if (existsSync(join(rootDir, "node_modules"))) {
    writeCleanDepsStamp(rootDir, digest);
  }
  return { action: "wiped-and-installed", digest };
}

function parseCliMode(argv: readonly string[]): "clean" | "sync" {
  let mode: "clean" | "sync" = "clean";
  for (const arg of argv) {
    if (arg === "--clean") {
      mode = "clean";
    } else if (arg === "--sync") {
      mode = "sync";
    } else {
      throw new Error(`Unknown flag: ${arg}. Expected --clean or --sync.`);
    }
  }
  return mode;
}

if (import.meta.main) {
  const mode = parseCliMode(process.argv.slice(2));
  runCleanInstallDeps({ mode });
}
