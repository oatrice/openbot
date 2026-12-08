// @vitest-environment node

import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { type UpdateAdapter, UpdateService } from "./update-service";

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
