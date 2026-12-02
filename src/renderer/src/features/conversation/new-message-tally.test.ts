import type { AgentMessage } from "@openbot/ui/data";
import {
  anchorNewMessages,
  countableTimelineMessage,
  tallyNewMessages,
} from "@openbot/ui/features/conversation/new-message-tally";
import { describe, expect, it } from "vitest";

function message(overrides: Partial<AgentMessage> = {}): AgentMessage {
  return { id: "agent-1", author: "agent", body: "reply", time: "now", ...overrides };
}

describe("new message tally characterization", () => {
  it("resets while the reader follows the latest message", () => {
    const rows = [
      { id: "a", countable: true },
      { id: "b", countable: true },
    ];
    expect(tallyNewMessages({ count: 4, anchorId: "a" }, rows, true)).toEqual({ count: 0, anchorId: "b" });
  });

  it("counts only countable rows appended after the anchor", () => {
    const previous = { count: 1, anchorId: "a" };
    const rows = [
      { id: "a", countable: true },
      { id: "b", countable: false },
      { id: "c", countable: true },
    ];
    expect(tallyNewMessages(previous, rows, false)).toEqual({ count: 2, anchorId: "c" });
  });

  it("keeps the count when the anchor is no longer in the window", () => {
    const previous = { count: 3, anchorId: "gone" };
    expect(tallyNewMessages(previous, [{ id: "c", countable: true }], false)).toEqual({
      count: 3,
      anchorId: "c",
    });
  });

  it("anchors to the newest row", () => {
    expect(
      anchorNewMessages([
        { id: "a", countable: true },
        { id: "b", countable: true },
      ]),
    ).toEqual({
      count: 0,
      anchorId: "b",
    });
  });
});

describe("countable timeline rows", () => {
  it("counts a completed agent reply", () => {
    expect(countableTimelineMessage(message({ id: "agent-1" }))).toBe(true);
  });

  it("never counts the reader's own messages", () => {
    expect(countableTimelineMessage(message({ id: "mine", author: "you" }))).toBe(false);
  });

  it("never counts thinking, plan, subagent or memory rows", () => {
    for (const kind of ["thinking", "plan", "subagents", "memory-changes"] as const) {
      expect(countableTimelineMessage(message({ id: kind, kind }))).toBe(false);
    }
  });

  it("never counts silent agent answers", () => {
    expect(countableTimelineMessage(message({ id: "silent", body: "   " }))).toBe(false);
  });
});
