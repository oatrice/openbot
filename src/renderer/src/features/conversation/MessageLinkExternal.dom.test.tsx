// @ts-nocheck
import { DEFAULT_EXTERNAL_LINK_PREFERENCE } from "@openbot/contracts/ipc";
import { MarkdownMessageText } from "@openbot/ui/features/conversation/MarkdownMessageText";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

function renderLink(onOpenLink: (url: string) => void, onOpenLinkExternally?: (url: string) => void) {
  render(() => (
    <MarkdownMessageText
      body="[Docs](https://example.com/docs)"
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={onOpenLink}
      onOpenLinkExternally={onOpenLinkExternally}
    />
  ));
  return screen.getByRole("link", { name: "Docs" });
}

describe("chat link target", () => {
  it("opens chat links in the in-app browser by default", () => {
    expect(DEFAULT_EXTERNAL_LINK_PREFERENCE.target).toEqual({ kind: "openbot" });
  });

  it("opens a link in OpenBot from a normal click", () => {
    const open = vi.fn();
    const external = vi.fn();
    const link = renderLink(open, external);

    fireEvent.click(link);

    expect(open).toHaveBeenCalledWith("https://example.com/docs");
    expect(external).not.toHaveBeenCalled();
  });

  it("offers Open in default browser from the link menu", async () => {
    const open = vi.fn();
    const external = vi.fn();
    const link = renderLink(open, external);

    fireEvent.contextMenu(link);
    const item = await screen.findByRole("menuitem", { name: "Open in default browser" });
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);

    await waitFor(() => expect(external).toHaveBeenCalledWith("https://example.com/docs"));
    expect(open).not.toHaveBeenCalled();
  });

  it("keeps the normal link menu when no external target is offered", () => {
    const link = renderLink(vi.fn());

    fireEvent.contextMenu(link);

    expect(screen.queryByRole("menuitem", { name: "Open in default browser" })).toBeNull();
  });
});
