// @ts-nocheck
import { threadStickyDayLabel } from "@openbot/ui/features/conversation/threads/AgentThreadView";
import { describe, expect, it } from "vitest";

function rect(top: number, height: number): DOMRect {
  return {
    x: 0,
    y: top,
    left: 0,
    top,
    width: 640,
    height,
    right: 640,
    bottom: top + height,
    toJSON: () => ({}),
  };
}

function thread(rows: number): HTMLElement {
  const scroller = document.createElement("section");
  scroller.className = "conversation-scroll agent-thread-scroll";
  scroller.getBoundingClientRect = () => rect(50, 500);
  for (let index = 0; index < rows; index += 1) {
    const row = document.createElement("div");
    row.className = "virtual-chat-row";
    row.dataset.threadIndex = String(index);
    row.getBoundingClientRect = () => rect(50 + index * 100, 100);
    scroller.append(row);
  }
  return scroller;
}

const SECTIONS = [
  { index: 0, label: "Yesterday" },
  { index: 3, label: "Today" },
];

describe("threadStickyDayLabel", () => {
  it("pins the day label of the section above the first visible row", () => {
    const scroller = thread(6);
    scroller.getBoundingClientRect = () => rect(250, 500);
    expect(threadStickyDayLabel({ covered: false, scroller, sections: SECTIONS })).toBe("Yesterday");
  });

  it("returns null while another workspace page covers the thread", () => {
    const scroller = thread(6);
    expect(threadStickyDayLabel({ covered: true, scroller, sections: SECTIONS })).toBeNull();
  });

  it("returns null when the first visible row starts its own day section", () => {
    const scroller = thread(6);
    scroller.getBoundingClientRect = () => rect(350, 500);
    expect(threadStickyDayLabel({ covered: false, scroller, sections: SECTIONS })).toBeNull();
  });

  it("returns null when the scroller is not mounted", () => {
    expect(threadStickyDayLabel({ covered: false, scroller: undefined, sections: SECTIONS })).toBeNull();
  });
});
