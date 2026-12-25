// @ts-nocheck
import { describe, expect, it } from "vitest";
import { sidePanelModeAfterCloseAll } from "./panels-store";

describe("sidePanelModeAfterCloseAll", () => {
  it("returns a closed pane to the launcher", () => {
    expect(sidePanelModeAfterCloseAll("threads", null)).toBe("side-panel");
    expect(sidePanelModeAfterCloseAll("files", null)).toBe("side-panel");
    expect(sidePanelModeAfterCloseAll("settings", null)).toBe("side-panel");
  });

  it("closes the file preview instead of leaving an empty column", () => {
    expect(sidePanelModeAfterCloseAll("file-preview", null)).toBe("side-panel");
  });

  it("keeps an open side thread, which this action does not close", () => {
    expect(sidePanelModeAfterCloseAll("thread", "thread-9")).toBe("thread");
  });

  it("returns to the launcher when the side thread panel has no thread", () => {
    expect(sidePanelModeAfterCloseAll("thread", null)).toBe("side-panel");
  });

  it("keeps a panel that is already on its launcher", () => {
    expect(sidePanelModeAfterCloseAll("side-panel", null)).toBe("side-panel");
  });

  it("does not reopen a panel that is already closed", () => {
    expect(sidePanelModeAfterCloseAll("none", null)).toBe("none");
  });

  it("leaves a browser window mode alone", () => {
    expect(sidePanelModeAfterCloseAll("browser-expanded", null)).toBe("browser-expanded");
  });
});
