import type { FilePreview, WorkspaceDirectory } from "@openbot/contracts/ipc";
import FilePreviewPanel from "@openbot/ui/features/conversation/FilePreviewPanel";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

const BODY = "alpha\nbeta alpha\ngamma";

function textPreview(name = "notes.txt"): FilePreview {
  const bytes = new TextEncoder().encode(BODY);
  return { name, size: bytes.length, mimeType: "text/plain", previewKind: "text", bytes };
}

function renderPanel(preview: FilePreview | null, directory: WorkspaceDirectory | null = null) {
  render(() => (
    <FilePreviewPanel
      readWidth={() => 480}
      onResizeEnd={vi.fn()}
      onResetWidth={vi.fn()}
      readWrapLines={() => false}
      onWrapLinesChange={vi.fn()}
      preview={preview}
      directory={directory}
      agents={[]}
      maxWidth={() => 800}
      onWidthChange={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenSharedFile={vi.fn()}
      onOpenExternally={vi.fn()}
      onClose={vi.fn()}
    />
  ));
}

function searchButton(): HTMLElement {
  return screen.getByRole("button", { name: "Search in file preview" });
}

async function searchBox(): Promise<HTMLInputElement> {
  const input = await screen.findByRole("searchbox", { name: "Search in file preview" });
  if (!(input instanceof HTMLInputElement)) throw new Error("search box is not an input");
  return input;
}

describe("file preview search", () => {
  it("highlights matches, counts them, and moves with Enter", async () => {
    renderPanel(textPreview());
    fireEvent.click(searchButton());
    const input = await searchBox();

    fireEvent.input(input, { target: { value: "alpha" } });

    await waitFor(() => expect(screen.getByText("1 of 2")).toBeTruthy());
    const marks = document.querySelectorAll<HTMLElement>("mark.file-preview-search-match");
    expect(marks).toHaveLength(2);
    expect(marks[0]?.dataset.current).toBe("true");

    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(marks[1]?.dataset.current).toBe("true"));
    expect(screen.getByText("2 of 2")).toBeTruthy();
  });

  it("closes on Escape and returns focus to the header button", async () => {
    renderPanel(textPreview());
    fireEvent.click(searchButton());

    fireEvent.keyDown(await searchBox(), { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull());
    expect(searchButton()).toHaveFocus();
  });

  it("opens with Cmd+F while the preview has focus", async () => {
    renderPanel(textPreview());

    fireEvent.keyDown(screen.getByLabelText("File preview"), { key: "f", metaKey: true });

    expect(await screen.findByRole("searchbox", { name: "Search in file preview" })).toBeTruthy();
  });

  it("hides search for image previews", () => {
    renderPanel({ name: "photo.png", size: 10, mimeType: "image/png", previewKind: "image", bytes: null });

    expect(screen.queryByRole("button", { name: "Search in file preview" })).toBeNull();
  });

  it("filters the folder list", async () => {
    renderPanel(null, {
      name: "docs",
      path: "/workspace/docs",
      root: "/workspace",
      parentPath: "/workspace",
      truncated: false,
      entries: [
        { name: "report.md", path: "/workspace/docs/report.md", kind: "file", size: 1, modifiedAt: 0 },
        { name: "notes.txt", path: "/workspace/docs/notes.txt", kind: "file", size: 1, modifiedAt: 0 },
      ],
    });
    fireEvent.click(searchButton());

    fireEvent.input(await searchBox(), { target: { value: "rep" } });

    await waitFor(() => expect(screen.queryByText("notes.txt")).toBeNull());
    expect(screen.getByText("report.md")).toBeTruthy();
    expect(screen.getByText("1 of 2 files")).toBeTruthy();
  });
});
