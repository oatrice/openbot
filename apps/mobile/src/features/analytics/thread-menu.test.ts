import { describe, expect, it, vi } from "vitest";
import { sanitizeMobileEvent } from "./events";
import { createThreadMenuReporter, THREAD_MENU_EVENT_CAP, threadMenuBucket } from "./thread-menu";

describe("thread menu analytics", () => {
  it("buckets the open thread count", () => {
    expect(threadMenuBucket(0)).toBe("0");
    expect(threadMenuBucket(1)).toBe("1-5");
    expect(threadMenuBucket(5)).toBe("1-5");
    expect(threadMenuBucket(6)).toBe("6-20");
    expect(threadMenuBucket(20)).toBe("6-20");
    expect(threadMenuBucket(21)).toBe("21+");
  });

  it("reports first and repeat opens with rounded times", () => {
    const track = vi.fn();
    const report = createThreadMenuReporter(track);
    report({ durationMs: 91.6, first: true, threads: 3 });
    report({ durationMs: 12.2, first: false, threads: 25 });
    expect(track.mock.calls).toEqual([
      ["thread_menu_opened", { duration_ms: 92, opened: "first", threads: "1-5" }],
      ["thread_menu_opened", { duration_ms: 12, opened: "repeat", threads: "21+" }],
    ]);
  });

  it("stops at the session cap", () => {
    const track = vi.fn();
    const report = createThreadMenuReporter(track);
    for (let index = 0; index < THREAD_MENU_EVENT_CAP + 3; index += 1) {
      report({ durationMs: 10, first: index === 0, threads: 0 });
    }
    expect(track).toHaveBeenCalledTimes(THREAD_MENU_EVENT_CAP);
  });

  it("accepts only the documented fields", () => {
    const event = sanitizeMobileEvent("thread_menu_opened", {
      duration_ms: 42,
      opened: "first",
      threads: "6-20",
      title: "secret thread title",
      agent_name: "secret",
    });
    expect(event).toEqual({ duration_ms: 42, opened: "first", threads: "6-20" });
  });
});
