// @ts-nocheck
import { translateFor } from "@openbot/i18n";
import { MarkdownFilePreview } from "@openbot/ui/features/conversation/MarkdownFilePreview";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import type { ComponentProps } from "solid-js";
import { describe, expect, it, vi } from "vitest";

const ENGLISH = translateFor("en");
const NOOP = () => undefined;

function renderPreview(overrides: Partial<ComponentProps<typeof MarkdownFilePreview>> = {}) {
  return render(() => (
    <MarkdownFilePreview
      body="See [Plan](plan.md)."
      agents={[]}
      renderedClass="message-markdown"
      statusClass="file-preview-markdown-status"
      truncatedClass="file-preview-truncated"
      onSelectAgent={NOOP}
      onOpenLink={NOOP}
      onOpenSharedFile={NOOP}
      {...overrides}
    />
  ));
}

describe("MarkdownFilePreview library links", () => {
  it("opens a local link through the library handler", () => {
    const onOpenLibraryFile = vi.fn();
    renderPreview({ onOpenLibraryFile });
    const link = screen.getByRole("button", {
      name: ENGLISH("chat.file.openLibrary", { name: "plan.md" }),
    });
    fireEvent.click(link);
    expect(onOpenLibraryFile).toHaveBeenCalledWith("plan.md");
  });

  it("prefers the library handler over the workspace handler", () => {
    const onOpenLibraryFile = vi.fn();
    const onOpenWorkspaceFile = vi.fn();
    renderPreview({ onOpenLibraryFile, onOpenWorkspaceFile });
    fireEvent.click(screen.getByRole("button", { name: ENGLISH("chat.file.openLibrary", { name: "plan.md" }) }));
    expect(onOpenLibraryFile).toHaveBeenCalledTimes(1);
    expect(onOpenWorkspaceFile).not.toHaveBeenCalled();
  });

  it("keeps the workspace label when no library handler is given", () => {
    const onOpenWorkspaceFile = vi.fn();
    renderPreview({ onOpenWorkspaceFile });
    fireEvent.click(screen.getByRole("button", { name: ENGLISH("chat.file.openWorkspace", { name: "plan.md" }) }));
    expect(onOpenWorkspaceFile).toHaveBeenCalledWith("plan.md", undefined);
  });

  it("keeps an https link as a browser link", () => {
    const onOpenLink = vi.fn();
    renderPreview({ body: "See [Site](https://example.com/docs).", onOpenLink });
    fireEvent.click(screen.getByText("Site"));
    expect(onOpenLink).toHaveBeenCalledWith("https://example.com/docs");
  });

  it("opens a local link through the attachment handler", () => {
    const onOpenAttachmentFile = vi.fn();
    renderPreview({ onOpenAttachmentFile });
    fireEvent.click(
      screen.getByRole("button", {
        name: ENGLISH("chat.file.openAttached", { name: "plan.md" }),
      }),
    );
    expect(onOpenAttachmentFile).toHaveBeenCalledWith("plan.md");
  });

  it("prefers the attachment handler over the workspace handler", () => {
    const onOpenAttachmentFile = vi.fn();
    const onOpenWorkspaceFile = vi.fn();
    renderPreview({ onOpenAttachmentFile, onOpenWorkspaceFile });
    fireEvent.click(
      screen.getByRole("button", {
        name: ENGLISH("chat.file.openAttached", { name: "plan.md" }),
      }),
    );
    expect(onOpenAttachmentFile).toHaveBeenCalledTimes(1);
    expect(onOpenWorkspaceFile).not.toHaveBeenCalled();
  });

  it("keeps the shared label when only a shared handler is given", () => {
    const onOpenSharedFile = vi.fn();
    renderPreview({
      body: "See [Shared](OpenBot/Shared/report.md).",
      onOpenSharedFile,
      onOpenLibraryFile: undefined,
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: ENGLISH("chat.file.openShared", { name: "report.md" }),
      }),
    );
    expect(onOpenSharedFile).toHaveBeenCalledWith("OpenBot/Shared/report.md", undefined);
  });

  it("sends a shared-looking path to the library handler when no shared handler exists", () => {
    const onOpenLibraryFile = vi.fn();
    renderPreview({
      body: "See [Shared](OpenBot/Shared/report.md).",
      onOpenSharedFile: undefined,
      onOpenLibraryFile,
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: ENGLISH("chat.file.openLibrary", { name: "report.md" }),
      }),
    );
    expect(onOpenLibraryFile).toHaveBeenCalledWith("OpenBot/Shared/report.md");
  });

  it("does not turn an anchor-only link into a file button", () => {
    renderPreview({ body: "Jump to [Top](#top)." });
    expect(screen.queryByRole("button", { name: /Open Library file/u })).toBeNull();
    expect(screen.queryByRole("button", { name: /Open workspace file/u })).toBeNull();
  });
});
