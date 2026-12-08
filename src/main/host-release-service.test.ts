// @vitest-environment node

import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { HostReleaseService } from "./host-release-service";

function manifest(version: string): string {
  return `version: ${version}\nfiles:\n  - url: OpenBot-${version}-x86_64.AppImage\n`;
}

function service(currentVersion: string, candidate: string): HostReleaseService {
  return new HostReleaseService({
    currentVersion,
    packaged: true,
    platform: "linux",
    arch: "x64",
    environment: {},
    updateStatus: () => ({ phase: "idle", managedByHost: false }),
    installationMode: null,
    fetch: Object.assign(async () => new Response(manifest(candidate), { status: 200 }), {
      preconnect: () => undefined,
    }),
  });
}

describe("HostReleaseService fork guard", () => {
  it("rejects an upstream candidate when the current build is a fork", async () => {
    const status = await Effect.runPromise(service("0.85.0-oat.3", "0.86.1").check());
    expect(status.phase).toBe("up-to-date");
    expect(status.latestVersion).toBeNull();
  });

  it("accepts a newer fork candidate", async () => {
    const status = await Effect.runPromise(service("0.85.0-oat.3", "0.86.0-oat.1").check());
    expect(status.phase).toBe("available");
    expect(status.latestVersion).toBe("0.86.0-oat.1");
  });

  it("keeps the normal behaviour for an upstream build", async () => {
    const status = await Effect.runPromise(service("0.86.0", "0.86.1").check());
    expect(status.phase).toBe("available");
    expect(status.latestVersion).toBe("0.86.1");
  });
});
