// @vitest-environment node
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { desktopWindowTitle, desktopWindowTitleWhenServicesUnavailable } from "./main-window-title";

const SERVERS = [
  { id: LOCAL_SERVER_ID, name: "Local" },
  { id: "srv-a", name: "Main-Prod" },
  { id: "srv-b", name: "Ops VM" },
];

const BASE = "OpenBot Local Host";

describe("desktopWindowTitle", () => {
  it("shows the active remote server name", () => {
    expect(
      desktopWindowTitle({
        baseTitle: BASE,
        activeServerId: "srv-a",
        servers: SERVERS,
      }),
    ).toBe("OpenBot Local Host — Main-Prod");
  });

  it("shows distinct titles for different active servers", () => {
    const first = desktopWindowTitle({ baseTitle: BASE, activeServerId: "srv-a", servers: SERVERS });
    const second = desktopWindowTitle({ baseTitle: BASE, activeServerId: "srv-b", servers: SERVERS });
    expect(first).toBe("OpenBot Local Host — Main-Prod");
    expect(second).toBe("OpenBot Local Host — Ops VM");
    expect(first).not.toBe(second);
  });

  it("keeps the localized base title for the local server", () => {
    expect(
      desktopWindowTitle({
        baseTitle: "OpenBot ไคลเอนต์ในเครื่อง",
        activeServerId: LOCAL_SERVER_ID,
        servers: SERVERS,
      }),
    ).toBe("OpenBot ไคลเอนต์ในเครื่อง");
  });

  it("keeps the test-client base title when a remote server is active", () => {
    expect(
      desktopWindowTitle({
        baseTitle: "OpenBot Local Client",
        activeServerId: "srv-a",
        servers: SERVERS,
      }),
    ).toBe("OpenBot Local Client — Main-Prod");
  });

  it("shows a clear state when there is no active server", () => {
    expect(
      desktopWindowTitle({
        baseTitle: BASE,
        activeServerId: "",
        servers: SERVERS,
      }),
    ).toBe("OpenBot Local Host — No server");
  });

  it("shows a clear state for a null or missing active server", () => {
    expect(desktopWindowTitle({ baseTitle: BASE, activeServerId: null, servers: SERVERS })).toBe(
      "OpenBot Local Host — No server",
    );
    expect(desktopWindowTitle({ baseTitle: BASE, activeServerId: undefined, servers: SERVERS })).toBe(
      "OpenBot Local Host — No server",
    );
  });

  it("falls back to server id when name is missing", () => {
    expect(
      desktopWindowTitle({
        baseTitle: BASE,
        activeServerId: "srv-x",
        servers: [{ id: "srv-x", name: "" }],
      }),
    ).toBe("OpenBot Local Host — srv-x");
  });

  it("falls back to server id when the active server is unknown", () => {
    expect(desktopWindowTitle({ baseTitle: BASE, activeServerId: "srv-z", servers: SERVERS })).toBe(
      "OpenBot Local Host — srv-z",
    );
  });

  it("falls back to server id when the server name is only whitespace", () => {
    expect(
      desktopWindowTitle({
        baseTitle: BASE,
        activeServerId: "srv-space",
        servers: [{ id: "srv-space", name: "   " }],
      }),
    ).toBe("OpenBot Local Host — srv-space");
  });

  it("trims a server name before showing it", () => {
    expect(
      desktopWindowTitle({
        baseTitle: BASE,
        activeServerId: "srv-pad",
        servers: [{ id: "srv-pad", name: "  Main-Prod  " }],
      }),
    ).toBe("OpenBot Local Host — Main-Prod");
  });

  it("keeps the existing base title when services are unavailable", () => {
    expect(desktopWindowTitleWhenServicesUnavailable("OpenBot Local Host")).toBe("OpenBot Local Host");
  });
});
