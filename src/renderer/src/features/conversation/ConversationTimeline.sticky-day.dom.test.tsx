// @ts-nocheck
import { describe, expect, it } from "vitest";
import { stickyDayLabel } from "./ConversationTimeline";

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

/** A real scroll container whose rows sit 100px apart, with the viewport top at 50. */
function timeline(rows: number): { panel: HTMLElement; scroller: HTMLElement } {
  const panel = document.createElement("main");
  panel.className = "conversation-panel";
  const scroller = document.createElement("div");
  scroller.className = "conversation-scroll";
  scroller.getBoundingClientRect = () => rect(50, 500);
  for (let index = 0; index < rows; index += 1) {
    const row = document.createElement("div");
    row.className = "virtual-chat-row";
    row.dataset.index = String(index);
    row.getBoundingClientRect = () => rect(50 + index * 100, 100);
    scroller.append(row);
  }
  panel.append(scroller);
  return { panel, scroller };
}

const SECTIONS = [
  { index: 0, label: "Yesterday" },
  { index: 3, label: "Today" },
];

describe("stickyDayLabel", () => {
  it("pins the day label of the section above the first visible row", () => {
    const { panel, scroller } = timeline(6);
    scroller.getBoundingClientRect = () => rect(250, 500);
    expect(stickyDayLabel({ covered: false, scroller, panel, sections: SECTIONS })).toBe("Yesterday");
  });

  it("returns null while another workspace page covers the conversation", () => {
    const { panel, scroller } = timeline(6);
    expect(stickyDayLabel({ covered: true, scroller, panel, sections: SECTIONS })).toBeNull();
  });

  it("returns null when the first visible row starts its own day section", () => {
    const { panel, scroller } = timeline(6);
    scroller.getBoundingClientRect = () => rect(350, 500);
    expect(stickyDayLabel({ covered: false, scroller, panel, sections: SECTIONS })).toBeNull();
  });

  it("returns null when the scroller or panel is not mounted", () => {
    const { panel, scroller } = timeline(2);
    expect(stickyDayLabel({ covered: false, scroller: undefined, panel, sections: SECTIONS })).toBeNull();
    expect(stickyDayLabel({ covered: false, scroller, panel: undefined, sections: SECTIONS })).toBeNull();
  });
});
