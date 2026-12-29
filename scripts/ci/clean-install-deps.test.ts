import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CLEAN_DEPS_STAMP_RELATIVE_PATH,
  computeDependencyInputDigest,
  readCleanDepsStamp,
  runCleanInstallDeps,
} from "./clean-install-deps";

function scaffoldFixtureRepo(root: string): void {
  mkdirSync(join(root, "apps", "mobile"), { recursive: true });
  mkdirSync(join(root, "packages", "contracts"), { recursive: true });
  mkdirSync(join(root, "patches"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "openbot", version: "0.96.3" }));
  writeFileSync(join(root, "bun.lock"), "lockfile-v1\n");
  writeFileSync(join(root, "apps", "mobile", "package.json"), JSON.stringify({ name: "@openbot/mobile" }));
  writeFileSync(join(root, "packages", "contracts", "package.json"), JSON.stringify({ name: "@openbot/contracts" }));
  writeFileSync(join(root, "patches", "example.patch"), "--- a/index.js\n+++ b/index.js\n");
}

function fakeBunInstall(root: string): void {
  mkdirSync(join(root, "node_modules", ".bun"), { recursive: true });
  writeFileSync(join(root, "node_modules", "installed.txt"), "clean");
}

describe("clean-install-deps", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it("wipes stale node_modules when no stamp exists and reuses clean node_modules on identical digest", () => {
    const root = mkdtempSync(join(tmpdir(), "openbot-clean-deps-test-"));
    tempDirs.push(root);
    scaffoldFixtureRepo(root);

    // Leave a leftover file from an earlier unstamped install
    mkdirSync(join(root, "node_modules"), { recursive: true });
    mkdirSync(join(root, "apps", "mobile", "node_modules"), { recursive: true });
    writeFileSync(join(root, "node_modules", "stale.txt"), "from-other-branch");
    writeFileSync(join(root, "apps", "mobile", "node_modules", "stale-mobile.txt"), "stale");

    const first = runCleanInstallDeps({
      rootDir: root,
      mode: "clean",
      runInstall: fakeBunInstall,
      log: () => undefined,
    });

    expect(first.action).toBe("wiped-and-installed");
    expect(existsSync(join(root, "node_modules", "stale.txt"))).toBe(false);
    expect(existsSync(join(root, "apps", "mobile", "node_modules", "stale-mobile.txt"))).toBe(false);
    expect(existsSync(join(root, CLEAN_DEPS_STAMP_RELATIVE_PATH))).toBe(true);

    // Put a marker file to verify the second run with identical digest does NOT wipe node_modules
    writeFileSync(join(root, "node_modules", "warm-marker.txt"), "keep-me");
    const second = runCleanInstallDeps({
      rootDir: root,
      mode: "clean",
      runInstall: fakeBunInstall,
      log: () => undefined,
    });

    expect(second.action).toBe("reused-clean-install");
    expect(existsSync(join(root, "node_modules", "warm-marker.txt"))).toBe(true);
  });

  it("prevents #179 cross-branch patch pollution when an MR branch runs --sync and main later runs --clean", () => {
    const root = mkdtempSync(join(tmpdir(), "openbot-clean-deps-179-"));
    tempDirs.push(root);
    scaffoldFixtureRepo(root);

    // 1. Clean build on main writes stamp for main's patches/ + bun.lock
    const mainDigest = computeDependencyInputDigest(root);
    runCleanInstallDeps({
      rootDir: root,
      mode: "clean",
      runInstall: fakeBunInstall,
      log: () => undefined,
    });
    expect(readCleanDepsStamp(root)?.digest).toBe(mainDigest);

    // 2. MR branch modifies patches/example.patch and runs default job (--sync), mutating node_modules
    writeFileSync(join(root, "patches", "example.patch"), "--- a/index.js\n+++ b/index.js\n+patched\n");
    const mrSync = runCleanInstallDeps({
      rootDir: root,
      mode: "sync",
      runInstall: (dir) => {
        fakeBunInstall(dir);
        writeFileSync(join(dir, "node_modules", "polluted-by-mr.txt"), "mr-129");
      },
      log: () => undefined,
    });
    expect(mrSync.action).toBe("synced-invalidating-stamp");
    expect(readCleanDepsStamp(root)).toBeUndefined();

    // 3. Runner checks back out to main's patches/example.patch and runs build:android (--clean)
    writeFileSync(join(root, "patches", "example.patch"), "--- a/index.js\n+++ b/index.js\n");
    const mainBuild = runCleanInstallDeps({
      rootDir: root,
      mode: "clean",
      runInstall: fakeBunInstall,
      log: () => undefined,
    });
    expect(mainBuild.action).toBe("wiped-and-installed");
    expect(existsSync(join(root, "node_modules", "polluted-by-mr.txt"))).toBe(false);
    expect(readCleanDepsStamp(root)?.digest).toBe(mainDigest);
  });

  it("wipes node_modules if an older unstamped branch mutates node_modules/.bun after stamp", () => {
    const root = mkdtempSync(join(tmpdir(), "openbot-clean-deps-mtime-"));
    tempDirs.push(root);
    scaffoldFixtureRepo(root);

    runCleanInstallDeps({
      rootDir: root,
      mode: "clean",
      runInstall: fakeBunInstall,
      log: () => undefined,
    });
    const stamp = readCleanDepsStamp(root);
    expect(stamp).toBeDefined();

    // Simulate an older branch (without clean-install-deps --sync) mutating node_modules/.bun
    writeFileSync(join(root, "node_modules", "unstamped-mutation.txt"), "dirty");
    const futureSeconds = ((stamp?.completedAtMs ?? Date.now()) + 5_000) / 1_000;
    utimesSync(join(root, "node_modules", ".bun"), futureSeconds, futureSeconds);

    const nextClean = runCleanInstallDeps({
      rootDir: root,
      mode: "clean",
      runInstall: fakeBunInstall,
      log: () => undefined,
    });
    expect(nextClean.action).toBe("wiped-and-installed");
    expect(existsSync(join(root, "node_modules", "unstamped-mutation.txt"))).toBe(false);
  });
});
