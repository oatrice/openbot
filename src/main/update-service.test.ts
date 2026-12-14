// @vitest-environment node

import { EventEmitter } from "node:events";
import { Cause, Effect, Exit } from "effect";
import type { UpdateInfo } from "electron-updater";
import { describe, expect, it, vi } from "vitest";
import { type UpdateAdapter, UpdateOperationFailure, UpdateService } from "./update-service";

function updater(candidate: string, calls: { download: number; install: number }): UpdateAdapter {
  return {
    allowPrerelease: false,
    autoDownload: false,
    autoInstallOnAppQuit: false,
    checkForUpdates: async () => ({ isUpdateAvailable: true, updateInfo: { version: candidate } }),
    downloadUpdate: async () => {
      calls.download += 1;
    },
    on: () => undefined,
    quitAndInstall: () => {
      calls.install += 1;
    },
  };
}

function service(
  currentVersion: string,
  candidate: string,
  calls: { download: number; install: number },
): UpdateService {
  return new UpdateService(updater(candidate, calls), {
    currentVersion,
    enabled: true,
    autoDownload: false,
    beforeInstall: async () => undefined,
    platform: "linux",
  });
}

describe("UpdateService fork guard", () => {
  it("reports up-to-date and does not download an upstream candidate for a fork build", async () => {
    const calls = { download: 0, install: 0 };
    const update = service("0.85.0-oat.3", "0.86.1", calls);
    const status = await Effect.runPromise(update.checkForUpdates());
    expect(status.phase).toBe("up-to-date");
    expect(status.availableVersion).toBeNull();
    await Effect.runPromise(update.downloadUpdate());
    expect(calls.download).toBe(0);
    await Effect.runPromise(update.stop());
  });

  it("accepts a newer fork candidate", async () => {
    const calls = { download: 0, install: 0 };
    const update = service("0.85.0-oat.3", "0.86.0-oat.1", calls);
    const status = await Effect.runPromise(update.checkForUpdates());
    expect(status.phase).toBe("available");
    expect(status.availableVersion).toBe("0.86.0-oat.1");
    await Effect.runPromise(update.stop());
  });

  it("keeps the normal behaviour for an upstream build", async () => {
    const calls = { download: 0, install: 0 };
    const update = service("0.86.0", "0.86.1", calls);
    const status = await Effect.runPromise(update.checkForUpdates());
    expect(status.phase).toBe("available");
    expect(status.availableVersion).toBe("0.86.1");
    await Effect.runPromise(update.stop());
  });
});

function downloadingService(
  currentVersion: string,
  candidate: string,
  downloadedVersion: string,
  calls: { download: number; install: number },
  options: {
    stageInstall?: (version: string) => Effect.Effect<void, UpdateOperationFailure>;
    beforeInstall?: () => Promise<void>;
  } = {},
): UpdateService {
  class MockUpdater extends EventEmitter {
    allowPrerelease = false;
    autoDownload = false;
    autoInstallOnAppQuit = false;
    checkForUpdates = () =>
      Promise.resolve({
        isUpdateAvailable: true,
        updateInfo: { version: candidate },
        cancellationToken: { cancelled: false, cancel: () => undefined },
      });
    downloadUpdate = () => {
      calls.download += 1;
      const info: UpdateInfo = {
        version: downloadedVersion,
        files: [],
        path: "",
        sha512: "",
        releaseDate: new Date().toISOString(),
      };
      this.emit("update-downloaded", info);
      return Promise.resolve([]);
    };
    quitAndInstall = () => {
      calls.install += 1;
    };
  }
  const adapter: UpdateAdapter = new MockUpdater();
  return new UpdateService(adapter, {
    currentVersion,
    enabled: true,
    autoDownload: false,
    beforeInstall: options.beforeInstall ?? (async () => undefined),
    platform: "linux",
    ...(options.stageInstall ? { stageInstall: options.stageInstall } : {}),
  });
}

async function installFailure(update: UpdateService): Promise<UpdateOperationFailure> {
  const exit = await Effect.runPromiseExit(update.installUpdate());
  if (!Exit.isFailure(exit)) throw new Error("expected install to fail");
  const failure = Cause.squash(exit.cause);
  if (!(failure instanceof UpdateOperationFailure)) throw new Error("expected a typed install failure");
  return failure;
}

function errorText(failure: UpdateOperationFailure): string {
  return failure.cause instanceof Error ? failure.cause.message : "";
}

describe("UpdateService restart failures", () => {
  it("refuses a downloaded upstream candidate on a fork build at install time", async () => {
    const calls = { download: 0, install: 0 };
    const update = downloadingService("0.85.0-oat.3", "0.86.0-oat.1", "0.86.1", calls);
    update.start(false);
    await Effect.runPromise(update.checkForUpdates());
    await Effect.runPromise(update.downloadUpdate());
    expect(update.getStatus().phase).toBe("up-to-date");
    expect(update.getStatus().availableVersion).toBeNull();
    const failure = await installFailure(update);
    expect(failure).toBeInstanceOf(UpdateOperationFailure);
    expect(calls.install).toBe(0);
    await Effect.runPromise(update.stop());
  });

  it("keeps the specific staging cause, stays ready with that message, and retry can succeed", async () => {
    const calls = { download: 0, install: 0 };
    let staged = 0;
    const stageInstall = vi.fn(() => {
      staged += 1;
      return staged === 1
        ? Effect.fail(new UpdateOperationFailure({ cause: new Error("stage boom: disk full") }))
        : Effect.void;
    });
    const update = downloadingService("0.85.0-oat.3", "0.86.0-oat.1", "0.86.0-oat.1", calls, { stageInstall });
    update.start(false);
    await Effect.runPromise(update.checkForUpdates());
    await Effect.runPromise(update.downloadUpdate());
    expect(update.getStatus().phase).toBe("ready");

    const failure = await installFailure(update);
    expect(failure).toBeInstanceOf(UpdateOperationFailure);
    expect(failure.cause).toBeInstanceOf(Error);
    expect(errorText(failure)).toContain("stage boom");
    const failedStatus = update.getStatus();
    expect(failedStatus.phase).toBe("ready");
    expect(failedStatus.errorCode).toBe("install_failed");
    expect(failedStatus.message).toContain("stage boom");
    expect(calls.install).toBe(0);

    await Effect.runPromise(update.installUpdate());
    expect(calls.install).toBe(1);
    await Effect.runPromise(update.stop());
  });

  it("keeps the specific cause when the install step itself fails", async () => {
    const calls = { download: 0, install: 0 };
    const update = downloadingService("0.85.0-oat.3", "0.86.0-oat.1", "0.86.0-oat.1", calls, {
      beforeInstall: async () => {
        throw new Error("beforeInstall boom");
      },
    });
    update.start(false);
    await Effect.runPromise(update.checkForUpdates());
    await Effect.runPromise(update.downloadUpdate());

    const failure = await installFailure(update);
    expect(failure).toBeInstanceOf(UpdateOperationFailure);
    expect(errorText(failure)).toContain("beforeInstall boom");
    const status = update.getStatus();
    expect(status.phase).toBe("error");
    expect(status.errorCode).toBe("install_failed");
    expect(status.message).toContain("beforeInstall boom");
    expect(calls.install).toBe(0);
    await Effect.runPromise(update.stop());
  });
});
