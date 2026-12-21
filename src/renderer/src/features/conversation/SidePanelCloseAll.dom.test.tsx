import { BrowserPageCover } from "@openbot/ui/features/browser/browser-page-cover";
import { SidePanelHeader, type SidePanelHeaderProps } from "@openbot/ui/features/conversation/SidePanel";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

function Header(props: SidePanelHeaderProps) {
  return (
    <BrowserPageCover value={() => () => undefined}>
      <SidePanelHeader {...props} />
    </BrowserPageCover>
  );
}

function props(overrides: Partial<SidePanelHeaderProps> = {}): SidePanelHeaderProps {
  return {
    panes: ["browser", "files"],
    selected: "browser",
    available: ["browser", "files", "threads", "settings"],
    maximized: false,
    onSelect: vi.fn(),
    onClose: vi.fn(),
    onToggleMaximized: vi.fn(),
    onCollapse: vi.fn(),
    moves: [],
    files: {
      items: [{ key: "a", name: "a.png", folder: false }],
      selectedKey: null,
      onSelect: vi.fn(),
      onClose: vi.fn(),
      onMove: vi.fn(),
    },
    ...overrides,
  };
}

const thread = {
  id: "thread-1",
  kind: "side" as const,
  title: "Research",
  updatedAt: "2026-12-02T09:00:00.000Z",
  status: { kind: "idle" as const },
};

async function openMoreMenu() {
  const trigger = screen.getByRole("button", { name: "More actions" });
  fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
  fireEvent.pointerUp(trigger, { button: 0, pointerType: "mouse" });
  fireEvent.click(trigger);
  return screen.findByRole("menu");
}

describe("SidePanelHeader close all", () => {
  it("closes every visible pane and file tab but keeps side-thread tabs", async () => {
    const close = vi.fn();
    const closeFile = vi.fn();
    const closeThread = vi.fn();
    render(() => (
      <Header
        {...props({
          onClose: close,
          files: {
            items: [{ key: "a", name: "a.png", folder: false }],
            selectedKey: null,
            onSelect: vi.fn(),
            onClose: closeFile,
            onMove: vi.fn(),
          },
          threads: {
            items: [thread],
            selectedId: null,
            onSelect: vi.fn(),
            onClose: closeThread,
            onMove: vi.fn(),
            onToChat: vi.fn(),
          },
        })}
      />
    ));
    await openMoreMenu();

    const item = await screen.findByRole("menuitem", { name: "Close all tabs" });
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);

    await waitFor(() => expect(close).toHaveBeenCalledWith("browser"));
    expect(close).toHaveBeenCalledWith("files");
    expect(closeFile).toHaveBeenCalledWith("a");
    expect(closeThread).not.toHaveBeenCalled();
  });

  it("closes browser pages that the panel keeps behind a hidden tab strip", async () => {
    const closeAllPages = vi.fn();
    render(() => (
      <Header
        {...props({
          panes: ["browser", "files", "threads"],
          files: undefined,
          onCloseAllPages: closeAllPages,
          browsers: {
            items: [{ id: "page-1", title: "Docs", loading: false }],
            selectedId: null,
            onSelect: vi.fn(),
            onClose: vi.fn(),
            onCloseMany: vi.fn(),
            onMove: vi.fn(),
          },
        })}
      />
    ));
    await openMoreMenu();

    const item = await screen.findByRole("menuitem", { name: "Close all tabs" });
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);

    await waitFor(() => expect(closeAllPages).toHaveBeenCalled());
  });

  it("uses the panel-wide action when the panel provides one", async () => {
    const closeAll = vi.fn();
    const closePane = vi.fn();
    render(() => (
      <Header
        {...props({
          panes: ["browser", "files", "threads"],
          files: undefined,
          onClose: closePane,
          onCloseAllTabs: closeAll,
        })}
      />
    ));
    await openMoreMenu();

    const item = await screen.findByRole("menuitem", { name: "Close all tabs" });
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);

    await waitFor(() => expect(closeAll).toHaveBeenCalled());
    expect(closePane).not.toHaveBeenCalled();
  });

  it("is hidden with a single closable tab", async () => {
    render(() => <Header {...props({ panes: ["browser"], files: undefined, moves: ["up"] })} />);
    await openMoreMenu();

    expect(screen.queryByRole("menuitem", { name: "Close all tabs" })).toBeNull();
  });

  it("is hidden in a split group, which keeps its own close group action", async () => {
    render(() => <Header {...props({ onCloseGroup: vi.fn(), moves: ["up"] })} />);
    await openMoreMenu();

    expect(screen.queryByRole("menuitem", { name: "Close all tabs" })).toBeNull();
  });

  it("closes only the other tabs from the tab menu", async () => {
    const close = vi.fn();
    const closeFile = vi.fn();
    const closeThread = vi.fn();
    render(() => (
      <Header
        {...props({
          onClose: close,
          files: {
            items: [{ key: "a", name: "a.png", folder: false }],
            selectedKey: null,
            onSelect: vi.fn(),
            onClose: closeFile,
            onMove: vi.fn(),
          },
          threads: {
            items: [thread],
            selectedId: null,
            onSelect: vi.fn(),
            onClose: closeThread,
            onMove: vi.fn(),
            onToChat: vi.fn(),
          },
        })}
      />
    ));

    fireEvent.contextMenu(screen.getByRole("tab", { name: "a.png" }));
    const item = await screen.findByRole("menuitem", { name: "Close other tabs" });
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);

    await waitFor(() => expect(close).toHaveBeenCalledWith("browser"));
    expect(close).toHaveBeenCalledWith("files");
    expect(closeFile).not.toHaveBeenCalledWith("a");
    expect(closeThread).toHaveBeenCalledWith("thread-1");
  });
});
