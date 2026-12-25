// @ts-nocheck
import type { AgentMessage, AgentProfile } from "@openbot/ui/data";
import { AgentThreadView } from "@openbot/ui/features/conversation/threads/AgentThreadView";
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

const agent = {
  id: "bot-a",
  name: "Bot A",
  title: "Assistant",
  description: "Test agent",
  notifications: false,
  provider: "opencode",
  model: "test-model",
  reasoningEffort: "medium",
  threadId: null,
  avatarSeed: "bot-a",
  avatarHue: null,
  avatarUrl: null,
  time: "now",
  preview: "",
} satisfies AgentProfile;

function message(id: string, overrides: Partial<AgentMessage> = {}): AgentMessage {
  return { id, author: "agent", body: `reply ${id}`, time: "now", ...overrides };
}

function renderThread(
  options: {
    scrollNavigation?: boolean;
    messages?: AgentMessage[];
    newerMessages?: { loading: boolean; onLoad: () => void };
    olderMessages?: { loading: boolean; onLoad: () => void };
    onJumpToLatest?: () => void;
    onJumpToOldest?: () => void;
    scrollHeight?: number;
  } = {},
) {
  const initial = options.messages ?? [message("a"), message("b")];
  const [messages, setMessages] = createSignal(initial);
  const onLoadLatest = vi.fn();
  const scrollTo = vi.fn();
  let scroller: HTMLElement | undefined;
  render(() => (
    <AgentThreadView
      task={null}
      limit={1}
      agent={agent}
      agents={[agent]}
      messages={messages()}
      draft=""
      onDraftChange={() => undefined}
      onSend={() => Promise.resolve(true)}
      onStop={() => undefined}
      onOpenLink={() => undefined}
      onPreview={() => undefined}
      onAttachmentAction={() => undefined}
      onRespondApproval={() => Promise.resolve(true)}
      scrollNavigation={options.scrollNavigation}
      newerMessages={options.newerMessages ? { ...options.newerMessages, onLoad: onLoadLatest } : undefined}
      olderMessages={options.olderMessages}
      onJumpToLatest={options.onJumpToLatest}
      onJumpToOldest={options.onJumpToOldest}
      scrollRef={(element) => {
        scroller = element;
        Object.defineProperty(element, "scrollHeight", { value: options.scrollHeight ?? 2000, configurable: true });
        Object.defineProperty(element, "clientHeight", { value: 400, configurable: true });
        Object.defineProperty(element, "scrollTo", { value: scrollTo, configurable: true });
      }}
    />
  ));
  const scrollUp = () => {
    if (!scroller) throw new Error("thread scroller was not mounted");
    // The thread now only leaves the bottom for input it can attribute to the reader
    // (wheel, touch, keys or a drag), so a scripted scroll must carry the gesture too.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
    scroller.scrollTop = 600;
    scroller.dispatchEvent(new Event("scroll"));
    scroller.scrollTop = 300;
    scroller.dispatchEvent(new Event("scroll"));
  };
  const scrollToOffset = (top: number) => {
    if (!scroller) throw new Error("thread scroller was not mounted");
    scroller.scrollTop = top;
    scroller.dispatchEvent(new Event("scroll"));
  };
  const scrollUpTo = (top: number) => {
    if (!scroller) throw new Error("thread scroller was not mounted");
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
    scroller.scrollTop = top;
    scroller.dispatchEvent(new Event("scroll"));
  };
  return {
    setMessages,
    onLoadLatest,
    scrollTo,
    scrollUp,
    scrollToOffset,
    scrollUpTo,
    scrollTop: () => scroller?.scrollTop,
  };
}

async function endpointsShown(): Promise<void> {
  // The thread mounts pinned to the bottom, so the up button is the first endpoint to appear.
  await waitFor(() => expect(screen.queryByRole("button", { name: /go to oldest loaded/i })).not.toBeNull());
}

