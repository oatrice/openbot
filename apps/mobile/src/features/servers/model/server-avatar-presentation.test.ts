import { describe, expect, it } from "vitest";
import type { MobileServer } from "../../workspace/model/workspace-types";
import {
  CONNECTING_INDICATOR_DELAY_MS,
  serverAvatarPresentation,
  shouldShowConnectingIndicator,
} from "./server-avatar-presentation";

type StatusServer = Pick<MobileServer, "state" | "initialConnectionPending" | "resuming">;

function server(overrides: Partial<StatusServer>): StatusServer {
  return { state: "offline", initialConnectionPending: false, resuming: false, ...overrides };
}

describe("phone server avatar presentation", () => {
  it("keeps a first connection at full color and marks it as connecting", () => {
    const presentation = serverAvatarPresentation(
      server({ state: "connecting", initialConnectionPending: true }),
      true,
    );
    expect(presentation).toEqual({ connecting: true, dotTone: "warning", muted: false });
  });

  it("keeps the disconnected appearance for offline, error, and unknown servers", () => {
    for (const state of ["offline", "error", "unknown"] as const) {
      const presentation = serverAvatarPresentation(server({ state }), true);
      expect(presentation.connecting).toBe(false);
      expect(presentation.muted).toBe(true);
      expect(presentation.dotTone).toBe(state === "error" ? "danger" : "offline");
    }
  });

  it("does not treat a reconnect after an online session as connecting", () => {
    const presentation = serverAvatarPresentation(
      server({ state: "connecting", initialConnectionPending: false }),
      true,
    );
    expect(presentation).toEqual({ connecting: false, dotTone: "offline", muted: true });
  });

  it("keeps online and resuming servers at full color", () => {
    expect(serverAvatarPresentation(server({ state: "online" }), true)).toEqual({
      connecting: false,
      dotTone: "success",
      muted: false,
    });
    expect(
      serverAvatarPresentation(server({ state: "connecting", initialConnectionPending: true, resuming: true }), true),
    ).toEqual({
      connecting: false,
      dotTone: "success",
      muted: false,
    });
  });

  it("never mutes or marks a server without a status", () => {
    const presentation = serverAvatarPresentation(
      server({ state: "connecting", initialConnectionPending: true }),
      false,
    );
    expect(presentation.connecting).toBe(false);
    expect(presentation.muted).toBe(false);
  });
});

describe("phone connecting indicator delay", () => {
  it("waits roughly 150 to 200 ms before showing the spinner", () => {
    expect(CONNECTING_INDICATOR_DELAY_MS).toBeGreaterThanOrEqual(150);
    expect(CONNECTING_INDICATOR_DELAY_MS).toBeLessThanOrEqual(200);
    expect(shouldShowConnectingIndicator(true, 0)).toBe(false);
    expect(shouldShowConnectingIndicator(true, CONNECTING_INDICATOR_DELAY_MS - 1)).toBe(false);
    expect(shouldShowConnectingIndicator(true, CONNECTING_INDICATOR_DELAY_MS)).toBe(true);
  });

  it("never shows the spinner when the server is not connecting", () => {
    expect(shouldShowConnectingIndicator(false, 0)).toBe(false);
    expect(shouldShowConnectingIndicator(false, CONNECTING_INDICATOR_DELAY_MS * 10)).toBe(false);
  });
});
