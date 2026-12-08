// @vitest-environment node

import type { ServerSummary } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { localRemovalRefusal, withLocalServerRemoved } from "./local-server-removal";

function server(overrides: Partial<ServerSummary> & { id: string }): ServerSummary {
  return {
    notificationsMuted: false,
    notificationsMutedUntil: null,
    notificationLevel: "all",
    name: overrides.id === "local" ? "Local" : overrides.id,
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

const local = () => server({ id: "local", active: true });
const remote = (id = "remote", hidden?: boolean) => server({ id, ...(hidden === undefined ? {} : { hidden }) });

describe("withLocalServerRemoved", () => {
  it("hides the local entry when another server is visible", () => {
    const servers = withLocalServerRemoved([local(), remote()], true);
    expect(servers[0]?.hidden).toBe(true);
    expect(servers[1]).toEqual(remote());
  });

  it("keeps the local entry visible when it is the only server", () => {
    const servers = withLocalServerRemoved([local()], true);
    expect(servers[0]?.hidden).toBeUndefined();
  });

  it("keeps the local entry visible when the only other server is hidden", () => {
    const servers = withLocalServerRemoved([local(), remote("remote", true)], true);
    expect(servers[0]?.hidden).toBeUndefined();
  });

  it("leaves the list alone when the local was not removed", () => {
    const source = [local(), remote()];
    expect(withLocalServerRemoved(source, false)).toEqual(source);
  });

  it("hides the local even when the active row is the local, without touching the child server", () => {
    const child = server({ id: "this-computer", thisComputer: true });
    const servers = withLocalServerRemoved([local(), child], true);
    expect(servers[0]?.hidden).toBe(true);
    expect(servers[1]).toEqual(child);
  });
});

describe("localRemovalRefusal", () => {
  it("allows removal when another visible server exists", () => {
    expect(localRemovalRefusal([local(), remote()])).toBeNull();
  });

  it("refuses removal when the local is the only server", () => {
    const refusal = localRemovalRefusal([local()]);
    expect(refusal).toBeInstanceOf(Error);
    expect(refusal?.message).toContain("local server cannot be removed");
  });

  it("refuses removal when the only other server is hidden", () => {
    expect(localRemovalRefusal([local(), remote("remote", true)])).toBeInstanceOf(Error);
  });
});
