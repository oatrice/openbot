import { describe, expect, it } from "vitest";
import { chatRefreshPlan } from "./chat-refresh";

const base = { online: true, loaded: true, loading: false, threadLoading: false };

describe("chat refresh plan", () => {
  it("refreshes the main chat when no thread is open", () => {
    expect(chatRefreshPlan({ ...base })).toEqual({ surface: "main" });
  });

  it("refreshes the open thread when one is open", () => {
    expect(chatRefreshPlan({ ...base, threadId: "task-1" })).toEqual({ surface: "thread" });
  });

  it("is disabled while the main chat loads", () => {
    expect(chatRefreshPlan({ ...base, loading: true })).toEqual({ surface: "main", disabledReason: "loading" });
    expect(chatRefreshPlan({ ...base, loaded: false })).toEqual({ surface: "main", disabledReason: "loading" });
  });

  it("is disabled while the open thread loads", () => {
    expect(chatRefreshPlan({ ...base, threadId: "task-1", threadLoading: true })).toEqual({
      surface: "thread",
      disabledReason: "loading",
    });
  });

  it("is disabled while the server is offline, for both surfaces", () => {
    expect(chatRefreshPlan({ ...base, online: false })).toEqual({ surface: "main", disabledReason: "offline" });
    expect(chatRefreshPlan({ ...base, threadId: "task-1", online: false })).toEqual({
      surface: "thread",
      disabledReason: "offline",
    });
  });
});
