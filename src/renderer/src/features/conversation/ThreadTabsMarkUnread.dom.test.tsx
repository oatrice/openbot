import type { ThreadItem } from "@openbot/ui/features/conversation/threads/thread-types";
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

function renderTabs(canMarkUnread: boolean, onMarkUnread = vi.fn()) {
  render(() => (
    <ThreadTabs
      threads={[thread]}
      tabs={[thread]}
      archived={[]}
      activeId={thread.id}
      canStartNew
      onOpen={vi.fn()}
      onNew={vi.fn()}
      onClose={vi.fn()}
      onCloseOthers={vi.fn()}
      onCloseToTheRight={vi.fn()}
      onMove={vi.fn()}
      onRestore={vi.fn()}
      onMarkUnread={onMarkUnread}
      canMarkUnread={() => canMarkUnread}
    />
  ));
  return onMarkUnread;
}

describe("ThreadTabs mark as unread", () => {
  it("marks the side thread unread from the tab menu", async () => {
    const mark = renderTabs(true);

    fireEvent.contextMenu(screen.getByRole("tab", { name: /Research/ }));
    const item = await screen.findByRole("menuitem", { name: "Mark as unread" });
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);

    await waitFor(() => expect(mark).toHaveBeenCalledWith("thread-1"));
  });

  it("disables the item while the thread cannot be marked", async () => {
    renderTabs(false);

    fireEvent.contextMenu(screen.getByRole("tab", { name: /Research/ }));
    const item = await screen.findByRole("menuitem", { name: "Mark as unread" });

    expect(item.getAttribute("aria-disabled")).toBe("true");
  });
});