describe("AgentThreadView scroll-to-bottom navigation", () => {
  it("shows no explicit endpoints when the flag is off", async () => {
    renderThread({ newerMessages: { loading: false, onLoad: () => undefined } });
    await waitFor(() => expect(screen.queryByRole("button", { name: /scroll to latest/i })).not.toBeNull());
    expect(screen.queryByRole("button", { name: /go to latest/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /go to oldest loaded/i })).toBeNull();
  });

  it("shows both endpoints in the middle when the flag is on, with no floating duplicate", async () => {
    const view = renderThread({ scrollNavigation: true, newerMessages: { loading: false, onLoad: () => undefined } });
    await endpointsShown();
    view.scrollUpTo(1200);
    await waitFor(() => expect(screen.getByRole("button", { name: /go to latest/i })).toBeTruthy());
    expect(screen.getByRole("button", { name: /go to oldest loaded/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /scroll to latest/i })).toBeNull();
  });

  it("hides the up button at the top and the down button at the bottom, with top hysteresis", async () => {
    const view = renderThread({ scrollNavigation: true });
    await endpointsShown();
    // The thread mounts at the bottom: the down button is already hidden.
    expect(screen.queryByRole("button", { name: /go to latest/i })).toBeNull();
    view.scrollUpTo(0);
    await waitFor(() => expect(screen.queryByRole("button", { name: /go to oldest loaded/i })).toBeNull());
    expect(screen.getByRole("button", { name: /go to latest/i })).toBeTruthy();

    view.scrollToOffset(1200);
    await waitFor(() => expect(screen.getByRole("button", { name: /go to oldest loaded/i })).toBeTruthy());

    view.scrollToOffset(1600);
    await waitFor(() => expect(screen.queryByRole("button", { name: /go to latest/i })).toBeNull());
    expect(screen.getByRole("button", { name: /go to oldest loaded/i })).toBeTruthy();

    // Top hysteresis: enters at 80px, stays until above 120px.
    view.scrollUpTo(100);
    await waitFor(() => expect(screen.getByRole("button", { name: /go to oldest loaded/i })).toBeTruthy());
    view.scrollUpTo(80);
    await waitFor(() => expect(screen.queryByRole("button", { name: /go to oldest loaded/i })).toBeNull());
    view.scrollUpTo(100);
    await Promise.resolve();
    expect(screen.queryByRole("button", { name: /go to oldest loaded/i })).toBeNull();
    view.scrollToOffset(121);
    await waitFor(() => expect(screen.getByRole("button", { name: /go to oldest loaded/i })).toBeTruthy());
  });

  it("hides both endpoints when the top and bottom zones overlap", async () => {
    const view = renderThread({ scrollNavigation: true, scrollHeight: 480 });
    await waitFor(() => expect(screen.getByText(/reply a/i)).toBeTruthy());
    view.scrollUpTo(40);
    await waitFor(() => expect(screen.queryByRole("button", { name: /go to oldest loaded/i })).toBeNull());
    expect(screen.queryByRole("button", { name: /go to latest/i })).toBeNull();
  });

  it("scrolls the thread to the bottom and clears the badge on go-to-latest", async () => {
    const onJumpToLatest = vi.fn();
    const view = renderThread({
      scrollNavigation: true,
      newerMessages: { loading: false, onLoad: () => undefined },
      onJumpToLatest,
    });
    await endpointsShown();
    view.scrollUp();
    view.setMessages((current) => [...current, message("c")]);
    await waitFor(() => expect(screen.getByRole("button", { name: /1 new message/i })).toBeTruthy());
    expect(view.scrollTop()).toBe(300);
    screen.getByRole("button", { name: /1 new message/i }).click();
    await waitFor(() => expect(screen.queryByRole("button", { name: /new message/i })).toBeNull());
    expect(view.scrollTo).toHaveBeenCalledWith({ top: 2000, behavior: "smooth" });
    expect(view.onLoadLatest).toHaveBeenCalledTimes(1);
    expect(onJumpToLatest).toHaveBeenCalledTimes(1);
  });

  it("reaches the latest page when the thread has no newer page", async () => {
    const view = renderThread({ scrollNavigation: true });
    await endpointsShown();
    view.scrollUpTo(1200);
    await waitFor(() => expect(screen.getByRole("button", { name: /go to latest/i })).toBeTruthy());
    screen.getByRole("button", { name: /go to latest/i }).click();
    expect(view.scrollTo).toHaveBeenCalledWith({ top: 2000, behavior: "smooth" });
    expect(view.onLoadLatest).not.toHaveBeenCalled();
  });

  it("loads older history and moves to the top on go-to-oldest", async () => {
    const onLoad = vi.fn();
    const onJumpToOldest = vi.fn();
    const view = renderThread({
      scrollNavigation: true,
      olderMessages: { loading: false, onLoad },
      onJumpToOldest,
    });
    await endpointsShown();
    view.scrollUpTo(1200);
    await waitFor(() => expect(screen.getByRole("button", { name: /go to latest/i })).toBeTruthy());
    screen.getByRole("button", { name: /go to oldest loaded/i }).click();
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(view.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(onJumpToOldest).toHaveBeenCalledTimes(1);
  });

  it("counts a reply once it completes and ignores later streaming deltas", async () => {
    const view = renderThread({ scrollNavigation: true });
    await endpointsShown();
    view.scrollUp();
    view.setMessages((current) => [...current, message("stream", { streaming: true })]);
    await Promise.resolve();
    expect(screen.queryByRole("button", { name: /new message/i })).toBeNull();

    view.setMessages((current) =>
      current.map((entry) => (entry.id === "stream" ? message("stream", { streaming: false }) : entry)),
    );
    await waitFor(() => expect(screen.getByRole("button", { name: /1 new message/i })).toBeTruthy());

    view.setMessages((current) =>
      current.map((entry) => (entry.id === "stream" ? message("stream", { body: "more text" }) : entry)),
    );
    await Promise.resolve();
    expect(screen.getByRole("button", { name: /1 new message/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /2 new messages/i })).toBeNull();
  });

  it("clears the count inside the 80 px band and never resurfaces a stale badge", async () => {
    const view = renderThread({ scrollNavigation: true });
    await endpointsShown();
    view.scrollUp();
    view.setMessages((current) => [...current, message("c")]);
    await waitFor(() => expect(screen.getByRole("button", { name: /new message/i })).toBeTruthy());
    // 50 px from the bottom: inside the 80 px band but outside the 48 px follow threshold.
    view.scrollToOffset(1550);
    await waitFor(() => expect(screen.queryByRole("button", { name: /new message/i })).toBeNull());
    view.scrollToOffset(300);
    await Promise.resolve();
    expect(screen.queryByRole("button", { name: /new message/i })).toBeNull();
  });
});
