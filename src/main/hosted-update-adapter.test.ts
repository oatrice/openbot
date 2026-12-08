// @vitest-environment node

import { describe, expect, it } from "vitest";
import { HostedUpdateAdapter } from "./hosted-update-adapter";

function manifest(version: string): string {
  return `version: ${version}\nfiles:\n  - url: OpenBot-${version}-x86_64.AppImage\n`;
}

function adapter(currentVersion: string, candidate: string): HostedUpdateAdapter {
  return new HostedUpdateAdapter({
    currentVersion,
    arch: "x64",
    fetch: Object.assign(async () => new Response(manifest(candidate), { status: 200 }), {
      preconnect: () => undefined,
    }),
  });
}

describe("HostedUpdateAdapter fork guard", () => {
  it("does not offer an upstream candidate to a fork build", async () => {
    const result = await adapter("0.85.0-oat.3", "0.86.1").checkForUpdates();
    expect(result.isUpdateAvailable).toBe(false);
  });

  it("offers a newer fork candidate", async () => {
    const result = await adapter("0.85.0-oat.3", "0.86.0-oat.1").checkForUpdates();
    expect(result.isUpdateAvailable).toBe(true);
    expect(result.updateInfo.version).toBe("0.86.0-oat.1");
  });

  it("keeps the normal behaviour for an upstream build", async () => {
    const result = await adapter("0.86.0", "0.86.1").checkForUpdates();
    expect(result.isUpdateAvailable).toBe(true);
  });
});
