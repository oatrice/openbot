import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rowFold, rowMode } from "./ThreadHeader";

const button = 28;
const chevron = 20;

describe("thread header fold", () => {
  it("keeps every control on a wide row", () => {
    expect(rowFold(600, chevron, 100, 160, button)).toBeUndefined();
  });

  it("keeps the name and folds one button on a medium row", () => {
    expect(rowFold(230, chevron, 180, 160, button)).toBe("name");
  });

  it("folds the new-thread button before the list", () => {
    expect(rowFold(200, chevron, 180, 160, button)).toBe("new");
  });

  it("folds the list before everything", () => {
    expect(rowFold(140, chevron, 180, 160, button)).toBe("list");
  });

  it("folds everything on a very narrow row", () => {
    expect(rowFold(50, chevron, 180, 160, button)).toBe("all");
  });

  it("maps free space to the three row modes", () => {
    expect(rowMode(300)).toBe("tabs");
    expect(rowMode(100)).toBe("compact");
    expect(rowMode(10)).toBe("minimal");
  });
});

describe("thread header layering", () => {
  const root = join(import.meta.dirname, "..", "..", "..", "..", "..", "..");
  const read = (path: string) => readFileSync(join(root, path), "utf8");

  it("keeps the thread header and tabs above the sticky day marker", () => {
    const header = read("packages/ui/src/features/conversation/styles/header-layout.css");
    const timeline = read("packages/ui/src/features/conversation/styles/timeline.css");
    const headerRule = header.match(/\.conversation-header\s*\{([^}]*)\}/s)?.[1] ?? "";
    const stickyRule = timeline.match(/\.chat-sticky-day\s*\{([^}]*)\}/s)?.[1] ?? "";
    const headerZ = Number(headerRule.match(/z-index:\s*(\d+)/)?.[1] ?? 0);
    const stickyZ = Number(stickyRule.match(/z-index:\s*(\d+)/)?.[1] ?? 0);
    expect(headerRule).toMatch(/position:\s*relative/);
    expect(headerRule).toMatch(/background:\s*transparent/);
    expect(headerZ).toBeGreaterThan(stickyZ);
    expect(stickyZ).toBeLessThan(60);
    expect(timeline).toMatch(/\.conversation-panel\s*>\s*\.chat-sticky-day\s*\{[^}]*position:\s*absolute/s);
    const appShell = read("src/renderer/src/styles/app-shell.css");
    expect(appShell).toMatch(/\.app-frame-edge(?:-layout)?\s+\.conversation-panel[^{]*\{[^}]*isolation:\s*isolate/s);
  });

  it("keeps the thread menu and side panel header above the sticky day marker", () => {
    const timeline = read("packages/ui/src/features/conversation/styles/timeline.css");
    const menu = read("packages/ui/src/styles/action-menu.css");
    const sidePanel = read("packages/ui/src/features/conversation/styles/side-panel.css");
    expect(menu).toMatch(/\.ui-action-menu\s*\{[^}]*z-index:\s*var\(--openbot-layer-popover\)/s);
    expect(sidePanel).toMatch(/\.side-panel-header\s*\{[^}]*z-index:\s*16/s);
    expect(timeline).toMatch(/\.chat-sticky-day\s*\{[^}]*z-index:\s*0/s);
  });

  it("never hides the whole thread header when the row folds", () => {
    const styles = read("packages/ui/src/features/conversation/styles/agent-threads.css");
    expect(styles).not.toMatch(/\.agent-threads-header:is\(\[data-fold="list"\],\s*\[data-fold="all"\]\)/);
    expect(styles).toMatch(/\[data-fold="all"\]\)\s*\.conversation-title\s*\{\s*visibility:\s*hidden;/s);
  });
});
