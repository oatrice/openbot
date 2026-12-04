import {
  CONVERSATION_LOAD_STATUS_DELAY_MS,
  ConversationLoadStatus,
} from "@openbot/ui/features/conversation/ConversationLoadStatus";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ConversationLoadStatus", () => {
  it("renders a cached conversation without a loading flash", () => {
    vi.useFakeTimers();
    render(() => <ConversationLoadStatus loading={false} />);
    flush();

    vi.advanceTimersByTime(CONVERSATION_LOAD_STATUS_DELAY_MS * 4);
    flush();

    expect(screen.queryByText("Loading messages…")).toBeNull();
  });

  it("shows the indicator only after the delay for an uncached conversation", () => {
    vi.useFakeTimers();
    render(() => <ConversationLoadStatus loading />);
    flush();

    expect(screen.queryByText("Loading messages…")).toBeNull();
    vi.advanceTimersByTime(CONVERSATION_LOAD_STATUS_DELAY_MS - 1);
    flush();
    expect(screen.queryByText("Loading messages…")).toBeNull();

    vi.advanceTimersByTime(1);
    flush();

    expect(screen.getByRole("status")).toHaveTextContent("Loading messages…");
  });

  it("clears immediately when the first page applies", () => {
    vi.useFakeTimers();
    const [loading, setLoading] = createSignal(true);
    render(() => <ConversationLoadStatus loading={loading()} />);
    flush();
    vi.advanceTimersByTime(CONVERSATION_LOAD_STATUS_DELAY_MS);
    flush();
    expect(screen.getByText("Loading messages…")).toBeTruthy();

    setLoading(false);
    flush();

    expect(screen.queryByText("Loading messages…")).toBeNull();
  });

  it("does not show a stale indicator after switching agents", () => {
    vi.useFakeTimers();
    const [loading, setLoading] = createSignal(true);
    render(() => <ConversationLoadStatus loading={loading()} />);
    flush();
    vi.advanceTimersByTime(CONVERSATION_LOAD_STATUS_DELAY_MS);
    flush();
    expect(screen.getByText("Loading messages…")).toBeTruthy();

    setLoading(false);
    flush();
    setLoading(true);
    flush();

    expect(screen.queryByText("Loading messages…")).toBeNull();
    vi.advanceTimersByTime(CONVERSATION_LOAD_STATUS_DELAY_MS - 1);
    flush();
    expect(screen.queryByText("Loading messages…")).toBeNull();
    vi.advanceTimersByTime(1);
    flush();
    expect(screen.getByText("Loading messages…")).toBeTruthy();
  });

  it("skips the indicator when the load finishes during the delay", () => {
    vi.useFakeTimers();
    const [loading, setLoading] = createSignal(true);
    render(() => <ConversationLoadStatus loading={loading()} />);
    flush();

    vi.advanceTimersByTime(100);
    setLoading(false);
    flush();
    vi.advanceTimersByTime(CONVERSATION_LOAD_STATUS_DELAY_MS * 2);
    flush();

    expect(screen.queryByText("Loading messages…")).toBeNull();
  });

  it("shows the failed load with a retry action", () => {
    const retry = vi.fn();
    render(() => (
      <ConversationLoadStatus loading={false} error="The conversation could not load. Try again." onRetry={retry} />
    ));

    expect(screen.getByRole("alert")).toHaveTextContent("The conversation could not load. Try again.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(retry).toHaveBeenCalledTimes(1);
  });
});
