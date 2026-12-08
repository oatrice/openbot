// @vitest-environment node

import type { ServerSummary } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { planLocalHiddenMigration } from "./local-hidden-migration";

function server(overrides: Partial<ServerSummary> & { id: string }): ServerSummary {
  return {
    notificationsMuted: false,
    notificationsMutedUntil: null,
    notificationLevel: "all",
    name: overrides.id,
    kind: overrides.id === "local" ? "local" : "remote",
    state: "online",
    apiUrl: null,
    remoteDesktopAvailable: false,
    logoUrl: null,
    role: null,
    active: false,
    ...overrides,
  };
}

describe("planLocalHiddenMigration", () => {
  it("selects another server first when the local row is active", () => {
    const local = server({ id: "local", active: true });
    const remote = server({ id: "remote" });
    expect(planLocalHiddenMigration([local, remote])).toEqual({ selectServerId: "remote", localServerId: "local" });
  });

  it("does not switch servers when the local row is not active", () => {
    const local = server({ id: "local" });
    const remote = server({ id: "remote", active: true });
    expect(planLocalHiddenMigration([local, remote])).toEqual({ selectServerId: null, localServerId: "local" });
  });

  it("keeps the legacy key when no other server is visible", () => {
    expect(planLocalHiddenMigration([server({ id: "local", active: true })])).toBeNull();
    expect(planLocalHiddenMigration([server({ id: "local" }), server({ id: "remote", hidden: true })])).toBeNull();
  });

  it("does nothing without a local row", () => {
    expect(planLocalHiddenMigration([server({ id: "remote" })])).toBeNull();
  });
});
