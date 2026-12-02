import { ChatScrollRail, type ChatScrollSection } from "@openbot/ui/features/conversation/ChatScrollRail";
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

function scrollableElement(): HTMLDivElement {
  const element = document.createElement("div");
  Object.defineProperty(element, "scrollHeight", { value: 2000, configurable: true });
  Object.defineProperty(element, "clientHeight", { value: 400, configurable: true });
  element.scrollTop = 0;
  element.scrollTo = vi.fn();
  return element;
}

function sections(count: number): ChatScrollSection[] {
  const names = ["First question", "Second question", "Third question", "Fourth question"];
  return names.slice(0, count).map((label, index) => ({ key: `s${index}`, label, start: index * 300 }));
}

async function settled(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole("button", { name: /oldest loaded/i })).not.toBeNull());
}

describe("ChatScrollRail endpoints", () => {
  it("renders no endpoints while the flag is off", async () => {
    const element = scrollableElement();
    render(() => (
      <ChatScrollRail
        scrollElement={() => element}
        sections={() => sections(3)}
        onJump={() => undefined}
        onJumpToLatest={vi.fn()}
        onJumpToOldest={vi.fn()}
      />
    ));
    await waitFor(() => expect(screen.getAllByRole("button")).toHaveLength(3));
    expect(screen.queryByRole("button", { name: /oldest loaded/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^go to latest/i })).toBeNull();
  });

  it("renders both endpoints while the flag is on", async () => {
    const element = scrollableElement();
    render(() => (
      <ChatScrollRail
        scrollElement={() => element}
        sections={() => sections(3)}
        onJump={() => undefined}
        enabled
        onJumpToLatest={vi.fn()}
        onJumpToOldest={vi.fn()}
      />
    ));
    await settled();
    expect(screen.getByRole("button", { name: /oldest loaded/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^go to latest/i })).toBeTruthy();
  });

  it("keeps endpoints when the conversation has a single section", async () => {
    const element = scrollableElement();
    render(() => (
      <ChatScrollRail
        scrollElement={() => element}
        sections={() => sections(1)}
        onJump={() => undefined}
        enabled
        onJumpToLatest={vi.fn()}
        onJumpToOldest={vi.fn()}
      />
    ));
    await settled();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.getByRole("button", { name: /oldest loaded/i })).toBeTruthy();
  });

  it("repeats the load-older action on every press", async () => {
    const element = scrollableElement();
    const onJump = vi.fn();
    const onJumpToOldest = vi.fn();
    render(() => (
      <ChatScrollRail
        scrollElement={() => element}
        sections={() => sections(3)}
        onJump={onJump}
        enabled
        onJumpToLatest={vi.fn()}
        onJumpToOldest={onJumpToOldest}
      />
    ));
    await settled();
    const button = screen.getByRole("button", { name: /oldest loaded/i });
    button.click();
    button.click();
    button.click();
    expect(onJumpToOldest).toHaveBeenCalledTimes(3);
    expect(onJump).toHaveBeenCalledTimes(0);
  });

  it("jumps to latest without touching scroll position directly", async () => {
    const element = scrollableElement();
    const onJumpToLatest = vi.fn();
    render(() => (
      <ChatScrollRail
        scrollElement={() => element}
        sections={() => sections(3)}
        onJump={() => undefined}
        enabled
        onJumpToLatest={onJumpToLatest}
        onJumpToOldest={vi.fn()}
      />
    ));
    await settled();
    screen.getByRole("button", { name: /^go to latest/i }).click();
    expect(onJumpToLatest).toHaveBeenCalledTimes(1);
    expect(element.scrollTo).not.toHaveBeenCalled();
  });

  it("does not move the view when a reply arrives while scrolled up (#17512)", async () => {
    const element = scrollableElement();
    element.scrollTop = 300;
    const [count, setCount] = createSignal(0);
    const [rows, setRows] = createSignal(sections(3));
    render(() => (
      <ChatScrollRail
        scrollElement={() => element}
        sections={rows}
        onJump={() => undefined}
        enabled
        newMessageCount={count}
        onJumpToLatest={vi.fn()}
        onJumpToOldest={vi.fn()}
      />
    ));
    await settled();
    setCount(1);
    setRows(sections(4));
    await waitFor(() => expect(screen.getByRole("button", { name: /1 new message/i })).toBeTruthy());
    expect(element.scrollTop).toBe(300);
    expect(element.scrollTo).not.toHaveBeenCalled();
  });

  it("caps the visible badge at 99 plus while the label keeps the full count", async () => {
    const element = scrollableElement();
    render(() => (
      <ChatScrollRail
        scrollElement={() => element}
        sections={() => sections(3)}
        onJump={() => undefined}
        enabled
        newMessageCount={() => 150}
        onJumpToLatest={vi.fn()}
        onJumpToOldest={vi.fn()}
      />
    ));
    await settled();
    expect(screen.getByText("99+")).toBeTruthy();
    expect(screen.getByRole("button", { name: /150 new messages/i })).toBeTruthy();
  });
});
