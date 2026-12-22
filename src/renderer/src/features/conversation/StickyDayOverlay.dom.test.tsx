import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { measureStickyDayFrame, StickyDayOverlay } from "./StickyDayOverlay";

afterEach(cleanup);

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  };
}

describe("StickyDayOverlay", () => {
  it("mounts the sticky day marker directly inside .conversation-panel instead of document.body", async () => {
    const [panel, setPanel] = createSignal<HTMLElement>();
    const { container } = render(() => (
      <main ref={setPanel} class="conversation-panel">
        <header class="conversation-header" />
        <StickyDayOverlay mount={panel()} label="Yesterday" frame={{ left: 0, top: 38, width: 640 }} />
      </main>
    ));

    const label = await screen.findByText("Yesterday");
    const panelEl = panel();
    expect(panelEl).toBeTruthy();
    expect(panelEl?.contains(label)).toBe(true);
    expect(
      Array.from(panelEl?.children ?? []).some(
        (el) => el.contains(label) && el instanceof HTMLElement && el.style.top === "38px",
      ),
    ).toBe(true);
    expect(Array.from(document.body.children).some((el) => el !== container && el.contains(label))).toBe(false);
  });

  it("does not fall back to document.body when mount is unavailable", () => {
    render(() => <StickyDayOverlay mount={undefined} label="Yesterday" frame={{ left: 0, top: 38, width: 640 }} />);

    expect(screen.queryByText("Yesterday")).toBeNull();
    expect(document.body.textContent ?? "").not.toContain("Yesterday");
  });

  it("clamps sticky day top below the transparent header and positions relative to .conversation-panel", () => {
    const panel = document.createElement("main");
    panel.className = "conversation-panel";
    const header = document.createElement("header");
    header.className = "conversation-header";
    const scroller = document.createElement("div");
    scroller.className = "conversation-scroll";
    panel.append(header, scroller);

    panel.getBoundingClientRect = () => rect(240, 20, 800, 600);
    header.getBoundingClientRect = () => rect(240, 20, 800, 38);
    scroller.getBoundingClientRect = () => rect(240, 46, 800, 500);
    Object.defineProperty(scroller, "clientWidth", { value: 785 });

    expect(measureStickyDayFrame(panel, scroller)).toEqual({
      left: 0,
      top: 38,
      width: 785,
    });

    scroller.getBoundingClientRect = () => rect(240, 66, 800, 480);
    expect(measureStickyDayFrame(panel, scroller)).toEqual({
      left: 0,
      top: 46,
      width: 785,
    });
  });

  it("keeps ConversationTimeline sticky day mounted through StickyDayOverlay rather than a root Portal", () => {
    const source = readFileSync(join(import.meta.dirname, "ConversationTimeline.tsx"), "utf8");
    expect(source).toContain("<StickyDayOverlay");
    expect(source).toContain("conversationPanelElement()");
    expect(source).not.toMatch(/<Portal>\s*<div[^>]*chat-sticky-day/s);
  });

  it("clears the sticky day while another workspace page covers the conversation", () => {
    const source = readFileSync(join(import.meta.dirname, "ConversationTimeline.tsx"), "utf8");
    expect(source).toMatch(/if \(props\.workspaceCovered \|\| !scroller \|\| !panel\)/);
    expect(source).toMatch(/covered: props\.workspaceCovered === true/);
  });
});
