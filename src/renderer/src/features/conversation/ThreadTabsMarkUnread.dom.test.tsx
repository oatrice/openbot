// @ts-nocheck
import type {
  MarkUnreadDisabledReason,
  ThreadItem,
  ThreadStatus,
} from "@openbot/ui/features/conversation/threads/thread-types";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { ThreadTabs } from "../../../../../packages/ui/src/features/conversation/threads/ThreadTabs";

const thread: ThreadItem = {
  id: "thread-1",
  kind: "side",
  title: "Research",
  updatedAt: "2026-12-02T09:00:00.000Z",
  status: { kind: "idle" },
};

function renderTabs(
  canMarkUnread: boolean,
  options: {
    onMarkUnread?: (id: string) => void;
    status?: ThreadStatus;
    unread?: number;
    reason?: MarkUnreadDisabledReason;
  } = {},
) {
  const target = {
    ...thread,
    ...(options.status === undefined ? {} : { status: options.status }),
    ...(options.unread === undefined ? {} : { unread: options.unread }),
  };
  const onMarkUnread = options.onMarkUnread ?? vi.fn();
  render(() => (
    <ThreadTabs
      threads={[target]}
      tabs={[target]}
      archived={[]}
      activeId={target.id}
      canStartNew
      onOpen={vi.fn()}
      onNew={vi.fn()}
      onClose={vi.fn()}
      onCloseOthers={vi.fn()}
      onCloseToTheLeft={vi.fn()}
      onCloseToTheRight={vi.fn()}
      onMove={vi.fn()}
      onRestore={vi.fn()}
      onMarkUnread={onMarkUnread}
      canMarkUnread={() => canMarkUnread}
      markUnreadDisabledReason={options.reason === undefined ? undefined : () => options.reason}
    />
  ));
  return onMarkUnread;
}

async function openMenu() {
  fireEvent.contextMenu(screen.getByRole("tab", { name: /Research/ }));
  return screen.findByRole("menuitem", { name: "Mark as unread" });
}

describe("ThreadTabs mark as unread", () => {
  it("marks the side thread unread from the tab menu", async () => {
    const mark = renderTabs(true);

    const item = await openMenu();
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);

    await waitFor(() => expect(mark).toHaveBeenCalledWith("thread-1"));
  });

  it("disables the item while the thread cannot be marked", async () => {
    renderTabs(false);

    const item = await openMenu();

    expect(item.getAttribute("aria-disabled")).toBe("true");
  });

  it("explains a busy thread and keeps the reason on focus", async () => {
    renderTabs(false, { status: { kind: "working" } });

    const item = await openMenu();

    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.getAttribute("aria-description")).toBe("Wait for this thread to finish its current turn.");
    expect(item.getAttribute("title")).toBe("Wait for this thread to finish its current turn.");
    item.focus();
    expect(item).toHaveFocus();
  });

  it("explains a queued thread", async () => {
    renderTabs(false, { status: { kind: "queued" } });

    const item = await openMenu();

    expect(item.getAttribute("aria-description")).toBe("Wait for the queued message to start.");
  });

  it("explains an already unread thread", async () => {
    renderTabs(false, { unread: 1 });

    const item = await openMenu();

    expect(item.getAttribute("aria-description")).toBe("This thread is already marked as unread.");
  });

  it("explains a thread with no incoming message", async () => {
    renderTabs(false, { reason: "noIncomingMessage" });

    const item = await openMenu();

    expect(item.getAttribute("aria-description")).toBe("There is nothing to mark as unread in this thread.");
  });

  it("explains an unreadable server", async () => {
    renderTabs(false, { reason: "serverUnavailable" });

    const item = await openMenu();

    expect(item.getAttribute("aria-description")).toBe("Connect to this server to mark threads as unread.");
  });

  it("does not mark a disabled thread unread on select", async () => {
    const mark = renderTabs(false, { status: { kind: "working" } });

    const item = await openMenu();
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);

    await waitFor(() => expect(mark).not.toHaveBeenCalled());
  });
});
