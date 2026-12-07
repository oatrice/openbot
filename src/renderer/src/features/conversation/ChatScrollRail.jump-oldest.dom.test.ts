import { createChatScrollRail } from "@openbot/ui/features/conversation/ChatScrollRail";
import { createRoot, createSignal } from "solid-js";
import { describe, expect, it, vi } from "vitest";

interface Row {
  id: string;
}

function harness(initial: Row[], unloadedCount: number) {
  const [rows, setRows] = createSignal<Row[]>(initial);
  const [unloaded, setUnloaded] = createSignal<{ count: number } | undefined>(
    unloadedCount > 0 ? { count: unloadedCount } : undefined,
  );
  const scrollToIndex = vi.fn();
  const onLoadOlder = vi.fn();
  const onJump = vi.fn();
  const rail = createRoot((dispose) => {
    const created = createChatScrollRail<Row>({
      rows,
      question: () => undefined,
      unloaded,
      virtualizer: { itemStart: () => 0, scrollToIndex, getTotalSize: () => 300 },
      onLoadOlder,
      onJump,
    });
    return { props: created.props, dispose };
  });
  return { rows, setRows, setUnloaded, scrollToIndex, onLoadOlder, onJump, rail };
}

const frame = () => new Promise((resolve) => setTimeout(resolve, 40));

describe("createChatScrollRail jump to oldest", () => {
  it("scrolls at once when the whole history is already loaded", () => {
    const h = harness([{ id: "m1" }, { id: "m2" }], 0);
    h.rail.props.onJumpToOldest?.();
    expect(h.onJump).toHaveBeenCalledTimes(1);
    expect(h.onLoadOlder).not.toHaveBeenCalled();
    expect(h.scrollToIndex).toHaveBeenCalledWith(0, { smooth: true });
    h.rail.dispose();
  });

  it("waits for the older page, then scrolls to the top", async () => {
    const h = harness([{ id: "m2" }, { id: "m3" }], 4);
    h.rail.props.onJumpToOldest?.();
    expect(h.onLoadOlder).toHaveBeenCalledTimes(1);
    // The prepended page would re-anchor the message that was on screen, so the jump
    // must not run before the page lands.
    expect(h.scrollToIndex).not.toHaveBeenCalled();

    h.setRows([{ id: "m1" }, { id: "m2" }, { id: "m3" }]);
    await frame();
    expect(h.scrollToIndex).toHaveBeenCalledWith(0, { smooth: true });
    h.rail.dispose();
  });

  it("keeps the jump armed only for the page it asked for", async () => {
    const h = harness([{ id: "m2" }, { id: "m3" }], 4);
    h.rail.props.onJumpToOldest?.();
    h.setRows([{ id: "m1" }, { id: "m2" }, { id: "m3" }]);
    await frame();
    h.scrollToIndex.mockClear();

    h.setRows([{ id: "m0" }, { id: "m1" }, { id: "m2" }, { id: "m3" }]);
    await frame();
    expect(h.scrollToIndex).not.toHaveBeenCalled();
    h.rail.dispose();
  });
});
