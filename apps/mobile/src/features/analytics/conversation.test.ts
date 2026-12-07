// biome-ignore-all lint/nursery/noUnsafeTypeAssertion: the analytics double is a minimal test implementation.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MobileAnalytics } from "./analytics-core";
import { MobileConversationAnalytics } from "./conversation";

function analytics() {
  const track = vi.fn();
  const value = { scope: () => ({ track }) } as unknown as MobileAnalytics;
  return { value, track };
}

describe("MobileConversationAnalytics", () => {
  const originalRaf = globalThis.requestAnimationFrame;
  afterEach(() => {
    globalThis.requestAnimationFrame = originalRaf;
    vi.restoreAllMocks();
  });

  it("splits server wait from the first paint and keeps the total", () => {
    const { value, track } = analytics();
    const frames: (() => void)[] = [];
    globalThis.requestAnimationFrame = ((callback: () => void) => {
      frames.push(callback);
      return 0;
    }) as typeof requestAnimationFrame;
    let now = 100;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    const conversation = new MobileConversationAnalytics(value);
    conversation.update(true, false, false, "thread");
    now = 140;
    conversation.update(true, true, false, "thread");
    now = 150;
    frames[0]?.();

    expect(track).toHaveBeenCalledWith("conversation_opened", {
      result: "succeeded",
      duration_ms: 50,
      server_ms: 40,
      paint_ms: 10,
      entry: "thread",
    });
  });

  it("reports a failure once with the total and no phases", () => {
    const { value, track } = analytics();
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const conversation = new MobileConversationAnalytics(value);

    conversation.update(true, false, false, "chat");
    now = 25;
    conversation.update(true, false, true, "chat");

    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("conversation_opened", {
      result: "failed",
      duration_ms: 25,
      failure_code: "load_failed",
      entry: "chat",
    });
  });
});
