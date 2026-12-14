import { ChatScrollRail, type ChatScrollSection } from "@openbot/ui/features/conversation/ChatScrollRail";
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

function scrollableElement(scrollHeight = 2000): HTMLDivElement {
  const element = document.createElement("div");
  Object.defineProperty(element, "scrollHeight", { value: scrollHeight, configurable: true });
  Object.defineProperty(element, "clientHeight", { value: 400, configurable: true });
  element.scrollTop = 0;
  element.scrollTo = vi.fn();
  return element;
}

function scrollToOffset(element: HTMLDivElement, top: number): void {
  element.scrollTop = top;
  element.dispatchEvent(new Event("scroll"));
}

function sections(count: number): ChatScrollSection[] {
  const names = ["First question", "Second question", "Third question", "Fourth question"];
  return names.slice(0, count).map((label, index) => ({ key: `s${index}`, label, start: index * 300 }));
}

async function settled(): Promise<void> {
  await waitFor(() =>
    expect(
      screen.queryAllByRole("button", { name: /oldest loaded|go to latest|new messages/i }).length,
    ).toBeGreaterThan(0),
  );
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

  it("renders both endpoints in the middle while the flag is on", async () => {
    const element = scrollableElement();
    element.scrollTop = 800;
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

  it("hides the up button at the top and the down button at the bottom", async () => {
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
    // At the top: only the down button exists (also out of the tab order).
    expect(screen.queryByRole("button", { name: /oldest loaded/i })).toBeNull();
    expect(screen.getByRole("button", { name: /^go to latest/i })).toBeTruthy();

    // In the middle: both buttons exist.
    scrollToOffset(element, 800);
    await waitFor(() => expect(screen.getByRole("button", { name: /oldest loaded/i })).toBeTruthy());

    // At the bottom: only the up button exists.
    scrollToOffset(element, 1600);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^go to latest/i })).toBeNull());
    expect(screen.getByRole("button", { name: /oldest loaded/i })).toBeTruthy();
  });

  it("hides both buttons when the top and bottom zones overlap", async () => {
    const element = scrollableElement(480);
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
    await waitFor(() => expect(screen.getByRole("navigation")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /oldest loaded/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^go to latest/i })).toBeNull();
  });

  it("keeps the top button hidden inside the hysteresis band and the UI responsive after a jump hides the focused button", async () => {
    const element = scrollableElement();
    element.scrollTop = 800;
    const onJumpToOldest = vi.fn();
    render(() => (
      <ChatScrollRail
        scrollElement={() => element}
        sections={() => sections(3)}
        onJump={() => undefined}
        enabled
        onJumpToLatest={vi.fn()}
        onJumpToOldest={onJumpToOldest}
      />
    ));
    await settled();
    const latest = screen.getByRole("button", { name: /^go to latest/i });
    latest.focus();
    expect(latest).toHaveFocus();

    // The jump lands at the bottom: the focused button unmounts without halting the UI.
    scrollToOffset(element, 1600);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^go to latest/i })).toBeNull());
    expect(latest).not.toHaveFocus();
    const oldest = screen.getByRole("button", { name: /oldest loaded/i });
    oldest.click();
    expect(onJumpToOldest).toHaveBeenCalledTimes(1);

    // Top hysteresis: enters at 80px, stays until above 120px.
    scrollToOffset(element, 100);
    await Promise.resolve();
    expect(screen.getByRole("button", { name: /oldest loaded/i })).toBeTruthy();
    scrollToOffset(element, 80);
    await waitFor(() => expect(screen.queryByRole("button", { name: /oldest loaded/i })).toBeNull());
    scrollToOffset(element, 100);
    await Promise.resolve();
    expect(screen.queryByRole("button", { name: /oldest loaded/i })).toBeNull();
    scrollToOffset(element, 121);
    await waitFor(() => expect(screen.getByRole("button", { name: /oldest loaded/i })).toBeTruthy());
  });

  it("keeps endpoints when the conversation has a single section", async () => {
    const element = scrollableElement();
    element.scrollTop = 800;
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
    element.scrollTop = 800;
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
