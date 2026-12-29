// @ts-nocheck
import { CONVERSATION_LOAD_STATUS_DELAY_MS } from "@openbot/ui/features/conversation/ConversationLoadStatus";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConversationTimelineLoadStatus } from "./ConversationTimeline";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("main chat initial load status", () => {
  it("shows a loading indicator for a slow direct chat load", () => {
    vi.useFakeTimers();
    render(() => <ConversationTimelineLoadStatus loaded={false} loading />);
    flush();

    expect(screen.queryByText("Loading messages…")).toBeNull();
    vi.advanceTimersByTime(CONVERSATION_LOAD_STATUS_DELAY_MS);
    flush();

    expect(screen.getByRole("status")).toHaveTextContent("Loading messages…");
  });

  it("renders a cached main chat without a loading flash", () => {
    vi.useFakeTimers();
    render(() => <ConversationTimelineLoadStatus loaded loading />);
    flush();
    vi.advanceTimersByTime(CONVERSATION_LOAD_STATUS_DELAY_MS * 4);
    flush();

    expect(screen.queryByText("Loading messages…")).toBeNull();
  });

  it("shows a direct-chat load error with a working retry button", () => {
    const retry = vi.fn();
    render(() => (
      <ConversationTimelineLoadStatus
        loaded={false}
        loadError="The conversation could not load. Try again."
        onRetryLoad={retry}
      />
    ));

    expect(screen.getByRole("alert")).toHaveTextContent("The conversation could not load. Try again.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("keeps channel loading behavior and ignores direct-chat errors", () => {
    vi.useFakeTimers();
    render(() => (
      <ConversationTimelineLoadStatus
        loaded={false}
        loadError="direct error must not show for channel"
        loading
        channel={{ loading: () => true }}
      />
    ));
    flush();
    vi.advanceTimersByTime(CONVERSATION_LOAD_STATUS_DELAY_MS);
    flush();

    expect(screen.getByRole("status")).toHaveTextContent("Loading messages…");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
