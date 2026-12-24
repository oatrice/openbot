// @vitest-environment node
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { desktopWindowTitle, desktopWindowTitleWhenServicesUnavailable } from "./main-window-title";

const SERVERS = [
  { id: LOCAL_SERVER_ID, name: "Local" },
  { id: "srv-a", name: "Main-Prod" },
  { id: "srv-b", name: "Ops VM" },
];

describe("desktopWindowTitle", () => {
  it("shows the active remote server name", () => {
    expect(
      desktopWindowTitle({
        activeServerId: "srv-a",
        servers: SERVERS,
      }),
    ).toBe("OpenBot — Main-Prod");
  });

  it("updates when the active server changes", () => {
    const first = desktopWindowTitle({ activeServerId: "srv-a", servers: SERVERS });
    const second = desktopWindowTitle({ activeServerId: "srv-b", servers: SERVERS });
    expect(first).toBe("OpenBot — Main-Prod");
    expect(second).toBe("OpenBot — Ops VM");
    expect(first).not.toBe(second);
  });

  it("shows local server clearly", () => {
    expect(
      desktopWindowTitle({
        activeServerId: LOCAL_SERVER_ID,
        servers: SERVERS,
      }),
    ).toBe("OpenBot — Local");
  });

  it("shows a clear state when there is no active server", () => {
    expect(
      desktopWindowTitle({
        activeServerId: "",
        servers: SERVERS,
      }),
    ).toBe("OpenBot — No server");
  });

  it("falls back to server id when name is missing", () => {
    expect(
      desktopWindowTitle({
        activeServerId: "srv-x",
        servers: [{ id: "srv-x", name: "" }],
      }),
    ).toBe("OpenBot — srv-x");
  });

  it("keeps the existing base title when services are unavailable", () => {
    expect(desktopWindowTitleWhenServicesUnavailable("OpenBot Local Host")).toBe("OpenBot Local Host");
  });
});
