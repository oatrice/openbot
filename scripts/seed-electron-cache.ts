// Seeds the @electron/get cache that electron-builder uses to unpack Electron.
//
// Why: during a macOS package, electron-builder downloads the Electron zip and
// also re-downloads SHASUMS256.txt on every build, even when the zip is already
// cached. On a slow or stalled link to GitHub the checksum request can hang
// until got's 10-minute timeout kills the build (issue #214). With the zip and
// the matching SHASUMS256.txt-<version> file in the cache, electron-builder
// validates the zip offline and makes no request.
//
// The cache layout is the same as @electron/get: the zip lives in a directory
// named after the SHA-256 of the download URL without its file name, and the
// checksum file sits at the cache root.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CHECKSUMS_TIMEOUT_SECONDS = 120;
const ZIP_TIMEOUT_SECONDS = 900;
const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)));

function electronVersion(): string {
  const installedManifest = join(repositoryRoot, "node_modules", "electron", "package.json");
  if (existsSync(installedManifest)) {
    const manifest: { version?: unknown } = JSON.parse(readFileSync(installedManifest, "utf8"));
    if (typeof manifest.version === "string") return manifest.version;
  }
  const rootManifest: { devDependencies?: { electron?: unknown } } = JSON.parse(
    readFileSync(join(repositoryRoot, "package.json"), "utf8"),
  );
  const declared = rootManifest.devDependencies?.electron;
  if (typeof declared === "string") return declared;
  throw new Error("Cannot read the Electron version from node_modules or package.json.");
}

// Mirrors @electron/get's default cache root (env-paths("electron").cache), so
// the seeded files are the ones electron-builder reads.
function defaultCacheRoot(): string {
  switch (process.platform) {
    case "darwin":
      return join(homedir(), "Library", "Caches", "electron");
    case "win32":
      return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "electron", "Cache");
    default:
      return join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "electron");
  }
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function parseChecksums(content: string): Map<string, string> {
  const checksums = new Map<string, string>();
  for (const line of content.split("\n")) {
    const match = /^([a-fA-F0-9]{64})\s+\*?(.+)$/u.exec(line.trim());
    if (match === null) continue;
    const [, checksum, name] = match;
    if (checksum !== undefined && name !== undefined) checksums.set(name, checksum.toLowerCase());
  }
  return checksums;
}

function curl(url: string, output: string, maxTimeSeconds: number): void {
  process.stdout.write(`Downloading ${url}\n`);
  const result = spawnSync(
    "curl",
    [
      "--fail",
      "--location",
      "--silent",
      "--show-error",
      "--retry",
      "5",
      "--retry-delay",
      "10",
      "--retry-all-errors",
      "--connect-timeout",
      "20",
      "--max-time",
      String(maxTimeSeconds),
      "--output",
      output,
      url,
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`curl exited with ${result.status} for ${url}`);
}

function main(): void {
  const version = electronVersion();
  const platform = process.env.ELECTRON_INSTALL_PLATFORM ?? process.platform;
  const arch = process.env.ELECTRON_INSTALL_ARCH ?? process.arch;
  const artifact = `electron-v${version}-${platform}-${arch}.zip`;
  const mirror = (process.env.ELECTRON_MIRROR ?? "https://github.com/electron/electron/releases/download/").replace(
    /\/+$/u,
    "",
  );
  const baseUrl = `${mirror}/v${version}`;
  const cacheRoot = defaultCacheRoot();
  const cacheDirectory = join(cacheRoot, createHash("sha256").update(baseUrl).digest("hex"));
  const zipPath = join(cacheDirectory, artifact);
  const checksumsPath = join(cacheRoot, `SHASUMS256.txt-${version}`);

  if (existsSync(zipPath) && existsSync(checksumsPath)) {
    const cached = parseChecksums(readFileSync(checksumsPath, "utf8")).get(artifact);
    if (cached !== undefined && sha256(zipPath) === cached) {
      process.stdout.write(`Electron ${version} ${platform}-${arch} is already in ${cacheRoot}.\n`);
      return;
    }
  }

  mkdirSync(cacheRoot, { recursive: true });
  const checksumsTemporary = `${checksumsPath}.${process.pid}.tmp`;
  try {
    curl(`${baseUrl}/SHASUMS256.txt`, checksumsTemporary, CHECKSUMS_TIMEOUT_SECONDS);
    const expected = parseChecksums(readFileSync(checksumsTemporary, "utf8")).get(artifact);
    if (expected === undefined) {
      throw new Error(`SHASUMS256.txt for ${version} has no entry for ${artifact}.`);
    }
    renameSync(checksumsTemporary, checksumsPath);

    mkdirSync(cacheDirectory, { recursive: true });
    if (existsSync(zipPath) && sha256(zipPath) === expected) {
      process.stdout.write(`Electron ${version} ${platform}-${arch} is already in ${cacheRoot}.\n`);
      return;
    }

    const zipTemporary = `${zipPath}.${process.pid}.tmp`;
    try {
      curl(`${baseUrl}/${artifact}`, zipTemporary, ZIP_TIMEOUT_SECONDS);
      const actual = sha256(zipTemporary);
      if (actual !== expected) {
        throw new Error(`Checksum mismatch for ${artifact}: expected ${expected}, got ${actual}.`);
      }
      renameSync(zipTemporary, zipPath);
    } finally {
      rmSync(zipTemporary, { force: true });
    }
  } finally {
    rmSync(checksumsTemporary, { force: true });
  }

  process.stdout.write(`Seeded Electron ${version} ${platform}-${arch} into ${cacheRoot}.\n`);
}

main();
