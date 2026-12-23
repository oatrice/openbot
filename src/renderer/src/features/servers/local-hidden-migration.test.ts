// @vitest-environment node

import type { ServerSummary } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { localHiddenMigrationIntent, planLocalHiddenMigration } from "./local-hidden-migration";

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

describe("localHiddenMigrationIntent", () => {
  it("waits instead of starting the migration when the local row is not hydrated", () => {
    expect(localHiddenMigrationIntent(server({ id: "local", role: "owner", hidden: undefined }))).toBe("wait");
  });

  it("unhides when the local row is hidden", () => {
    expect(localHiddenMigrationIntent(server({ id: "local", hidden: true }))).toBe("unhide");
  });

  it("writes the account flag for a configured local", () => {
    expect(localHiddenMigrationIntent(server({ id: "local", role: "owner", hidden: false }))).toBe("write");
  });

  it("removes the unconfigured local", () => {
    expect(localHiddenMigrationIntent(server({ id: "local", role: null }))).toBe("remove");
  });
});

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
